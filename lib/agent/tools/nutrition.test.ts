import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { addTransaction } from './finance';
import { logMeal, saveFood } from './nutrition';
import type { ToolCtx } from './types';

/** Supabase tiruan: setiap query ke tabel mengembalikan baris yang disiapkan (maybeSingle: baris pertama atau null). */
function fakeDb(tables: Record<string, Record<string, unknown>[]>): SupabaseClient {
  const q = (rows: Record<string, unknown>[]) => {
    let out = rows;
    const chain: Record<string, unknown> = {
      select: () => chain, is: () => chain, or: () => chain, order: () => chain, limit: () => chain,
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
