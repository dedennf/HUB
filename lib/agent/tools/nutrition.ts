// Tools Makan & Puasa, Tahap A (D-76): status puasa dan air minum. Catatan makan dan gizi menyusul di Tahap B.
import { z } from 'zod';
import { AKG_SOURCE, akgTargets, waterTarget } from '../../nutrition/akg';
import { fastingView, formatDuration, PROTOCOLS } from '../../nutrition/fasting';
import { getNutritionProfile, getOpenFast, targetHoursFor, waterOn } from '../../nutrition/store';
import { zonedParts } from '../../time';
import { insertRow, isErr, toIso, when } from './common';
import { fail, type ReadTool, type WriteTool } from './types';

const clock = (iso: string) => zonedParts(iso).time.replace(':', '.');

export const getNutritionToday: ReadTool<z.ZodObject<Record<string, never>>> = {
  name: 'get_nutrition_today', module: 'nutrition', permission: 'read',
  description: 'Status puasa saat ini (jendela makan, lama puasa berjalan), air minum hari ini terhadap target, dan target gizi harian dari AKG 2019.',
  parameters: z.object({}),
  async run(ctx) {
    const [p, open, water] = await Promise.all([getNutritionProfile(ctx.db), getOpenFast(ctx.db), waterOn(ctx.db, ctx.today)]);
    if (!p) return { ok: true, data: { profile: null, note: 'Profil makan belum diisi. Arahkan pengguna ke halaman Makan & puasa, Pengaturan.' } };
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
        daily_targets: akgTargets(p.sex, p.birth_date, ctx.today), targets_source: AKG_SOURCE, goal: p.goal,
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
    if (!ended_at || ended_at <= open.started_at || new Date(ended_at).getTime() > ctx.now.getTime() + 5 * 60_000) return fail('Waktu berhenti puasa tidak valid.', { field: 'at' });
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

export const nutritionTools = [getNutritionToday, logWater, startFast, endFast];
