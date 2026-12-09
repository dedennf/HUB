import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { addTransaction } from './finance';
import { mealCardState } from '../../nutrition/plan-service';
import { logMeal, planMeals, saveFood } from './nutrition';
import type { ToolCtx } from './types';

/** Supabase tiruan: setiap query ke tabel mengembalikan baris yang disiapkan (maybeSingle: baris pertama atau null). */
function fakeDb(tables: Record<string, Record<string, unknown>[]>): SupabaseClient {
  const q = (rows: Record<string, unknown>[]) => {
    let out = rows;
    const chain: Record<string, unknown> = {
      select: () => chain, is: () => chain, or: () => chain, order: () => chain, limit: () => chain, gte: () => chain, lt: () => chain, lte: () => chain, in: () => chain,
      eq: (col: string, v: unknown) => { out = out.filter((r) => r[col] === v); return chain; },
      maybeSingle: async () => ({ data: out[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: out, error: null }).then(ok),
    };
    return chain;
  };
  return { from: (t: string) => q(tables[t] ?? []) } as unknown as SupabaseClient;
}
const now = new Date('2026-12-07T05:40:00Z'); // 12.40 WIB
const ctx = (tables: Record<string, Record<string, unknown>[]> = {}): ToolCtx => ({ db: fakeDb(tables), today: '2026-12-07', now });
const tehBotol = { id: 'f1', name: 'Teh botol', brand: null, serving_label: '1 botol', serving_g: '350', source: 'label', use_count: 3, energy_kcal: '40', protein_g: '0', fat_g: '0', carb_g: '10', fiber_g: null, sugar_g: '8.6', sodium_mg: '10' };

describe('log_meal (D-77)', () => {
  it('item katalog memakai angka katalog, item lain perkiraan Ra, jenis makan dari jam, puasa ikut diakhiri', async () => {
    const r = await logMeal.prepare(ctx({ foods: [tehBotol], fasting_sessions: [{ id: 's1', started_at: '2026-12-06T13:00:00.000Z', target_hours: 16 }] }), {
      items: [{ food_id: 'f1', name: 'teh botol', servings: 1 }, { name: 'Nasi padang rendang', grams: 400, energy_kcal: 720, sugar_g: 6, sodium_mg: 980 }],
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.resolved.meal_type).toBe('lunch');
    expect(r.resolved.end_fast).toBe('s1');
    expect(r.resolved.items[0]).toMatchObject({ name: 'Teh botol', grams: 350, energy_kcal: 140, sugar_g: 30.1, fiber_g: null, estimate: false, food_id: 'f1' });
    expect(r.resolved.items[1]).toMatchObject({ grams: 400, energy_kcal: 720, protein_g: null, estimate: true, food_id: null });
    expect(r.summary).toBe('Makan siang · 12.40 · 2 item · ±860 kkal');
    expect(r.warning).toContain('Nasi padang rendang adalah perkiraan Ra');
    expect(r.warning).toContain('Puasa yang berjalan ikut diakhiri');
  });

  it('item di luar katalog tanpa gram atau energi ditolak', async () => {
    const r = await logMeal.prepare(ctx(), { items: [{ name: 'Gorengan', grams: 80 }] });
    expect(r).toMatchObject({ ok: false, field: 'items' });
  });

  it('food_id yang tidak ada ditolak, bukan dikarang', async () => {
    const r = await logMeal.prepare(ctx(), { items: [{ food_id: 'zz', name: 'Teh' }] });
    expect(r.ok).toBe(false);
  });
});

describe('log_meal dengan uang (D-78)', () => {
  const items = [{ name: 'Nasi ayam', grams: 350, energy_kcal: 650 }];

  it('price membuat transaksi Makan & minum lewat jalur add_transaction dalam kartu yang sama', async () => {
    const spy = vi.spyOn(addTransaction, 'prepare').mockResolvedValue({
      ok: true, summary: 'Pengeluaran Rp25.000 · Lain-lain · GoPay', doubtful: ['account'],
      resolved: { kind: 'expense', amount: 25000, account_id: 'acc1', category_id: 'cat-lain', merchant: 'Warteg A', note: null, occurred_at: now.toISOString(), receipt_id: null, source: 'agent' },
    });
    const r = await logMeal.prepare(ctx({ categories: [{ id: 'cat-makan', slug: 'o_makan' }] }), { items, price: 25000, merchant: 'Warteg A' });
    spy.mockRestore();
    if (!r.ok) throw new Error(r.error);
    expect(r.resolved.tx).toMatchObject({ amount: 25000, category_id: 'cat-makan', account_id: 'acc1' });
    expect(r.resolved.note).toBe('Warteg A');
    expect(r.summary).toBe('Makan siang · 12.40 · 1 item · ±650 kkal · Rp25.000 · GoPay');
    expect(r.doubtful).toEqual(['account']);
    expect(r.warning).toContain('Pengeluaran Makan & minum ikut dicatat');
  });

  it('transaction_id menautkan pengeluaran yang sudah ada, bukan membuat baru', async () => {
    const r = await logMeal.prepare(ctx({ transactions: [{ id: '11111111-1111-4111-8111-111111111111', amount: 22000, kind: 'expense', merchant: 'Warteg A' }] }),
      { items, transaction_id: '11111111-1111-4111-8111-111111111111' });
    if (!r.ok) throw new Error(r.error);
    expect(r.resolved).toMatchObject({ tx: null, link_tx: '11111111-1111-4111-8111-111111111111' });
    expect(r.summary).toContain('Rp22.000 · transaksi tercatat (Warteg A)');
  });

  it('pemasukan tidak bisa ditautkan, dan price bersama transaction_id ditolak', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    expect((await logMeal.prepare(ctx({ transactions: [{ id, amount: 1, kind: 'income' }] }), { items, transaction_id: id })).ok).toBe(false);
    expect(await logMeal.prepare(ctx(), { items, transaction_id: id, price: 5000 })).toMatchObject({ ok: false, field: 'price' });
  });
});

describe('save_food (D-77)', () => {
  it('angka label per takaran saji disimpan per 100 g, kolom kosong tetap null', async () => {
    const r = await saveFood.prepare(ctx(), { name: 'Susu UHT cokelat', serving_label: '1 kotak', serving_g: 200, energy_kcal: 130, sugar_g: 17, protein_g: 5, source: 'label' });
    if (!r.ok) throw new Error(r.error);
    expect(r.resolved.id).toBeNull();
    expect(r.resolved.row).toMatchObject({ source: 'label', serving_g: 200, energy_kcal: 65, sugar_g: 8.5, protein_g: 2.5, fiber_g: null });
    expect(r.warning).toContain('Tidak tercantum: lemak, karbohidrat, serat, natrium');
  });

  it('energi per 100 g yang mustahil ditolak (takaran saji salah baca)', async () => {
    const r = await saveFood.prepare(ctx(), { name: 'Keripik', serving_g: 2, energy_kcal: 150, source: 'label' });
    expect(r).toMatchObject({ ok: false, field: 'serving_g' });
  });
});

describe('plan_meals (D-79)', () => {
  const items = (name: string, kcal: number, protein: number) => [{ id: `i-${name}`, food_id: null, name, grams: 300, estimate: true, energy_kcal: kcal, protein_g: protein, fat_g: 20, carb_g: 100, fiber_g: 3, sugar_g: 5, sodium_mg: 500 }];
  const meals = [
    { id: 'm1', eaten_at: '2026-12-05T05:00:00Z', meal_type: 'lunch', source: 'agent', note: null, transaction_id: 't1', transactions: { amount: 18000, merchant: 'Warteg A', account_id: 'acc1' }, meal_log_items: items('Nasi ayam', 750, 30) },
    { id: 'm2', eaten_at: '2026-12-05T12:00:00Z', meal_type: 'dinner', source: 'agent', note: null, transaction_id: null, transactions: null, meal_log_items: items('Pecel lele', 800, 32) },
    { id: 'm3', eaten_at: '2026-12-06T09:00:00Z', meal_type: 'snack', source: 'agent', note: null, transaction_id: null, transactions: null, meal_log_items: items('Pisang', 180, 2) },
  ];
  const profile = { id: 'p1', sex: 'male', birth_date: '2004-05-10', height_cm: null, weight_kg: null, goal: 'maintain', target_water_ml: null, fasting_enabled: true, fasting_protocol: '16_8', eat_start: '12:00:00', eat_end: '20:00:00', daily_food_budget: null, avoid: [], remind_meals: true };

  it('menyusun dari menu sendiri dengan slot jendela makan, harga dan akun dari riwayat', async () => {
    const r = await planMeals.prepare(ctx({ nutrition_profiles: [profile], meal_logs: meals, foods: [], meal_plans: [] }), { start: '2026-12-08' });
    if (!r.ok) throw new Error(r.error);
    expect(r.resolved.days).toHaveLength(1);
    const rows = r.resolved.days[0].items;
    expect(rows.map((x) => x.slot_time)).toEqual(['12:00', '16:00', '19:30']);
    expect(rows.find((x) => x.label === 'Nasi ayam')).toMatchObject({ est_price: 18000, account_id: 'acc1', place: 'Warteg A' });
    expect(rows.find((x) => x.slot_time === '16:00')).toMatchObject({ label: 'Pisang' });
    expect(r.summary).toMatch(/^Rencana makan · 2026-12-08 · 1 hari · 12\.00 /);
  });

  it('tanpa menu dikenal ditolak, tanggal lewat ditolak', async () => {
    expect((await planMeals.prepare(ctx({ nutrition_profiles: [profile], meal_logs: [], foods: [], meal_plans: [] }), {})).ok).toBe(false);
    expect(await planMeals.prepare(ctx(), { start: '2026-12-01' })).toMatchObject({ ok: false, field: 'start' });
  });
});

describe('kartu rekomendasi makan di Beranda (D-80)', () => {
  const profile = { id: 'p1', sex: 'male', birth_date: '2004-05-10', height_cm: null, weight_kg: null, goal: 'maintain', target_water_ml: null, fasting_enabled: true, fasting_protocol: '16_8', eat_start: '12:00:00', eat_end: '20:00:00', daily_food_budget: null, avoid: [], remind_meals: true };
  const slot = (id: string, t: string, done: string | null = null) => ({ id, slot_time: `${t}:00`, meal_type: 'lunch', label: `Menu ${t}`, candidate_key: id, place: 'Warteg A', items: [], est_price: 18000, account_id: null, energy_kcal: '700', protein_g: '30', sugar_g: '5', done_meal_log_id: done });
  const plan = (status: string, items: unknown[]) => ({ id: 'pl', plan_date: '2026-12-07', status, energy_target: '2650', budget: null, notes: [], meal_plan_items: items });
  const at = (hhmm: string) => new Date(`2026-12-07T${hhmm}:00+07:00`);

  it('rencana dipakai: menu berikutnya yang belum dicatat, terlambat sampai 60 menit masih ditampilkan', async () => {
    const db = ctx({ meal_plans: [plan('accepted', [slot('a', '12:00', 'm1'), slot('b', '16:00'), slot('c', '19:30')])] }).db;
    const st = await mealCardState(db, at('16:40'), '2026-12-07');
    expect(st).toMatchObject({ mode: 'next', remaining: 1, next: { kind: 'planned', id: 'b', label: 'Menu 16:00', price: 18000, energy_kcal: 700 } });
    expect(await mealCardState(db, at('21:00'), '2026-12-07')).toEqual({ mode: 'done', tomorrow: '2026-12-08' });
  });

  it('usulan yang belum dipakai diarahkan ke halaman rencana', async () => {
    expect(await mealCardState(ctx({ meal_plans: [plan('proposed', [slot('a', '12:00')])] }).db, at('10:00'), '2026-12-07')).toEqual({ mode: 'proposed' });
  });

  it('belum ada rencana: pratinjau mesin rencana tanpa disimpan, atau ajakan mencatat bila belum ada menu', async () => {
    const meals = [{ id: 'm1', eaten_at: '2026-12-05T05:00:00Z', meal_type: 'lunch', source: 'agent', note: null, transaction_id: null, transactions: null,
      meal_log_items: [{ id: 'i1', food_id: null, name: 'Nasi ayam', grams: 300, estimate: true, energy_kcal: 750, protein_g: 30, fat_g: 20, carb_g: 100, fiber_g: 3, sugar_g: 5, sodium_mg: 500 }] }];
    const st = await mealCardState(ctx({ nutrition_profiles: [profile], meal_logs: meals, foods: [], meal_plans: [] }).db, at('11:00'), '2026-12-07');
    expect(st).toMatchObject({ mode: 'next', next: { kind: 'preview', time: '12:00', label: 'Nasi ayam' } });
    expect(await mealCardState(ctx({ nutrition_profiles: [profile], meal_logs: [], foods: [], meal_plans: [] }).db, at('11:00'), '2026-12-07')).toEqual({ mode: 'empty' });
  });
});
