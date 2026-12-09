// Akses data modul Makan & Puasa (Tahap A puasa dan air, Tahap B catat makan). Dipakai halaman, server action, otomasi, dan tools Ra.
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, zonedToIso } from '../time';
import type { Sex } from './akg';
import { NUTRIENTS, type MealItem, type MealType, type Nutrients } from './meals';
import { scheduledFastHours, type FastingProfile, type OpenSession } from './fasting';

export type NutritionProfile = FastingProfile & {
  id: string; sex: Sex | null; birth_date: string | null; height_cm: number | null; weight_kg: number | null;
  goal: 'maintain' | 'lose_slow'; target_water_ml: number | null; safety_ack_at: string | null;
};
export type FastSession = OpenSession & { ended_at: string | null; ended_by: string | null; started_by: string };
export type WaterLog = { id: string; drank_at: string; ml: number; source: string };

const PROFILE_COLS = 'id,sex,birth_date,height_cm,weight_kg,goal,target_water_ml,fasting_enabled,fasting_protocol,eat_start,eat_end,safety_ack_at,remind_window_open,remind_window_close,remind_water,water_interval_min,water_start,water_end';

export async function getNutritionProfile(db: SupabaseClient): Promise<NutritionProfile | null> {
  const { data, error } = await db.from('nutrition_profiles').select(PROFILE_COLS).maybeSingle();
  if (error) throw new Error(`Gagal memuat profil makan: ${error.message}`);
  if (!data) return null;
  const n = (v: unknown) => (v == null ? null : Number(v));
  return { ...(data as unknown as NutritionProfile), height_cm: n(data.height_cm), weight_kg: n(data.weight_kg) };
}

export async function getOpenFast(db: SupabaseClient): Promise<FastSession | null> {
  const { data } = await db.from('fasting_sessions').select('id,started_at,ended_at,target_hours,started_by,ended_by').is('ended_at', null).maybeSingle();
  return data ? { ...(data as FastSession), target_hours: Number(data.target_hours) } : null;
}

export async function recentFasts(db: SupabaseClient, limit = 7): Promise<FastSession[]> {
  const { data } = await db.from('fasting_sessions').select('id,started_at,ended_at,target_hours,started_by,ended_by').not('ended_at', 'is', null)
    .order('started_at', { ascending: false }).limit(limit);
  return (data ?? []).map((r) => ({ ...(r as FastSession), target_hours: Number(r.target_hours) }));
}

export async function waterOn(db: SupabaseClient, date: string): Promise<{ total: number; logs: WaterLog[] }> {
  const { data } = await db.from('water_logs').select('id,drank_at,ml,source').gte('drank_at', zonedToIso(date)).lt('drank_at', zonedToIso(addDays(date, 1)))
    .order('drank_at', { ascending: false });
  const logs = (data ?? []) as WaterLog[];
  return { total: logs.reduce((n, l) => n + l.ml, 0), logs };
}

/** Target jam untuk sesi baru: lama puasa menurut jadwal profil, atau 16 jam. */
export const targetHoursFor = (p: NutritionProfile | null) => (p ? scheduledFastHours(p) : 16);

type Db = SupabaseClient;
export async function insertFast(db: Db, row: { started_at: string; target_hours: number; started_by: 'manual' | 'schedule' | 'agent' }): Promise<{ id?: string; error?: string }> {
  const { data, error } = await db.from('fasting_sessions').insert(row).select('id').single();
  if (error) return { error: error.code === '23505' ? 'Masih ada puasa yang berjalan.' : error.message };
  return { id: data.id as string };
}

export async function closeFast(db: Db, id: string, ended_at: string, ended_by: 'manual' | 'meal' | 'schedule' | 'agent' | 'push'): Promise<{ error?: string }> {
  const { error } = await db.from('fasting_sessions').update({ ended_at, ended_by }).eq('id', id).is('ended_at', null);
  return error ? { error: error.message } : {};
}

export async function insertWater(db: Db, ml: number, source: 'manual' | 'push' | 'agent', drank_at?: string): Promise<{ id?: string; error?: string }> {
  const { data, error } = await db.from('water_logs').insert({ ml, source, ...(drank_at ? { drank_at } : {}) }).select('id').single();
  return error ? { error: error.message } : { id: data.id as string };
}

// ---------- Tahap B: katalog pribadi dan catatan makan (D-77) ----------

