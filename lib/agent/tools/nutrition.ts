// Tools Makan & Puasa. Tahap A (D-76): status puasa dan air minum. Tahap B (D-77): katalog pribadi dan catatan makan.
import { z } from 'zod';
import { AKG_SOURCE, akgTargets, DAILY_LIMITS, waterTarget } from '../../nutrition/akg';
import { fastingView, formatDuration, PROTOCOLS } from '../../nutrition/fasting';
import { goalTargets, itemLine, MEAL_LABEL, mealTypeFor, NUTRIENTS, per100From, scaleNutrients, sumItems, fmtNum, type MealType, type Nutrients } from '../../nutrition/meals';
import { foodCategoryId, getFood, getPlan, planItemRows, getNutritionProfile, getOpenFast, insertMeal, mealsOn, searchFoods, targetHoursFor, unloggedFoodTx, waterOn, type Food, type NewMealItem } from '../../nutrition/store';
import { addDays, zonedParts, zonedToIso } from '../../time';
import { dateStr, insertRow, isErr, money, rp, toIso, updateRow, when } from './common';
import { buildPlans } from '../../nutrition/plan-service';
import { addTransaction } from './finance';
import { fail, type ReadTool, type UndoOp, type WriteTool } from './types';

const clock = (iso: string) => zonedParts(iso).time.replace(':', '.');

export const getNutritionToday: ReadTool<z.ZodObject<Record<string, never>>> = {
  name: 'get_nutrition_today', module: 'nutrition', permission: 'read',
  description: 'Status puasa saat ini (jendela makan, lama puasa berjalan), air minum hari ini, makanan yang sudah dicatat hari ini beserta total gizinya, dan target gizi harian dari AKG 2019 serta batas gula, natrium, lemak.',
  parameters: z.object({}),
  async run(ctx) {
    const [p, open, water, meals, unlogged] = await Promise.all([
      getNutritionProfile(ctx.db), getOpenFast(ctx.db), waterOn(ctx.db, ctx.today), mealsOn(ctx.db, ctx.today),
      unloggedFoodTx(ctx.db, zonedToIso(addDays(ctx.today, -2))).catch(() => []),
    ]);
    const t = sumItems(meals.flatMap((m) => m.items));
    const eaten = {
      totals: t.total, unknown_in_some_items: t.partial, estimate_share: Math.round(t.estimateShare * 100) / 100,
      meals: meals.map((m) => ({ time: clock(m.eaten_at), type: MEAL_LABEL[m.meal_type], items: m.items.map(itemLine), paid: m.tx ? rp(m.tx.amount) : null })),
      limits: DAILY_LIMITS,
      // pengeluaran Makan & minum 3 hari terakhir yang belum dicatat isinya: tawarkan, jangan paksa (D-78)
      unlogged_food_spending: unlogged.map((t) => ({ transaction_id: t.id, when: `${zonedParts(t.occurred_at).date} ${clock(t.occurred_at)}`, amount: rp(t.amount), merchant: t.merchant ?? t.note, receipt_id: t.receipt_id })),
    };
    if (!p) return { ok: true, data: { profile: null, eaten_today: eaten, water_today_ml: water.total, note: 'Profil makan belum diisi. Arahkan pengguna ke halaman Makan & puasa, Pengaturan.' } };
    const akg = akgTargets(p.sex, p.birth_date, ctx.today);
    const v = fastingView(p, open, ctx.now);
    const fasting = v.mode === 'off' ? { active: false }
      : v.mode === 'fasting' ? { active: true, state: 'puasa', since: clock(v.sinceIso), elapsed: formatDuration(v.elapsedMin), target: formatDuration(v.targetMin), window_opens: clock(v.opensAt) }
      : v.mode === 'eating' ? { active: true, state: 'jendela makan', closes: clock(v.closesAt), remaining: formatDuration(v.remainingMin) }
      : { active: true, state: 'di luar jendela, puasa belum tercatat', window_opens: clock(v.opensAt) };
    return {
      ok: true,
      data: {
        protocol: p.fasting_protocol === 'custom' ? 'jadwal sendiri' : PROTOCOLS[p.fasting_protocol].label,
        eating_window: `${p.eat_start.slice(0, 5)}-${p.eat_end.slice(0, 5)}`,
        fasting,
        water_today_ml: water.total, water_target_ml: waterTarget(p, ctx.today),
        daily_targets: akg ? goalTargets(akg, p.goal, p.weight_kg) : null, targets_source: AKG_SOURCE, goal: p.goal,
        eaten_today: eaten,
      },
    };
  },
};

