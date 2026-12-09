'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { eatEndFor } from '@/lib/nutrition/fasting';
import { mealTypeFor, NUTRIENTS, per100From, scaleNutrients, type Nutrients } from '@/lib/nutrition/meals';
import { closeFast, getFood, getNutritionProfile, getOpenFast, insertFast, insertMeal, getMeal, insertWater, targetHoursFor, getPlan, getPlanItem, planItemRows, savePlan } from '@/lib/nutrition/store';
import { buildPlans, markPlanItemDone, planInput, swapInPlan } from '@/lib/nutrition/plan-service';
import { addDays, isIsoDate, todayIso, zonedParts } from '@/lib/time';
import { createClient } from '@/lib/supabase/server';

export type SaveState = { ok: boolean; message?: string };

function refresh() {
  revalidatePath('/makan');
  revalidatePath('/');
}

export async function startFastAction(): Promise<void> {
  await requireUser();
  const s = await createClient();
  if (await getOpenFast(s)) return;
  await insertFast(s, { started_at: new Date().toISOString(), target_hours: targetHoursFor(await getNutritionProfile(s)), started_by: 'manual' });
  refresh();
}

export async function endFastAction(): Promise<void> {
  await requireUser();
  const s = await createClient();
  const open = await getOpenFast(s);
  if (!open) return;
  // sesi yang baru dimulai kurang dari semenit dianggap salah tekan: dihapus, bukan diakhiri
  if (Date.now() - new Date(open.started_at).getTime() < 60_000) await s.from('fasting_sessions').delete().eq('id', open.id);
  else await closeFast(s, open.id, new Date().toISOString(), 'manual');
  refresh();
}

export async function addWaterAction(formData: FormData): Promise<void> {
  await requireUser();
  const ml = z.coerce.number().int().min(10).max(3000).safeParse(formData.get('ml'));
  if (!ml.success) return;
  await insertWater(await createClient(), ml.data, 'manual');
  refresh();
}

export async function deleteWaterAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  await (await createClient()).from('water_logs').delete().eq('id', id.data);
  refresh();
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const optNum = (min: number, max: number) => z.preprocess((v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.'))), z.number().min(min).max(max).nullable());
const profileSchema = z.object({
  sex: z.preprocess((v) => (v === '' ? null : v), z.enum(['male', 'female']).nullable()),
  birth_date: z.preprocess((v) => (v === '' ? null : v), z.iso.date().nullable()),
  height_cm: optNum(100, 250),
  weight_kg: optNum(25, 300),
  goal: z.enum(['maintain', 'lose_slow']),
  target_water_ml: optNum(500, 6000),
  fasting_enabled: z.boolean(),
  fasting_protocol: z.enum(['16_8', '14_10', '18_6', 'custom']),
  eat_start: time,
  eat_end: time,
  remind_window_open: z.boolean(),
  remind_window_close: z.boolean(),
  remind_water: z.boolean(),
  water_interval_min: z.coerce.number().pipe(z.union([z.literal(60), z.literal(120), z.literal(180)])),
  water_start: time,
  water_end: time,
  daily_food_budget: optNum(1000, 1_000_000).transform((n) => (n == null ? null : Math.round(n))),
  avoid: z.array(z.string().trim().min(2).max(40)).max(20),
  remind_meals: z.boolean(),
});

export async function saveNutritionProfile(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireUser();
  const s = await createClient();
  const g = (k: string) => formData.get(k) ?? '';
  const on = (k: string) => formData.get(k) === 'on';
  const protocol = String(g('fasting_protocol'));
  const eatStart = String(g('eat_start'));
  const parsed = profileSchema.safeParse({
    sex: g('sex'), birth_date: g('birth_date'), height_cm: g('height_cm'), weight_kg: g('weight_kg'), goal: g('goal') || 'maintain',
    target_water_ml: g('target_water_ml'), fasting_enabled: on('fasting_enabled'), fasting_protocol: protocol, eat_start: eatStart,
    eat_end: protocol !== 'custom' && /^\d{2}:\d{2}$/.test(eatStart) ? eatEndFor(protocol as '16_8', eatStart) : g('eat_end'),
    remind_window_open: on('remind_window_open'), remind_window_close: on('remind_window_close'), remind_water: on('remind_water'),
    water_interval_min: g('water_interval_min'), water_start: g('water_start'), water_end: g('water_end'),
    daily_food_budget: String(g('daily_food_budget')).replace(/[^\d]/g, ''), remind_meals: on('remind_meals'),
    avoid: [...new Set(String(g('avoid')).split(',').map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 2))],
  });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    const MSG: Record<string, string> = {
      height_cm: 'Tinggi badan antara 100 dan 250 cm.', weight_kg: 'Berat badan antara 25 dan 300 kg.', target_water_ml: 'Target air antara 500 dan 6.000 mL.',
      birth_date: 'Tanggal lahir tidak valid.', eat_start: 'Isi jam mulai makan.', eat_end: 'Isi jam selesai makan.', water_start: 'Isi jam mulai pengingat minum.', water_end: 'Isi jam selesai pengingat minum.',
      daily_food_budget: 'Anggaran makan antara Rp1.000 dan Rp1.000.000 per hari.', avoid: 'Pantangan paling banyak 20 kata, masing-masing 2 sampai 40 huruf.',
    };
    return { ok: false, message: MSG[field] ?? 'Ada isian yang belum benar.' };
  }
  const v = parsed.data;
  if (v.eat_start === v.eat_end) return { ok: false, message: 'Jam mulai dan selesai makan tidak boleh sama.' };
  if (v.water_start >= v.water_end) return { ok: false, message: 'Rentang pengingat minum harus dari pagi ke malam di hari yang sama.' };
  if (v.goal === 'lose_slow' && !v.weight_kg) return { ok: false, message: 'Mode turun pelan butuh berat badan untuk menghitung target protein.' };

  const prev = await getNutritionProfile(s);
  let safety_ack_at = prev?.safety_ack_at ?? null;
  if (v.fasting_enabled && !safety_ack_at) {
    if (!on('safety_ack')) return { ok: false, message: 'Centang pernyataan keamanan dulu sebelum mengaktifkan puasa.' };
    safety_ack_at = new Date().toISOString();
  }
  const row = { ...v, safety_ack_at };
  const { error } = prev ? await s.from('nutrition_profiles').update(row).eq('id', prev.id) : await s.from('nutrition_profiles').insert(row);
  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };
  refresh();
  return { ok: true, message: v.fasting_enabled ? `Tersimpan. Jendela makan ${v.eat_start.replace(':', '.')} sampai ${v.eat_end.replace(':', '.')}.` : 'Tersimpan.' };
}