export type Food = Nutrients & {
  id: string; name: string; brand: string | null; serving_label: string | null; serving_g: number;
  source: 'label' | 'manual' | 'ai_estimate' | 'tkpi'; use_count: number;
};
export type MealLog = {
  id: string; eaten_at: string; meal_type: MealType; source: string; note: string | null;
  /** Tahap C (D-78): transaksi pembelian, bila makanan dibeli. */
  transaction_id: string | null; tx: { amount: number; merchant: string | null } | null;
  items: (MealItem & { id: string; food_id: string | null })[] };

const FOOD_COLS: string = `id,name,brand,serving_label,serving_g,source,use_count,${NUTRIENTS.join(',')}`;
const ITEM_COLS: string = `id,food_id,name,grams,estimate,${NUTRIENTS.join(',')}`;
const MEAL_COLS: string = `id,eaten_at,meal_type,source,note,transaction_id,transactions(amount,merchant),meal_log_items(${ITEM_COLS})`;

/** Supabase mengembalikan numeric sebagai string: ubah kolom gizi menjadi angka, null tetap null. */
function nums<T extends Record<string, unknown>>(r: T, keys: readonly string[]): T {
  const out: Record<string, unknown> = { ...r };
  for (const k of keys) out[k] = r[k] == null ? null : Number(r[k]);
  return out as T;
}
const toFood = (r: unknown) => nums(r as Record<string, unknown>, [...NUTRIENTS, 'serving_g']) as unknown as Food;

export async function listFoods(db: Db, limit = 200): Promise<Food[]> {
  const { data, error } = await db.from('foods').select(FOOD_COLS).order('use_count', { ascending: false }).order('name').limit(limit);
  if (error) throw new Error(`Gagal memuat katalog: ${error.message}`);
  return (data ?? []).map(toFood);
}

export async function getFood(db: Db, id: string): Promise<Food | null> {
  const { data } = await db.from('foods').select(FOOD_COLS).eq('id', id).maybeSingle();
  return data ? toFood(data) : null;
}