const waterParams = z.object({
  ml: z.preprocess((v) => (typeof v === 'string' ? Number(v.replace(/[^\d]/g, '')) : v), z.number().int().min(10).max(3000)).describe('Jumlah air dalam mL, mis. 250 untuk segelas, 600 untuk botol sedang'),
  at: when('Waktu minum, kosongkan untuk sekarang').optional(),
});
export const logWater: WriteTool<typeof waterParams, { ml: number; drank_at: string }> = {
  name: 'log_water', module: 'nutrition', permission: 'write',
  description: 'Catat air putih yang diminum pengguna.',
  parameters: waterParams,
  async prepare(ctx, a) {
    const drank_at = a.at ? toIso(a.at, zonedParts(ctx.now).time) : ctx.now.toISOString();
    if (!drank_at) return fail('Waktu minum tidak valid.', { field: 'at' });
    if (new Date(drank_at).getTime() > ctx.now.getTime() + 5 * 60_000) return fail('Waktu minum tidak boleh di masa depan.', { field: 'at' });
    return { ok: true, summary: `Minum air · ${a.ml} mL · ${clock(drank_at)}`, resolved: { ml: a.ml, drank_at } };
  },
  async commit(ctx, r) {
    const res = await insertRow(ctx, 'water_logs', { ml: r.ml, drank_at: r.drank_at, source: 'agent' });
    if (isErr(res)) return res;
    return { ok: true, data: { id: res.id }, undo: { ops: [res.undo] } };
  },
};

const startParams = z.object({ at: when('Waktu mulai puasa, kosongkan untuk sekarang').optional() });
export const startFast: WriteTool<typeof startParams, { started_at: string; target_hours: number }> = {
  name: 'start_fast', module: 'nutrition', permission: 'write',
  description: 'Mulai sesi puasa (intermittent fasting). Target jam diambil dari jadwal puasa di profil makan.',
  parameters: startParams,
  async prepare(ctx, a) {
    if (await getOpenFast(ctx.db)) return fail('Masih ada puasa yang berjalan. Akhiri dulu sebelum memulai yang baru.');
    const started_at = a.at ? toIso(a.at, zonedParts(ctx.now).time) : ctx.now.toISOString();
    if (!started_at || new Date(started_at).getTime() > ctx.now.getTime() + 5 * 60_000) return fail('Waktu mulai tidak valid.', { field: 'at' });
    const target_hours = targetHoursFor(await getNutritionProfile(ctx.db));
    return { ok: true, summary: `Mulai puasa · ${clock(started_at)} · target ${formatDuration(target_hours * 60)}`, resolved: { started_at, target_hours } };
  },
  async commit(ctx, r) {
    const res = await insertRow(ctx, 'fasting_sessions', { ...r, started_by: 'agent' });
    if (isErr(res)) return res;
    return { ok: true, data: { id: res.id }, undo: { ops: [res.undo] } };
  },
};

