// Akses data modul Makan & Puasa (Tahap A). Dipakai halaman, server action, otomasi, dan tools Ra.
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, zonedToIso } from '../time';
import type { Sex } from './akg';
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
