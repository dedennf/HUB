// Penyusun rencana makan (D-79): mengumpulkan data pengguna lalu memanggil mesin rencana. Tanpa Gemini.
// Dipakai halaman /makan/rencana, server action, dan tool Ra plan_meals.
import type { SupabaseClient } from '@supabase/supabase-js';
import { akgTargets } from './akg';
import { goalTargets, type MealType } from './meals';
import { buildCandidates, planDay, slotsFor, swapSlot, type Candidate, type DayPlan, type PlanInput } from './planner';
import { closeFast, foodCategoryId, getNutritionProfile, getOpenFast, getPlan, getPlanItem, insertMeal, plannerData, type NutritionProfile, type PlanRow } from './store';
import { addDays, zonedParts } from '../time';

export async function planInput(db: SupabaseClient, date: string, today: string, profile?: NutritionProfile | null, extraRecent?: Map<string, string>): Promise<PlanInput> {
  const p = profile === undefined ? await getNutritionProfile(db) : profile;
  const d = await plannerData(db, date);
  const akg = akgTargets(p?.sex, p?.birth_date, today);
  const recent = new Map(d.recent);
  for (const [k, v] of extraRecent ?? []) if ((recent.get(k) ?? '') < v) recent.set(k, v);
  return {
    date, slots: slotsFor(p), candidates: buildCandidates(d.meals, d.foods),
    targets: akg && p ? goalTargets(akg, p.goal, p.weight_kg) : null,
    budget: p?.daily_food_budget ?? null, avoid: p?.avoid ?? [], recent, yesterday: d.yesterday,
  };
}

/** Susun rencana untuk beberapa hari berurutan. Menu hari sebelumnya ikut dihitung supaya bervariasi. */
export async function buildPlans(db: SupabaseClient, dates: string[], today: string, overrides: { budget?: number | null; avoid?: string[] } = {}): Promise<{ plans: DayPlan[]; inputs: PlanInput[] }> {
  const profile = await getNutritionProfile(db);
  const plans: DayPlan[] = [], inputs: PlanInput[] = [];
  const carried = new Map<string, string>();
  for (const date of dates) {
    const base = await planInput(db, date, today, profile, carried);
    const input = { ...base, budget: overrides.budget !== undefined ? overrides.budget : base.budget, avoid: [...base.avoid, ...(overrides.avoid ?? [])] };
    const plan = planDay(input);
    for (const s of plan.slots) if (s.candidate) carried.set(s.candidate.key, date);
    plans.push(plan); inputs.push(input);
  }
  return { plans, inputs };
}

/** Kandidat yang sedang terpasang di rencana tersimpan, dicocokkan lagi dengan kandidat terbaru lewat kuncinya. */
export function currentCandidates(input: PlanInput, row: PlanRow): (Candidate | null)[] {
  const byKey = new Map(input.candidates.map((c) => [c.key, c]));
  return input.slots.map((s) => {
    const it = row.items.find((i) => i.slot_time === s.time);
    if (!it) return null;
    return byKey.get(it.candidate_key) ?? {
      key: it.candidate_key, label: it.label, place: it.place, items: it.items, price: it.est_price, account_id: it.account_id,
      kind: s.kind, totals: { energy_kcal: it.energy_kcal, protein_g: it.protein_g, sugar_g: it.sugar_g, fat_g: null, carb_g: null, fiber_g: null, sodium_mg: null },
      times: 0, lastDate: null,
    };
  });
}

export function swapInPlan(input: PlanInput, row: PlanRow, slotTime: string): DayPlan | null {
  const idx = input.slots.findIndex((s) => s.time === slotTime);
  if (idx < 0) return null;
  return swapSlot(input, currentCandidates(input, row), idx);
}

/**
 * "Sudah makan sesuai rencana" (D-79): satu ketukan mengisi catatan makan dari isi slot, plus transaksinya bila
 * harga dan akun pembayaran sudah diketahui dari riwayat. Dipanggil oleh pengguna sendiri (tombol di app atau
 * notifikasi), bukan oleh Ra, jadi langsung disimpan seperti ketuk cepat lainnya.
 */