const endParams = z.object({ at: when('Waktu berhenti puasa (mulai makan), kosongkan untuk sekarang').optional() });
export const endFast: WriteTool<typeof endParams, { id: string; ended_at: string }> = {
  name: 'end_fast', module: 'nutrition', permission: 'write',
  description: 'Akhiri sesi puasa yang sedang berjalan, mis. saat pengguna bilang sudah mulai makan.',
  parameters: endParams,
  async prepare(ctx, a) {
    const open = await getOpenFast(ctx.db);
    if (!open) return fail('Tidak ada puasa yang sedang berjalan.');
    const ended_at = a.at ? toIso(a.at, zonedParts(ctx.now).time) : ctx.now.toISOString();
    if (!ended_at || Date.parse(ended_at) <= Date.parse(open.started_at) || new Date(ended_at).getTime() > ctx.now.getTime() + 5 * 60_000) return fail('Waktu berhenti puasa tidak valid.', { field: 'at' });
    const min = Math.round((new Date(ended_at).getTime() - new Date(open.started_at).getTime()) / 60_000);
    return { ok: true, summary: `Akhiri puasa · ${formatDuration(min)} dari ${formatDuration(open.target_hours * 60)} · ${clock(ended_at)}`, resolved: { id: open.id, ended_at } };
  },
  async commit(ctx, r) {
    const { data, error } = await ctx.db.from('fasting_sessions').update({ ended_at: r.ended_at, ended_by: 'agent' }).eq('id', r.id).is('ended_at', null).select('id');
    if (error) return fail(error.message);
    if (!data?.length) return fail('Puasa ini sudah diakhiri.');
    return { ok: true, data: { id: r.id }, undo: { ops: [{ op: 'update', table: 'fasting_sessions', id: r.id, values: { ended_at: null, ended_by: null } }] } };
  },
};

// ---------- Tahap B (D-77) ----------

const perServing = (f: Food) => scaleNutrients(f, f.serving_g);
const foodView = (f: Food) => ({
  food_id: f.id, name: f.brand ? `${f.name} (${f.brand})` : f.name, serving: `${f.serving_label ?? 'sajian'} = ${f.serving_g} g`,
  per_serving: perServing(f), source: f.source === 'ai_estimate' ? 'perkiraan' : f.source, times_eaten: f.use_count,
});

export const searchFood: ReadTool<z.ZodObject<{ query: z.ZodString }>> = {
  name: 'search_food', module: 'nutrition', permission: 'read',
  description: 'Cari makanan atau minuman di katalog pribadi pengguna (angka dari label kemasan, isian sendiri, atau perkiraan yang pernah disimpan). Panggil sebelum log_meal supaya memakai angka katalog.',
  parameters: z.object({ query: z.string().min(2).describe('Nama makanan, mis. "nasi uduk" atau "teh botol"') }),
  async run(ctx, a) {
    const found = await searchFoods(ctx.db, a.query);
    return { ok: true, data: found.length ? found.map(foodView) : { found: [], note: 'Tidak ada di katalog. Perkirakan sendiri di log_meal dan tandai sebagai perkiraan.' } };
  },
};

const num = (desc: string, max: number) => z.preprocess((v) => (typeof v === 'string' ? Number(v.replace(',', '.')) : v), z.number().min(0).max(max)).describe(desc);
const NUTRIENT_DESC: Record<string, [string, number]> = {
  energy_kcal: ['Energi (kkal)', 20_000], protein_g: ['Protein (g)', 1000], fat_g: ['Lemak total (g)', 1000], carb_g: ['Karbohidrat total (g)', 2000],
  fiber_g: ['Serat (g)', 500], sugar_g: ['Gula (g)', 1000], sodium_mg: ['Natrium/garam (mg)', 50_000],
};
/** Kolom gizi selain energi: boleh kosong (= tidak diketahui, bukan nol). */
const d = (k: string, suffix: string) => num(`${NUTRIENT_DESC[k][0]} ${suffix}`, NUTRIENT_DESC[k][1]).nullish();
const optionalNutrients = (suffix: string) => ({
  protein_g: d('protein_g', suffix), fat_g: d('fat_g', suffix), carb_g: d('carb_g', suffix),
  fiber_g: d('fiber_g', suffix), sugar_g: d('sugar_g', suffix), sodium_mg: d('sodium_mg', suffix),
});
const energy = (suffix: string) => num(`${NUTRIENT_DESC.energy_kcal[0]} ${suffix}`, NUTRIENT_DESC.energy_kcal[1]);
const pickNutrients = (a: Record<string, unknown>): Nutrients =>
  Object.fromEntries(NUTRIENTS.map((k) => [k, a[k] == null ? (k === 'energy_kcal' ? 0 : null) : Number(a[k])])) as Nutrients;