// ---------- Tahap B (D-77): catat cepat tanpa Gemini ----------

/** Makan tercatat: puasa yang berjalan ikut diakhiri (ended_by 'meal'). */
async function endFastByMeal(s: Awaited<ReturnType<typeof createClient>>, eatenAt: string) {
  const open = await getOpenFast(s);
  if (open && Date.parse(eatenAt) > Date.parse(open.started_at)) await closeFast(s, open.id, eatenAt, 'meal');
}

/** Ulangi satu catatan makan (mis. sarapan kemarin) dengan item dan angka yang sama, waktunya sekarang. */
export async function repeatMealAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  const s = await createClient();
  const meal = await getMeal(s, id.data);
  if (!meal?.items.length) return;
  const now = new Date().toISOString();
  const r = await insertMeal(s, { eaten_at: now, meal_type: mealTypeFor(zonedParts(now).time), source: 'repeat', note: meal.note },
    meal.items.map(({ id, ...it }) => { void id; return it; }));
  if (r.id) await endFastByMeal(s, now);
  refresh();
}

export async function deleteMealAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  await (await createClient()).from('meal_logs').delete().eq('id', id.data);
  refresh();
}

/** Ketuk cepat dari katalog: satu sajian (atau kelipatannya) dicatat sekarang. */
export async function logFoodAction(formData: FormData): Promise<void> {
  await requireUser();
  const p = z.object({ id: z.uuid(), servings: z.coerce.number().min(0.25).max(10).default(1) }).safeParse({ id: formData.get('id'), servings: formData.get('servings') ?? undefined });
  if (!p.success) return;
  const s = await createClient();
  const food = await getFood(s, p.data.id);
  if (!food) return;
  const grams = Math.round(food.serving_g * p.data.servings * 10) / 10;
  const now = new Date().toISOString();
  const r = await insertMeal(s, { eaten_at: now, meal_type: mealTypeFor(zonedParts(now).time), source: 'catalog' },
    [{ ...scaleNutrients(food, grams), name: food.name, grams, estimate: food.source === 'ai_estimate', food_id: food.id }]);
  if (r.id) await endFastByMeal(s, now);
  refresh();
  revalidatePath('/makan/katalog');
}