export async function markPlanItemDone(db: SupabaseClient, itemId: string, now: Date): Promise<{ meal_id?: string; error?: string; already?: boolean }> {
  const it = await getPlanItem(db, itemId);
  if (!it) return { error: 'Rencana tidak ditemukan.' };
  if (it.done_meal_log_id) return { already: true, meal_id: it.done_meal_log_id };
  const eaten_at = now.toISOString();
  let transaction_id: string | null = null;
  if (it.est_price && it.account_id) {
    const cat = await foodCategoryId(db);
    const { data, error } = await db.from('transactions').insert({
      kind: 'expense', amount: it.est_price, account_id: it.account_id, category_id: cat, merchant: it.place, note: it.label.slice(0, 120), occurred_at: eaten_at, source: 'manual',
    }).select('id').single();
    if (error) return { error: `Gagal mencatat transaksi: ${error.message}` };
    transaction_id = data.id as string;
  }
  const items = it.items.map((i) => ({ ...i, food_id: i.food_id ?? null }));
  const res = await insertMeal(db, { eaten_at, meal_type: it.meal_type, source: 'manual', note: it.place, transaction_id }, items);
  if (!res.id) {
    if (transaction_id) await db.from('transactions').delete().eq('id', transaction_id);
    return { error: res.error ?? 'Gagal menyimpan catatan makan.' };
  }
  await db.from('meal_plan_items').update({ done_meal_log_id: res.id }).eq('id', itemId);
  const open = await getOpenFast(db);
  if (open && Date.parse(eaten_at) > Date.parse(open.started_at)) await closeFast(db, open.id, eaten_at, 'meal');
  return { meal_id: res.id };
}

export type MealSuggestion = {
  /** 'planned': slot rencana yang dipakai. 'preview': usulan mesin rencana yang belum disimpan. */
  kind: 'planned' | 'preview';
  id?: string; time: string; meal_type: MealType; label: string; place: string | null;
  energy_kcal: number; protein_g: number | null; price: number | null;
};
export type MealCardState =
  | { mode: 'next'; next: MealSuggestion; date: string; remaining: number }
  | { mode: 'proposed' } | { mode: 'done'; tomorrow: string } | { mode: 'empty' };

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Isi kartu rekomendasi makan di Beranda (D-80). Rencana yang dipakai: menu berikutnya yang belum dicatat
 * (termasuk yang terlambat sampai 60 menit). Belum ada rencana: pratinjau mesin rencana untuk hari ini, tidak disimpan.
 */
export async function mealCardState(db: SupabaseClient, now: Date, today: string): Promise<MealCardState> {
  const nowMin = minutes(zonedParts(now.toISOString()).time);
  const tomorrow = addDays(today, 1);
  const plan = await getPlan(db, today);
  if (plan?.status === 'proposed') return { mode: 'proposed' };
  if (plan) {
    const pending = plan.items.filter((i) => !i.done_meal_log_id && minutes(i.slot_time) >= nowMin - 60);
    if (!pending.length) return { mode: 'done', tomorrow };
    const i = pending[0];
    return {
      mode: 'next', date: today, remaining: pending.length - 1,
      next: { kind: 'planned', id: i.id, time: i.slot_time, meal_type: i.meal_type, label: i.label, place: i.place, energy_kcal: i.energy_kcal, protein_g: i.protein_g, price: i.est_price },
    };
  }
  const { plans } = await buildPlans(db, [today], today);
  const filled = plans[0].slots.filter((s) => s.candidate);
  if (!filled.length) return { mode: 'empty' };
  const upcoming = filled.filter((s) => minutes(s.time) >= nowMin - 60);
  if (!upcoming.length) return { mode: 'done', tomorrow };
  const s = upcoming[0], c = s.candidate!;
  return {
    mode: 'next', date: today, remaining: upcoming.length - 1,
    next: { kind: 'preview', time: s.time, meal_type: s.meal_type, label: c.label, place: c.place, energy_kcal: c.totals.energy_kcal, protein_g: c.totals.protein_g, price: c.price },
  };
}