const itemSchema = z.object({
  food_id: z.string().optional().describe('food_id dari search_food bila makanan ada di katalog. Angka gizi lalu diambil dari katalog'),
  name: z.string().min(1).max(120).describe('Nama makanan atau minuman'),
  servings: num('Jumlah sajian katalog, mis. 1 atau 0,5. Hanya dengan food_id', 20).optional(),
  grams: num('Berat porsi dalam gram (minuman: mL). Wajib bila tanpa food_id', 5000).optional(),
  energy_kcal: energy('untuk SELURUH porsi ini. Wajib bila tanpa food_id').optional(),
  ...optionalNutrients('untuk SELURUH porsi ini'),
});

const mealParams = z.object({
  items: z.array(itemSchema).min(1).max(15).describe('Item yang dimakan atau diminum'),
  meal_type: z.enum(['breakfast', 'lunch', 'dinner', 'snack', 'drink']).optional().describe('Jenis makan. Kosongkan untuk ditebak dari jam'),
  at: when('Waktu makan, kosongkan untuk sekarang').optional(),
  note: z.string().max(300).optional().describe('Catatan singkat, mis. tempat makan'),
  price: money('Harga yang dibayar bila makanan dibeli. Diisi = transaksi pengeluaran "Makan & minum" ikut dibuat di kartu yang sama. Kosongkan bila masak sendiri, ditraktir, atau transaksinya sudah tercatat').optional(),
  account: z.string().optional().describe('Akun pembayaran untuk price, mis. "GoPay" atau "tunai"'),
  merchant: z.string().max(80).optional().describe('Tempat beli, mis. "Warteg dekat kampus"'),
  transaction_id: z.uuid().optional().describe('Tautkan ke transaksi pengeluaran makan yang SUDAH tercatat (dari get_nutrition_today unlogged_food_spending atau daftar transaksi). Jangan bersama price'),
});
type TxRow = Record<string, unknown>;
type MealResolved = { eaten_at: string; meal_type: MealType; note: string | null; items: NewMealItem[]; end_fast: string | null; tx: TxRow | null; link_tx: string | null };