const foodForm = z.object({
  name: z.string().trim().min(1, 'Nama wajib diisi.').max(120),
  brand: z.string().trim().max(80).transform((v) => v || null),
  serving_label: z.string().trim().max(60).transform((v) => v || null),
  serving_g: z.preprocess((v) => String(v ?? '').replace(',', '.'), z.coerce.number({ message: 'Isi berat takaran saji.' }).positive('Isi berat takaran saji.').max(5000)),
  energy_kcal: z.preprocess((v) => String(v ?? '').replace(',', '.'), z.coerce.number({ message: 'Isi energi.' }).min(0).max(20_000)),
  protein_g: optNum(0, 1000), fat_g: optNum(0, 1000), carb_g: optNum(0, 2000), fiber_g: optNum(0, 500), sugar_g: optNum(0, 1000), sodium_mg: optNum(0, 50_000),
});

/** Tambah ke katalog dari isian sendiri, misalnya menyalin tabel Informasi Nilai Gizi. Angka per takaran saji. */
export async function saveFoodAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireUser();
  const raw = Object.fromEntries(['name', 'brand', 'serving_label', 'serving_g', ...NUTRIENTS].map((k) => [k, formData.get(k) ?? '']));
  const p = foodForm.safeParse(raw);
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message ?? 'Isian belum lengkap.' };
  const { name, brand, serving_label, serving_g, ...perServing } = p.data;
  const per100 = per100From(perServing as Nutrients, serving_g);
  if (per100.energy_kcal > 1000) return { ok: false, message: 'Energi per 100 g lebih dari 1000 kkal. Cek lagi berat takaran sajinya.' };
  const source = formData.get('source') === 'label' ? 'label' : 'manual';
  const { error } = await (await createClient()).from('foods').insert({ name, brand, serving_label, serving_g, ...per100, source });
  if (error) return { ok: false, message: error.code === '23505' ? 'Nama dan merek ini sudah ada di katalog.' : error.message };
  revalidatePath('/makan/katalog');
  return { ok: true, message: `${name} masuk katalog.` };
}

export async function deleteFoodAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  await (await createClient()).from('foods').delete().eq('id', id.data);
  revalidatePath('/makan/katalog');
}

// ---------- Tahap D (D-79): rencana makan, semuanya tanpa Gemini ----------

function refreshPlan() {
  revalidatePath('/makan/rencana');
  refresh();
}

/** Susun rencana untuk satu tanggal (hari ini sampai 7 hari ke depan). Rencana yang sudah ada isinya dimakan tidak ditimpa. */
export async function generatePlanAction(formData: FormData): Promise<void> {
  await requireUser();
  const today = todayIso();
  const date = z.string().refine((d) => isIsoDate(d) && d >= today && d <= addDays(today, 7)).safeParse(formData.get('date'));
  if (!date.success) return;
  const s = await createClient();
  const old = await getPlan(s, date.data);
  if (old?.items.some((i) => i.done_meal_log_id)) return;
  const { plans, inputs } = await buildPlans(s, [date.data], today);
  // dari Beranda (accept=1) rencana langsung dipakai, dari halaman Rencana jadi usulan dulu
  await savePlan(s, plans[0], formData.get('accept') === '1' ? 'accepted' : 'proposed', { energy_target: inputs[0].targets?.energy_kcal ?? null, budget: inputs[0].budget });
  refreshPlan();
}

export async function acceptPlanAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  await (await createClient()).from('meal_plans').update({ status: 'accepted' }).eq('id', id.data);
  refreshPlan();
}

export async function deletePlanAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  await (await createClient()).from('meal_plans').delete().eq('id', id.data);
  refreshPlan();
}

/** Ganti satu slot dengan kandidat terbaik berikutnya. Hanya baris itu yang diubah, slot lain dan tanda "sudah makan" tetap. */
export async function swapPlanItemAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  const s = await createClient();
  const item = await getPlanItem(s, id.data);
  if (!item || item.done_meal_log_id) return;
  const row = await getPlan(s, item.plan_date);
  if (!row) return;
  const input = await planInput(s, item.plan_date, todayIso());
  const next = swapInPlan(input, row, item.slot_time);
  const slot = next?.slots.find((x) => x.time === item.slot_time);
  if (!next || !slot?.candidate || slot.candidate.key === item.candidate_key) return;
  const [values] = planItemRows({ ...next, slots: [slot] }, row.id);
  const { meal_plan_id: _p, slot_time: _t, meal_type: _m, ...changes } = values;
  void _p; void _t; void _m;
  await s.from('meal_plan_items').update(changes).eq('id', item.id);
  await s.from('meal_plans').update({ notes: next.notes }).eq('id', row.id);
  refreshPlan();
}

export async function donePlanItemAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  await markPlanItemDone(await createClient(), id.data, new Date());
  refreshPlan();
}