/** Cari di katalog pribadi: nama atau merek mengandung semua kata kunci. Yang paling sering dipakai lebih dulu. */
export async function searchFoods(db: Db, query: string, limit = 8): Promise<Food[]> {
  const words = query.toLowerCase().replace(/[%_,().:*"\\]/g, ' ').split(/\s+/).filter((w) => w.length >= 2).slice(0, 4);
  if (!words.length) return [];
  // kata terpanjang disaring di database, sisanya di sini (filter or berulang tidak didukung PostgREST)
  const [first] = [...words].sort((a, b) => b.length - a.length);
  const { data } = await db.from('foods').select(FOOD_COLS).or(`name.ilike.*${first}*,brand.ilike.*${first}*`)
    .order('use_count', { ascending: false }).limit(50);
  return (data ?? []).map(toFood)
    .filter((f) => words.every((w) => `${f.name} ${f.brand ?? ''}`.toLowerCase().includes(w)))
    .slice(0, limit);
}

function toMeal(m: unknown): MealLog {
  const { meal_log_items, transactions, ...rest } = m as Record<string, unknown> & { meal_log_items: Record<string, unknown>[]; transactions: { amount: unknown; merchant: string | null } | null };
  const tx = transactions ? { amount: Number(transactions.amount), merchant: transactions.merchant } : null;
  return { ...(rest as Omit<MealLog, 'items' | 'tx'>), tx, items: (meal_log_items ?? []).map((i) => nums(i, [...NUTRIENTS, 'grams']) as unknown as MealLog['items'][number]) };
}

export async function getMeal(db: Db, id: string): Promise<MealLog | null> {
  const { data } = await db.from('meal_logs').select(MEAL_COLS).eq('id', id).maybeSingle();
  return data ? toMeal(data) : null;
}

export async function mealsBetween(db: Db, fromIso: string, toIso: string): Promise<MealLog[]> {
  const { data, error } = await db.from('meal_logs').select(MEAL_COLS)
    .gte('eaten_at', fromIso).lt('eaten_at', toIso).order('eaten_at', { ascending: true });
  if (error) throw new Error(`Gagal memuat catatan makan: ${error.message}`);
  return (data ?? []).map(toMeal);
}

export const mealsOn = (db: Db, date: string) => mealsBetween(db, zonedToIso(date), zonedToIso(addDays(date, 1)));

export type NewMealItem = Nutrients & { name: string; grams: number; estimate: boolean; food_id?: string | null };

/** Simpan satu catatan makan beserta itemnya. Bila item gagal, catatan dihapus lagi supaya tidak ada catatan kosong. */
export async function insertMeal(db: Db, meal: { eaten_at: string; meal_type: MealType; source: 'manual' | 'agent' | 'repeat' | 'catalog'; note?: string | null; transaction_id?: string | null }, items: NewMealItem[]): Promise<{ id?: string; error?: string }> {
  if (!items.length) return { error: 'Catatan makan butuh minimal satu item.' };
  const { data, error } = await db.from('meal_logs').insert({ ...meal, note: meal.note ?? null }).select('id').single();
  if (error || !data) return { error: error?.message ?? 'Gagal menyimpan catatan makan.' };
  const rows = items.map((it) => ({ ...it, food_id: it.food_id ?? null, meal_log_id: data.id }));
  const res = await db.from('meal_log_items').insert(rows);
  if (res.error) {
    await db.from('meal_logs').delete().eq('id', data.id);
    return { error: res.error.message };
  }
  const foodIds = [...new Set(items.map((i) => i.food_id).filter((x): x is string => !!x))];
  if (foodIds.length) await bumpFoods(db, foodIds);
  return { id: data.id as string };
}

/** Naikkan hitungan pakai katalog supaya yang sering dimakan muncul paling atas. Gagal di sini tidak membatalkan catatan. */
async function bumpFoods(db: Db, ids: string[]) {
  const { data } = await db.from('foods').select('id,use_count').in('id', ids);
  const now = new Date().toISOString();
  await Promise.all((data ?? []).map((f) => db.from('foods').update({ use_count: Number(f.use_count) + 1, last_used_at: now }).eq('id', f.id)));
}

// ---------- Tahap C: sambungan ke keuangan (D-78) ----------

export type FoodTx = { id: string; occurred_at: string; amount: number; merchant: string | null; note: string | null; receipt_id: string | null };

/** Id kategori bawaan "Makan & minum" milik pengguna. */
export async function foodCategoryId(db: Db): Promise<string | null> {
  const { data } = await db.from('categories').select('id').eq('slug', 'o_makan').maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/** Pengeluaran "Makan & minum" sejak `fromIso` yang belum punya catatan makan, terbaru dulu. */
export async function unloggedFoodTx(db: Db, fromIso: string, limit = 5): Promise<FoodTx[]> {
  const cat = await foodCategoryId(db);
  if (!cat) return [];
  const { data } = await db.from('transactions').select('id,occurred_at,amount,merchant,note,receipt_id,meal_logs(id)')
    .eq('kind', 'expense').eq('category_id', cat).gte('occurred_at', fromIso).order('occurred_at', { ascending: false }).limit(30);
  return (data ?? [])
    .filter((t) => !((t as { meal_logs?: unknown[] }).meal_logs ?? []).length)
    .slice(0, limit)
    .map((t) => ({ id: t.id as string, occurred_at: t.occurred_at as string, amount: Number(t.amount), merchant: (t.merchant as string | null) ?? null, note: (t.note as string | null) ?? null, receipt_id: (t.receipt_id as string | null) ?? null }));
}

/** Id transaksi (dari daftar) yang punya catatan makan, untuk ikon di daftar Uang. */
export async function txWithMeals(db: Db, txIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  // dipecah per 100 id supaya URL PostgREST tidak terlalu panjang
  for (let i = 0; i < txIds.length; i += 100) {
    const { data, error } = await db.from('meal_logs').select('transaction_id').in('transaction_id', txIds.slice(i, i + 100));
    if (error) return out;
    for (const r of data ?? []) out.add(r.transaction_id as string);
  }
  return out;
}

export async function mealsForTx(db: Db, txId: string): Promise<MealLog[]> {
  const { data, error } = await db.from('meal_logs').select(MEAL_COLS).eq('transaction_id', txId).order('eaten_at');
  return error ? [] : (data ?? []).map(toMeal);
}

/** Semua pengeluaran kategori Makan & minum sejak `fromIso` (untuk wawasan biaya gizi). */
export async function foodSpendSince(db: Db, fromIso: string): Promise<{ txs: { id: string; occurred_at: string; amount: number; merchant: string | null }[]; budget: number | null }> {
  const { data: cat } = await db.from('categories').select('id,monthly_budget').eq('slug', 'o_makan').maybeSingle();
  if (!cat) return { txs: [], budget: null };
  const { data } = await db.from('transactions').select('id,occurred_at,amount,merchant').eq('kind', 'expense').eq('category_id', cat.id).gte('occurred_at', fromIso);
  return {
    txs: (data ?? []).map((t) => ({ id: t.id as string, occurred_at: t.occurred_at as string, amount: Number(t.amount), merchant: (t.merchant as string | null) ?? null })),
    budget: cat.monthly_budget == null ? null : Number(cat.monthly_budget),
  };
}