export const logMeal: WriteTool<typeof mealParams, MealResolved> = {
  name: 'log_meal', module: 'nutrition', permission: 'write',
  description: 'Catat makanan dan minuman yang dimakan (selain air putih). Satu kartu untuk satu kali makan berisi beberapa item. Item dari katalog cukup food_id dan servings. Item lain berisi grams dan angka gizi perkiraanmu untuk seluruh porsi. Bila dibeli, isi price (dan account, merchant) supaya transaksinya tercatat sekaligus, atau transaction_id bila transaksinya sudah ada. Bila ada puasa yang berjalan, puasa ikut diakhiri.',
  parameters: mealParams,
  async prepare(ctx, a) {
    const eaten_at = a.at ? toIso(a.at, zonedParts(ctx.now).time) : ctx.now.toISOString();
    if (!eaten_at || new Date(eaten_at).getTime() > ctx.now.getTime() + 5 * 60_000) return fail('Waktu makan tidak valid.', { field: 'at' });
    const items: NewMealItem[] = [];
    for (const raw of a.items) {
      const it = raw;
      const food = it.food_id ? await getFood(ctx.db, it.food_id) : null;
      if (it.food_id && !food) return fail(`food_id untuk "${it.name}" tidak ada di katalog. Cari ulang dengan search_food.`, { field: 'items' });
      if (food) {
        const grams = it.grams ?? Math.round(food.serving_g * (it.servings ?? 1) * 10) / 10;
        if (!(grams > 0)) return fail(`Porsi "${it.name}" tidak valid.`, { field: 'items' });
        items.push({ ...scaleNutrients(food, grams), name: food.name, grams, estimate: food.source === 'ai_estimate', food_id: food.id });
      } else {
        if (!(Number(it.grams) > 0) || it.energy_kcal == null) return fail(`Item "${it.name}" butuh grams dan energy_kcal (perkiraan) karena tidak ada di katalog.`, { field: 'items' });
        items.push({ ...pickNutrients(it as Record<string, unknown>), name: it.name.trim(), grams: Number(it.grams), estimate: true, food_id: null });
      }
    }
    const meal_type = a.meal_type ?? mealTypeFor(zonedParts(eaten_at).time);
    const open = await getOpenFast(ctx.db);
    const end_fast = open && Date.parse(eaten_at) > Date.parse(open.started_at) ? open.id : null;
    const total = items.reduce((n, i) => n + i.energy_kcal, 0);
    const estimates = items.filter((i) => i.estimate).map((i) => i.name);

    // Tahap C (D-78): transaksi baru lewat jalur add_transaction yang sama, atau tautan ke transaksi lama
    if (a.price && a.transaction_id) return fail('Pilih salah satu: price untuk transaksi baru, atau transaction_id untuk transaksi yang sudah ada.', { field: 'price' });
    let tx: TxRow | null = null, txLabel = '', txWarn = '';
    if (a.price) {
      const p = await addTransaction.prepare(ctx, { kind: 'expense', amount: a.price, account: a.account, merchant: a.merchant, note: a.note, occurred_at: eaten_at });
      if (!p.ok) return p;
      const cat = await foodCategoryId(ctx.db);
      tx = { ...(p.resolved as TxRow), category_id: cat ?? (p.resolved as TxRow).category_id };
      txLabel = ` · ${rp(a.price)} · ${p.summary.split(' · ')[2] ?? ''}`;
      if (p.doubtful?.includes('account')) txWarn = 'Akun tidak disebut, dipilih akun yang paling sering dipakai.';
    }
    let link_tx: string | null = null;
    if (a.transaction_id) {
      const { data: t } = await ctx.db.from('transactions').select('id,amount,kind,merchant').eq('id', a.transaction_id).maybeSingle();
      if (!t || t.kind !== 'expense') return fail('Transaksi pengeluaran itu tidak ditemukan.', { field: 'transaction_id' });
      link_tx = t.id as string;
      txLabel = ` · ${rp(t.amount)} · transaksi tercatat${t.merchant ? ` (${t.merchant})` : ''}`;
    }
    return {
      ok: true,
      summary: `${MEAL_LABEL[meal_type]} · ${clock(eaten_at)} · ${items.length} item · ${estimates.length ? '±' : ''}${fmtNum(total)} kkal${txLabel}`,
      resolved: { eaten_at, meal_type, note: a.note?.trim() || a.merchant?.trim() || null, items, end_fast, tx, link_tx },
      doubtful: txWarn ? ['account'] : undefined,
      warning: [
        estimates.length ? `Angka ${estimates.join(', ')} adalah perkiraan Ra. Ubah lewat chat bila porsinya beda.` : '',
        tx ? 'Pengeluaran Makan & minum ikut dicatat.' : '',
        txWarn,
        end_fast ? 'Puasa yang berjalan ikut diakhiri.' : '',
      ].filter(Boolean).join(' ') || undefined,
    };
  },
  async commit(ctx, r) {
    const ops: UndoOp[] = [];
    let transaction_id = r.link_tx;
    if (r.tx) {
      // transaksi dulu (saldo lewat pemicu database), lalu catatan makan yang menunjuknya; undo menghapus keduanya
      const t = await insertRow(ctx, 'transactions', r.tx);
      if (isErr(t)) return t;
      ops.push(t.undo);
      transaction_id = t.id;
    }
    const res = await insertMeal(ctx.db, { eaten_at: r.eaten_at, meal_type: r.meal_type, source: 'agent', note: r.note, transaction_id }, r.items);
    if (!res.id) {
      if (r.tx && transaction_id) await ctx.db.from('transactions').delete().eq('id', transaction_id);
      return fail(res.error ?? 'Gagal menyimpan catatan makan.');
    }
    ops.push({ op: 'delete', table: 'meal_logs', id: res.id });
    let fastEnded = false;
    if (r.end_fast) {
      const { data } = await ctx.db.from('fasting_sessions').update({ ended_at: r.eaten_at, ended_by: 'meal' }).eq('id', r.end_fast).is('ended_at', null).select('id');
      if (data?.length) {
        fastEnded = true;
        ops.push({ op: 'update', table: 'fasting_sessions', id: r.end_fast, values: { ended_at: null, ended_by: null } });
      }
    }
    return { ok: true, data: { id: res.id, fast_ended: fastEnded, transaction_id }, undo: { ops } };
  },
};

const foodParams = z.object({
  name: z.string().min(1).max(120).describe('Nama produk atau makanan, mis. "Teh botol" atau "Nasi uduk warung kampus"'),
  brand: z.string().max(80).optional().describe('Merek, bila produk kemasan'),
  serving_label: z.string().max(60).optional().describe('Takaran saji seperti tertulis, mis. "1 botol" atau "1 bungkus"'),
  serving_g: num('Berat satu takaran saji dalam gram atau mL', 5000).refine((n) => n > 0, 'Takaran saji harus lebih dari 0.'),
  energy_kcal: energy('per satu takaran saji'),
  ...optionalNutrients('per satu takaran saji'),
  source: z.enum(['label', 'estimate']).describe('"label" bila angka disalin dari tabel Informasi Nilai Gizi kemasan, "estimate" bila perkiraanmu'),
}).describe('Angka gizi untuk SATU takaran saji');
type FoodResolved = { id: string | null; row: Record<string, unknown> };

export const saveFood: WriteTool<typeof foodParams, FoodResolved> = {
  name: 'save_food', module: 'nutrition', permission: 'write',
  description: 'Simpan makanan atau minuman ke katalog pribadi supaya pencatatan berikutnya tidak perlu menebak. Untuk foto label "Informasi Nilai Gizi", salin angka per takaran saji apa adanya. Bila nama dan merek sudah ada, angkanya diperbarui.',
  parameters: foodParams,
  async prepare(ctx, a) {
    const n = pickNutrients(a as unknown as Record<string, unknown>);
    const per100 = per100From(n, a.serving_g);
    if (per100.energy_kcal > 1000) return fail('Energi per 100 g lebih dari 1000 kkal. Cek lagi takaran sajinya.', { field: 'serving_g' });
    const brand = a.brand?.trim() || null;
    const existing = (await searchFoods(ctx.db, a.name, 20)).find((f) => f.name.toLowerCase() === a.name.trim().toLowerCase() && (f.brand ?? '').toLowerCase() === (brand ?? '').toLowerCase());
    const row = { name: a.name.trim(), brand, serving_label: a.serving_label?.trim() || null, serving_g: a.serving_g, ...per100, source: a.source === 'label' ? 'label' : 'ai_estimate' };
    const missing = NUTRIENTS.filter((k) => n[k] == null);
    return {
      ok: true,
      summary: `${existing ? 'Perbarui' : 'Simpan'} katalog · ${row.name}${brand ? ` (${brand})` : ''} · ${a.serving_label ?? 'sajian'} ${a.serving_g} g · ${fmtNum(n.energy_kcal)} kkal${n.sugar_g != null ? ` · gula ${n.sugar_g} g` : ''}`,
      resolved: { id: existing?.id ?? null, row },
      warning: [a.source === 'label' ? '' : 'Angka perkiraan Ra, bukan dari label.', missing.length ? `Tidak tercantum: ${missing.map((k) => NUTRIENT_DESC[k][0].split(' ')[0].toLowerCase()).join(', ')}.` : ''].filter(Boolean).join(' ') || undefined,
    };
  },
  async commit(ctx, r) {
    if (r.id) {
      const res = await updateRow(ctx, 'foods', r.id, r.row);
      if (isErr(res)) return res;
      return { ok: true, data: { id: r.id }, undo: { ops: [res] } };
    }
    const res = await insertRow(ctx, 'foods', r.row);
    if (isErr(res)) return res;
    return { ok: true, data: { id: res.id }, undo: { ops: [res.undo] } };
  },
};

// ---------- Tahap D (D-79) ----------

const planParams = z.object({
  start: dateStr('Tanggal pertama rencana, kosongkan untuk besok').optional(),
  days: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.number().int().min(1).max(7)).optional().describe('Jumlah hari, 1 sampai 7. Bawaan 1'),
  budget: money('Anggaran makan per hari bila pengguna menyebut angka lain dari profil').optional(),
  avoid: z.array(z.string().min(2).max(40)).max(10).optional().describe('Pantangan tambahan untuk rencana ini saja, mis. ["gorengan"]'),
});
type PlanResolved = { days: { date: string; plan: Record<string, unknown>; items: Record<string, unknown>[] }[] };

export const planMeals: WriteTool<typeof planParams, PlanResolved> = {
  name: 'plan_meals', module: 'nutrition', permission: 'write',
  description: 'Susun rencana makan 1 sampai 7 hari dengan mesin rencana Kompas (tanpa model): memilih dari menu yang pernah dicatat dan katalog, mengikuti jendela makan, target gizi, batas gula/natrium/lemak, anggaran, dan pantangan. Jangan mengarang menu sendiri di sini. Rencana lama di tanggal yang sama diganti.',
  parameters: planParams,
  async prepare(ctx, a) {
    const start = a.start ?? addDays(ctx.today, 1);
    if (start < ctx.today || start > addDays(ctx.today, 7)) return fail('Rencana hanya untuk hari ini sampai 7 hari ke depan.', { field: 'start' });
    const dates = Array.from({ length: a.days ?? 1 }, (_, i) => addDays(start, i)).filter((d) => d <= addDays(ctx.today, 7));
    for (const d of dates) {
      const old = await getPlan(ctx.db, d);
      if (old?.items.some((i) => i.done_meal_log_id)) return fail(`Rencana ${d} sudah ada yang dimakan, jadi tidak diganti. Pilih tanggal lain.`, { field: 'start' });
    }
    const { plans, inputs } = await buildPlans(ctx.db, dates, ctx.today, { budget: a.budget, avoid: a.avoid });
    if (plans.every((p) => p.slots.every((s) => !s.candidate))) return fail('Belum ada menu yang dikenal. Minta pengguna mencatat makan beberapa hari atau mengisi katalog dulu.');
    const days = plans.map((p, i) => ({
      date: p.date,
      plan: { plan_date: p.date, status: 'accepted', notes: p.notes, energy_target: inputs[i].targets?.energy_kcal ?? null, budget: inputs[i].budget },
      items: planItemRows(p, '00000000-0000-0000-0000-000000000000').map(({ meal_plan_id: _m, ...r }) => { void _m; return r; }),
    }));
    const first = plans[0];
    const kcal = Math.round(first.totals.energy_kcal);
    return {
      ok: true,
      summary: `Rencana makan · ${dates.length === 1 ? dates[0] : `${dates[0]} sampai ${dates[dates.length - 1]}`} · ${dates.length} hari · ${first.slots.filter((s) => s.candidate).map((s) => `${s.time.replace(':', '.')} ${s.candidate!.label}`).join(', ').slice(0, 140)} · ±${fmtNum(kcal)} kkal/hari pertama`,
      resolved: { days },
      warning: first.notes.join(' ') || undefined,
    };
  },
  async commit(ctx, r) {
    const ops: UndoOp[] = [];
    for (const d of r.days) {
      const { data: old } = await ctx.db.from('meal_plans').select('*').eq('plan_date', d.date).maybeSingle();
      if (old) {
        const { data: oldItems } = await ctx.db.from('meal_plan_items').select('*').eq('meal_plan_id', old.id);
        // urutan dibalik saat undo: hapus rencana baru, pulihkan rencana lama, lalu itemnya
        const strip = (x: Record<string, unknown>) => { const { user_id: _u, created_at: _c, ...rest } = x; void _u; void _c; return rest; };
        for (const it of oldItems ?? []) ops.push({ op: 'restore', table: 'meal_plan_items', row: strip(it) });
        ops.push({ op: 'restore', table: 'meal_plans', row: strip(old) });
        const del = await ctx.db.from('meal_plans').delete().eq('id', old.id);
        if (del.error) return fail(`Gagal mengganti rencana ${d.date}: ${del.error.message}`);
      }
      const p = await insertRow(ctx, 'meal_plans', d.plan);
      if (isErr(p)) return p;
      if (d.items.length) {
        const res = await ctx.db.from('meal_plan_items').insert(d.items.map((it) => ({ ...it, meal_plan_id: p.id })));
        if (res.error) { await ctx.db.from('meal_plans').delete().eq('id', p.id); return fail(`Gagal menyimpan rencana ${d.date}: ${res.error.message}`); }
      }
      ops.push(p.undo);
    }
    return { ok: true, data: { dates: r.days.map((d) => d.date) }, undo: { ops } };
  },
};

export const nutritionTools = [getNutritionToday, logWater, startFast, endFast, searchFood, logMeal, saveFood, planMeals];
