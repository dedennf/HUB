// Otomasi bawaan (SPEC 8.5). Semua bisa dinonaktifkan di halaman Otomasi.
// Mode "agent" di sini hanya menyarankan: notifikasi, atau usulan di agent_actions yang dikonfirmasi pengguna (SPEC 8.1).
// Isinya disusun kode dari data (D-50), bukan teks bebas Gemini, supaya pasti, cepat, dan tidak memakan kuota.
import type { SupabaseClient } from '@supabase/supabase-js';
import { proposeAction } from '@/lib/agent/actions';
import { callTool } from '@/lib/agent/executor';
import { writeBackup } from '@/lib/backup';
import { formatRp } from '@/lib/format';
import type { NotificationInput } from '@/lib/notify';
import { addDays, isoWeekday, zonedParts, zonedToIso } from '@/lib/time';
import { waterTarget } from '@/lib/nutrition/akg';
import {
  formatDuration, hhmm as clock, scheduledFastHours, scheduledStartDue, staleSessionEnd, waterSlotDue, windowCloseSoonDue, windowOpenDue,
} from '@/lib/nutrition/fasting';
import { mealReminderDue } from '@/lib/nutrition/planner';
import { closeFast, getNutritionProfile, getOpenFast, getPlan, insertFast, mealsOn, waterOn } from '@/lib/nutrition/store';
import { dailyCron, inQuiet, type Quiet } from './time';

export type TickEnv = {
  db: SupabaseClient; now: Date; today: string; quiet: Quiet; settings: Record<string, unknown>;
  notify: (n: NotificationInput) => Promise<boolean>;
};
export type RunOutput = { summary: string; notified: number; proposed?: number; written?: number; skipped?: boolean };
export type Trigger = { type: 'schedule'; cron: string } | { type: 'event'; event: string } | { type: 'threshold'; [k: string]: unknown };

type SystemDef = {
  key: string; name: string; mode: 'rule' | 'agent'; description: string; auto_write?: boolean;
  trigger: (settings: Record<string, unknown>) => Trigger;
  run: (env: TickEnv, payload?: { id?: string }) => Promise<RunOutput>;
};

const EVERY_TICK = '*/5 * * * *';
const ctxOf = (env: TickEnv) => ({ db: env.db, now: env.now, today: env.today });
const hm = (iso: string) => zonedParts(iso).time.replace(':', '.');
const dayName = (d: string, today: string) => (d === today ? 'hari ini' : d === addDays(today, 1) ? 'besok' : new Date(`${d}T12:00:00Z`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }));
const ok = (summary: string, notified = 0, extra: Partial<RunOutput> = {}): RunOutput => ({ summary, notified, ...extra });

async function openTasks(db: SupabaseClient, untilIso: string) {
  const { data } = await db.from('tasks').select('id,title,due_at,kind,status').in('status', ['todo', 'in_progress']).is('parent_id', null)
    .not('due_at', 'is', null).lte('due_at', untilIso).order('due_at');
  return data ?? [];
}

async function classesOn(env: TickEnv, date: string): Promise<{ course?: string; start: string }[]> {
  const r = await callTool(ctxOf(env), 'get_course_schedule', { date });
  return r.kind === 'read' ? ((r.data as { classes?: { course?: string; start: string }[] }).classes ?? []) : [];
}

/* ---------------- penangan ---------------- */

async function briefing(env: TickEnv): Promise<RunOutput> {
  const { db, today, now } = env;
  const [classes, tasks, bills, accounts, vocab] = await Promise.all([
    classesOn(env, today),
    openTasks(db, zonedToIso(addDays(today, 3), '23:59')),
    db.from('bills').select('name,amount,next_due_date').eq('is_active', true).lte('next_due_date', addDays(today, 3)).order('next_due_date').then((r) => r.data ?? []),
    db.from('accounts').select('name,balance,type').eq('is_archived', false).neq('type', 'investment').then((r) => r.data ?? []),
    db.from('vocab').select('id', { count: 'exact', head: true }).lte('due_at', now.toISOString()).then((r) => r.count ?? 0),
  ]);
  // satu kosakata hari ini (SPEC 8.5): kata jatuh tempo yang paling lama, atau kata terbaru
  const { data: word } = await db.from('vocab').select('term,meaning_id').order('due_at').limit(1).maybeSingle();
  // rencana makan hari ini (D-79), tabel bisa belum ada sebelum migrasi 0028
  const plan = await getPlan(db, today).catch(() => null);
  const mealLine = plan?.status === 'accepted' && plan.items.length ? `Rencana makan: ${plan.items.map((i) => `${clock(i.slot_time).replace(':', '.')} ${i.label}`).join(', ').slice(0, 160)}.` : '';
  const lines = [
    classes.length ? `Kuliah: ${classes.map((c) => `${c.course ?? 'kelas'} ${c.start.replace(':', '.')}`).join(', ')}` : 'Tidak ada kuliah hari ini.',
    tasks.length ? `Tenggat dekat: ${tasks.slice(0, 3).map((t) => `${t.title} (${dayName(zonedParts(t.due_at!).date, today)} ${hm(t.due_at!)})`).join(', ')}` : '',
    bills.length ? `Tagihan: ${bills.map((b) => `${b.name} ${formatRp(b.amount)} ${dayName(b.next_due_date, today)}`).join(', ')}` : '',
    ...accounts.filter((a) => a.balance < 50_000).map((a) => `Saldo ${a.name} tinggal ${formatRp(a.balance)}.`),
    mealLine,
    word ? `Kata hari ini: ${word.term}${word.meaning_id ? ` (${word.meaning_id})` : ''}${vocab > 1 ? `, plus ${vocab - 1} kata lain siap diulang` : ''}.` : '',
  ].filter(Boolean);
  const n = await env.notify({ title: 'Briefing pagi', body: lines.join('\n'), url: '/', category: 'briefing', dedupe_key: `briefing:${today}` });
  return ok(lines.join(' | '), Number(n));
}

async function recap(env: TickEnv): Promise<RunOutput> {
  const { db, today } = env;
  const from = zonedToIso(today), to = zonedToIso(addDays(today, 1));
  const [spent, done, tomorrowTasks, tomorrowClasses] = await Promise.all([
    db.from('transactions').select('amount').eq('kind', 'expense').is('debt_id', null).gte('occurred_at', from).lt('occurred_at', to).then((r) => r.data ?? []),
    db.from('tasks').select('title').eq('status', 'done').gte('completed_at', from).lt('completed_at', to).then((r) => r.data ?? []),
    openTasks(env.db, zonedToIso(addDays(today, 1), '23:59')),
    classesOn(env, addDays(today, 1)),
  ]);
  const total = spent.reduce((n, t) => n + t.amount, 0);
  const lines = [
    `Pengeluaran hari ini ${formatRp(total)} (${spent.length} transaksi).`,
    done.length ? `Tugas selesai: ${done.map((t) => t.title).slice(0, 3).join(', ')}.` : 'Belum ada tugas yang selesai hari ini.',
    tomorrowClasses.length ? `Besok kuliah ${tomorrowClasses.map((c) => `${c.course ?? 'kelas'} ${c.start.replace(':', '.')}`).join(', ')}.` : '',
    tomorrowTasks.filter((t) => zonedParts(t.due_at!).date <= addDays(today, 1)).length ? `Siapkan: ${tomorrowTasks.filter((t) => zonedParts(t.due_at!).date <= addDays(today, 1)).map((t) => t.title).slice(0, 3).join(', ')}.` : '',
  ].filter(Boolean);
  const n = await env.notify({ title: 'Rekap malam', body: lines.join('\n'), url: '/', category: 'recap', dedupe_key: `recap:${today}` });
  return ok(lines.join(' | '), Number(n));
}

/** H-3, H-1, dan 3 jam sebelum tenggat (SPEC 8.5). Satu tahap dikirim sekali per tugas. */
export function deadlineStage(dueMs: number, nowMs: number): 'h3' | 'h1' | 'j3' | null {
  const left = dueMs - nowMs;
  if (left <= 0) return null;
  if (left <= 3 * 3600_000) return 'j3';
  if (left <= 24 * 3600_000) return 'h1';
  if (left <= 72 * 3600_000) return 'h3';
  return null;
}

async function deadlines(env: TickEnv): Promise<RunOutput> {
  const tasks = await openTasks(env.db, new Date(env.now.getTime() + 72 * 3600_000).toISOString());
  let n = 0;
  for (const t of tasks) {
    const due = new Date(t.due_at!);
    const stage = deadlineStage(due.getTime(), env.now.getTime());
    if (!stage) continue;
    const label = stage === 'j3' ? 'kurang dari 3 jam lagi' : stage === 'h1' ? `besok ${hm(t.due_at!)}` : `${dayName(zonedParts(t.due_at!).date, env.today)} ${hm(t.due_at!)}`;
    if (await env.notify({ title: `Tenggat ${label}`, body: t.title, url: '/kuliah', category: 'deadline', dedupe_key: `deadline:${t.id}:${stage}`, event_at: due })) n++;
  }
  return ok(`${tasks.length} tugas dicek, ${n} pengingat`, n);
}

async function overdue(env: TickEnv): Promise<RunOutput> {
  const { data } = await env.db.from('tasks').select('id,title').in('status', ['todo', 'in_progress']).lt('due_at', env.now.toISOString()).not('due_at', 'is', null);
  const list = data ?? [];
  if (!list.length) return ok('Tidak ada tugas lewat tenggat', 0);
  await env.db.from('tasks').update({ status: 'overdue' }).in('id', list.map((t) => t.id));
  let n = 0;
  for (const t of list) if (await env.notify({ title: 'Tugas lewat tenggat', body: t.title, url: '/kuliah', category: 'task', dedupe_key: `overdue:${t.id}` })) n++;
  return ok(`${list.length} tugas ditandai lewat tenggat`, n, { written: list.length });
}

async function workSlot(env: TickEnv, payload?: { id?: string }): Promise<RunOutput> {
  if (!payload?.id) return ok('Tanpa tugas', 0, { skipped: true });
  const { data: t } = await env.db.from('tasks').select('id,title,due_at,status,estimated_minutes').eq('id', payload.id).maybeSingle();
  if (!t?.due_at || t.status === 'done' || new Date(t.due_at).getTime() - env.now.getTime() < 24 * 3600_000) return ok('Tenggat terlalu dekat atau tanpa tenggat', 0, { skipped: true });
  const { count } = await env.db.from('task_work_slots').select('id', { count: 'exact', head: true }).eq('task_id', t.id);
  if (count) return ok('Sudah punya jadwal kerja', 0, { skipped: true });
  const minutes = Math.min(Math.max(t.estimated_minutes ?? 120, 60), 240);
  const last = zonedParts(new Date(new Date(t.due_at).getTime() - 3600_000)).date;
  const slots = await callTool(ctxOf(env), 'find_free_slots', { from: env.today, to: last < env.today ? env.today : last, min_minutes: minutes });
  const first = slots.kind === 'read' ? (slots.data as { date: string; start: string }[])[0] : undefined;
  if (!first) return ok('Tidak ada slot kosong sebelum tenggat', 0, { skipped: true });
  const end = new Date(new Date(zonedToIso(first.date, first.start)).getTime() + minutes * 60_000).toISOString();
  const p = await callTool(ctxOf(env), 'schedule_task_work', { task: t.id, start_at: `${first.date}T${first.start}`, end_at: end });
  if (p.kind !== 'proposal') return ok('Slot tidak bisa diusulkan', 0, { skipped: true });
  await proposeAction(env.db, null, p, { task: t.id, start_at: `${first.date}T${first.start}`, end_at: end });
  const n = await env.notify({ title: 'Saran waktu mengerjakan', body: `${t.title}: ${dayName(first.date, env.today)} ${first.start.replace(':', '.')}. Setujui di Beranda.`, url: '/', category: 'task', dedupe_key: `slot:${t.id}` });
  return ok(p.summary, Number(n), { proposed: 1 });
}

async function bills(env: TickEnv): Promise<RunOutput> {
  const { db, today } = env;
  const { data } = await db.from('bills').select('id,name,amount,next_due_date,default_account_id').eq('is_active', true).in('next_due_date', [addDays(today, 1), addDays(today, 3)]);
  let n = 0;
  for (const b of data ?? []) {
    const stage = b.next_due_date === addDays(today, 1) ? 'h1' : 'h3';
    let note = '';
    if (b.default_account_id) {
      const { data: acc } = await db.from('accounts').select('name,balance').eq('id', b.default_account_id).maybeSingle();
      if (acc && acc.balance < b.amount) note = ` Saldo ${acc.name} ${formatRp(acc.balance)}, kurang ${formatRp(b.amount - acc.balance)}.`;
    }
    if (await env.notify({ title: `Tagihan ${b.name} ${stage === 'h1' ? 'besok' : '3 hari lagi'}`, body: `${formatRp(b.amount)} jatuh tempo ${dayName(b.next_due_date, today)}.${note}`, url: '/keuangan?tab=rencana', category: 'bill', dedupe_key: `bill:${b.id}:${b.next_due_date}:${stage}` })) n++;
  }
  return ok(`${(data ?? []).length} tagihan dicek`, n);
}

async function expenseTx(env: TickEnv, id?: string) {
  if (!id) return null;
  const { data } = await env.db.from('transactions').select('id,kind,amount,account_id,category_id,occurred_at,created_at,merchant,note').eq('id', id).maybeSingle();
  // transaksi lama (impor, catat mundur lebih dari 2 hari) tidak memicu peringatan
  if (!data || data.kind !== 'expense' || !data.category_id || env.now.getTime() - new Date(data.occurred_at).getTime() > 2 * 86400_000) return null;
  return data;
}

async function budget(env: TickEnv, payload?: { id?: string }): Promise<RunOutput> {
  const tx = await expenseTx(env, payload?.id);
  if (!tx) return ok('Bukan pengeluaran baru berkategori', 0, { skipped: true });
  const { data: cat } = await env.db.from('categories').select('name,monthly_budget').eq('id', tx.category_id).maybeSingle();
  if (!cat?.monthly_budget) return ok('Kategori tanpa budget', 0, { skipped: true });
  const month = env.today.slice(0, 7);
  const { data: rows } = await env.db.from('transactions').select('amount').eq('kind', 'expense').is('debt_id', null).eq('category_id', tx.category_id).gte('occurred_at', zonedToIso(`${month}-01`));
  const spent = (rows ?? []).reduce((n, r) => n + r.amount, 0);
  const pct = Math.floor((spent / cat.monthly_budget) * 100);
  const level = pct >= 100 ? 100 : pct >= 80 ? 80 : 0;
  if (!level) return ok(`${cat.name} ${pct}% dari budget`, 0);
  const n = await env.notify({
    title: level === 100 ? `Budget ${cat.name} terlampaui` : `Budget ${cat.name} sudah ${pct}%`,
    body: `${formatRp(spent)} dari ${formatRp(cat.monthly_budget)} bulan ini.`, url: '/keuangan?tab=rencana', category: 'budget', dedupe_key: `budget:${tx.category_id}:${month}:${level}`,
  });
  return ok(`${cat.name} ${pct}%`, Number(n));
}

/** Nominal jauh di atas kebiasaan: minimal 3x median dan ≥ Rp50.000, dari minimal 5 transaksi pembanding. */
export function isUnusual(amount: number, history: number[]): boolean {
  if (history.length < 5 || amount < 50_000) return false;
  const s = [...history].sort((a, b) => a - b);
  const median = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return amount >= median * 3;
}

async function anomaly(env: TickEnv, payload?: { id?: string }): Promise<RunOutput> {
  const tx = await expenseTx(env, payload?.id);
  if (!tx) return ok('Bukan pengeluaran baru berkategori', 0, { skipped: true });
  const t = new Date(tx.occurred_at).getTime();
  const [{ data: hist }, { data: twins }] = await Promise.all([
    env.db.from('transactions').select('amount').eq('kind', 'expense').is('debt_id', null).eq('category_id', tx.category_id).neq('id', tx.id).gte('occurred_at', new Date(t - 90 * 86400_000).toISOString()),
    env.db.from('transactions').select('id').eq('kind', 'expense').eq('amount', tx.amount).eq('account_id', tx.account_id).neq('id', tx.id)
      .gte('occurred_at', new Date(t - 10 * 60_000).toISOString()).lte('occurred_at', new Date(t + 10 * 60_000).toISOString()),
  ]);
  const label = `${tx.merchant ?? tx.note ?? 'Transaksi'} ${formatRp(tx.amount)}`;
  if (twins?.length) {
    const n = await env.notify({ title: 'Mungkin tercatat dua kali', body: `${label} punya kembaran dengan nominal dan akun yang sama dalam 10 menit.`, url: `/keuangan/transaksi/${tx.id}`, category: 'anomaly', dedupe_key: `anomaly:${tx.id}` });
    return ok(`Kemungkinan dobel: ${label}`, Number(n));
  }
  if (isUnusual(tx.amount, (hist ?? []).map((h) => h.amount))) {
    const n = await env.notify({ title: 'Pengeluaran tidak biasa', body: `${label} jauh di atas kebiasaan kategori ini. Cek lagi kalau salah catat.`, url: `/keuangan/transaksi/${tx.id}`, category: 'anomaly', dedupe_key: `anomaly:${tx.id}` });
    return ok(`Tidak biasa: ${label}`, Number(n));
  }
  return ok('Wajar', 0);
}

async function research(env: TickEnv): Promise<RunOutput> {
  const cutoff = new Date(env.now.getTime() - 4 * 86400_000).toISOString();
  const { data } = await env.db.from('research_targets').select('title,last_touched_at,created_at,progress').lt('progress', 100);
  const stale = (data ?? []).filter((r) => (r.last_touched_at ?? r.created_at) < cutoff);
  if (!stale.length) return ok('Semua target riset tersentuh', 0);
  const n = await env.notify({ title: 'Target riset menunggu', body: `${stale.slice(0, 3).map((r) => `${r.title} (${r.progress}%)`).join(', ')} belum disentuh lebih dari 4 hari.`, url: '/riset', category: 'research', dedupe_key: `research:${env.today}` });
  return ok(`${stale.length} target lama tidak disentuh`, Number(n));
}

async function weekly(env: TickEnv): Promise<RunOutput> {
  const { db, today } = env;
  const from = zonedToIso(addDays(today, -6));
  const [tx, targets, reviews] = await Promise.all([
    db.from('transactions').select('kind,amount').is('debt_id', null).gte('occurred_at', from).then((r) => r.data ?? []),
    db.from('research_targets').select('title,progress').lt('progress', 100).order('due_date', { nullsFirst: false }).limit(3).then((r) => r.data ?? []),
    db.from('vocab_reviews').select('id', { count: 'exact', head: true }).gte('created_at', from).then((r) => r.count ?? 0),
  ]);
  const inc = tx.filter((t) => t.kind === 'income').reduce((n, t) => n + t.amount, 0);
  const exp = tx.filter((t) => t.kind === 'expense').reduce((n, t) => n + t.amount, 0);
  const lines = [
    `Seminggu: masuk ${formatRp(inc)}, keluar ${formatRp(exp)}, bersih ${formatRp(inc - exp, { sign: true })}.`,
    targets.length ? `Riset: ${targets.map((t) => `${t.title} ${t.progress}%`).join(', ')}.` : '',
    `Bahasa: ${reviews} review kosakata minggu ini.`,
  ].filter(Boolean);
  const n = await env.notify({ title: 'Rekap mingguan', body: lines.join('\n'), url: '/', category: 'recap', dedupe_key: `weekly:${today}` });
  return ok(lines.join(' | '), Number(n));
}

async function vocabReview(env: TickEnv): Promise<RunOutput> {
  const { count } = await env.db.from('vocab').select('id', { count: 'exact', head: true }).lte('due_at', env.now.toISOString());
  if (!count) return ok('Tidak ada kosakata jatuh tempo', 0);
  const n = await env.notify({ title: `${count} kosakata siap diulang`, body: 'Lima menit cukup untuk menjaga ingatan.', url: '/bahasa', category: 'english', dedupe_key: `vocab:${env.today}` });
  return ok(`${count} kata`, Number(n));
}

async function busyWeek(env: TickEnv): Promise<RunOutput> {
  const monday = addDays(env.today, 1 - isoWeekday(env.today));
  const tasks = await openTasks(env.db, zonedToIso(addDays(monday, 6), '23:59'));
  const week = tasks.filter((t) => zonedParts(t.due_at!).date >= monday);
  const exams = week.filter((t) => t.kind === 'exam').length;
  if (week.length < 4 && exams < 2) return ok(`${week.length} tenggat minggu ini, tidak padat`, 0);
  const n = await env.notify({
    title: 'Minggu ini padat',
    body: `${week.length} tenggat${exams ? `, ${exams} ujian` : ''}. Pertimbangkan menunda target riset dan menurunkan target latihan bahasa minggu ini.`,
    url: '/kuliah', category: 'task', dedupe_key: `busy:${monday}`,
  });
  return ok(`${week.length} tenggat, ${exams} ujian`, Number(n));
}

/** Cadangan otomatis (ROADMAP Fase 9): JSON ke bucket privat, simpan 8 terakhir. Notifikasi hanya bila gagal. */
async function backup(env: TickEnv): Promise<RunOutput> {
  const { data: auth } = await env.db.auth.getUser();
  if (!auth.user) return ok('Sesi pemilik tidak ditemukan, cadangan dilewati', 0, { skipped: true });
  try {
    const r = await writeBackup(env.db, auth.user.id, env.today, env.now);
    return ok(`Cadangan ${r.rows} baris tersimpan${r.pruned ? `, ${r.pruned} cadangan lama dihapus` : ''}`);
  } catch (e) {
    const n = await env.notify({ title: 'Cadangan otomatis gagal', body: `${(e as Error).message.slice(0, 160)}. Unduh cadangan manual di Pengaturan.`, url: '/pengaturan/impor', category: 'automation', dedupe_key: `backup:${env.today}` });
    void n;
    throw e;
  }
}

/**
 * Puasa terjadwal (modul Makan & Puasa, D-76): sesi dimulai otomatis saat jendela makan tutup, sesi yang terlupa
 * ditutup di jam buka jendela setelah targetnya tercapai, plus pengingat jendela buka dan satu jam sebelum tutup.
 */
async function fasting(env: TickEnv): Promise<RunOutput> {
  const { db, now, today } = env;
  const p = await getNutritionProfile(db);
  if (!p?.fasting_enabled) return ok('Puasa tidak aktif', 0, { skipped: true });
  let open = await getOpenFast(db);
  let written = 0, n = 0;
  const start = scheduledStartDue(p, now);
  if (open) {
    const end = staleSessionEnd(p, open, now, start ? 20 : 36);
    if (end) { await closeFast(db, open.id, end, 'schedule'); open = null; written++; }
  }
  if (start && !open) {
    const r = await insertFast(db, { started_at: start, target_hours: scheduledFastHours(p), started_by: 'schedule' });
    if (r.id) written++;
  }
  if (windowOpenDue(p, now)) {
    const elapsed = open ? Math.floor((now.getTime() - new Date(open.started_at).getTime()) / 60_000) : 0;
    if (await env.notify({
      title: 'Jendela makan dibuka',
      body: open ? `Puasa ${formatDuration(elapsed)} tercapai. Tekan Akhiri puasa saat mulai makan.` : `Jendela makan sampai ${clock(p.eat_end).replace(':', '.')}.`,
      url: '/makan', category: 'nutrition', dedupe_key: `fast-open:${today}`,
      actions: open ? [{ action: 'end_fast', title: 'Akhiri puasa' }] : undefined,
    })) n++;
  }
  if (windowCloseSoonDue(p, now)) {
    if (await env.notify({
      title: 'Jendela makan tutup 1 jam lagi',
      body: `Tutup ${clock(p.eat_end).replace(':', '.')}. Setelah itu puasa ${scheduledFastHours(p)} jam dimulai otomatis.`,
      url: '/makan', category: 'nutrition', dedupe_key: `fast-close:${today}`,
    })) n++;
  }
  return ok(open ? 'Puasa berjalan' : 'Jendela makan atau menunggu', n, { written });
}

/** Pengingat minum (D-76): tiap slot di rentang jam, dilewati saat jam tenang atau bila baru minum dalam 60 menit. */
async function water(env: TickEnv): Promise<RunOutput> {
  const { db, now, today } = env;
  const p = await getNutritionProfile(db);
  if (!p) return ok('Profil makan belum diisi', 0, { skipped: true });
  const slot = waterSlotDue(p, now);
  if (slot === null) return ok('Bukan jam pengingat minum', 0, { skipped: true });
  if (inQuiet(now, env.quiet)) return ok('Jam tenang, pengingat minum dilewati', 0, { skipped: true });
  const { total, logs } = await waterOn(db, today);
  if (logs.some((l) => now.getTime() - new Date(l.drank_at).getTime() < 60 * 60_000)) return ok('Baru minum, pengingat dilewati', 0, { skipped: true });
  const target = waterTarget(p, today);
  if (target && total >= target) return ok('Target air tercapai', 0, { skipped: true });
  const n = await env.notify({
    title: 'Waktunya minum',
    body: target ? `Baru ${total.toLocaleString('id-ID')} mL dari ${target.toLocaleString('id-ID')} mL hari ini.` : `Hari ini ${total.toLocaleString('id-ID')} mL.`,
    url: '/makan', category: 'nutrition', dedupe_key: `water:${today}:${slot}`,
    actions: [{ action: 'water_250', title: '+250 mL' }],
  });
  return ok(`Slot ${slot}, ${total} mL`, Number(n));
}

/**
 * Pengingat makan dari rencana (D-79): di jam tiap menu rencana yang dipakai, lalu 45 menit kemudian bila belum ada
 * catatan makan di sekitar jam itu. Isi dari rencana, tanpa Gemini. Dilewati saat jam tenang dan tidak dikirim menyusul.
 */
async function mealPlan(env: TickEnv): Promise<RunOutput> {
  const { db, now, today } = env;
  const p = await getNutritionProfile(db);
  if (!p?.remind_meals) return ok('Pengingat makan tidak aktif', 0, { skipped: true });
  const plan = await getPlan(db, today);
  if (!plan || plan.status !== 'accepted') return ok('Tidak ada rencana yang dipakai hari ini', 0, { skipped: true });
  const nowHm = zonedParts(now.toISOString()).time;
  const due = plan.items.map((i) => ({ i, kind: i.done_meal_log_id ? null : mealReminderDue(i.slot_time, nowHm) })).filter((x) => x.kind);
  if (!due.length) return ok('Bukan jam makan', 0, { skipped: true });
  if (inQuiet(now, env.quiet)) return ok('Jam tenang, pengingat makan dilewati', 0, { skipped: true });
  const meals = due.some((x) => x.kind === 'late') ? await mealsOn(db, today) : [];
  let n = 0;
  for (const { i, kind } of due) {
    const price = i.est_price != null ? ` · ±${formatRp(i.est_price)}` : '';
    if (kind === 'late') {
      const slotMs = new Date(zonedToIso(today, i.slot_time)).getTime();
      if (meals.some((m) => Math.abs(new Date(m.eaten_at).getTime() - slotMs) <= 90 * 60_000)) continue;
    }
    if (await env.notify({
      title: kind === 'time' ? `Waktunya makan: ${i.label}`.slice(0, 90) : 'Makan belum dicatat',
      body: kind === 'time' ? `${clock(i.slot_time).replace(':', '.')}${i.place ? ` · ${i.place}` : ''}${price} · ±${Math.round(i.energy_kcal)} kkal` : `Rencana ${clock(i.slot_time).replace(':', '.')}: ${i.label}. Tekan Sudah makan bila sesuai rencana.`,
      url: `/makan?item=${i.id}`, category: 'nutrition', dedupe_key: `meal-${kind}:${today}:${i.id}`,
      actions: [{ action: 'meal_done', title: 'Sudah makan' }],
    })) n++;
  }
  return ok(`${due.length} slot rencana`, n);
}

export const SYSTEM_AUTOMATIONS: SystemDef[] = [
  { key: 'briefing', name: 'Briefing pagi', mode: 'agent', description: 'Kuliah hari ini, tenggat terdekat, tagihan, saldo kritis, kosakata', trigger: (s) => ({ type: 'schedule', cron: dailyCron(s.briefing_time, '06:30') }), run: briefing },
  { key: 'recap', name: 'Rekap malam', mode: 'agent', description: 'Pengeluaran hari ini, tugas selesai, persiapan besok', trigger: (s) => ({ type: 'schedule', cron: dailyCron(s.recap_time, '21:00') }), run: recap },
  { key: 'deadlines', name: 'Pengingat tenggat bertingkat', mode: 'rule', description: 'H-3, H-1, dan 3 jam sebelum tenggat tugas', trigger: () => ({ type: 'schedule', cron: EVERY_TICK }), run: deadlines },
  { key: 'overdue', name: 'Tugas lewat tenggat', mode: 'rule', auto_write: true, description: 'Status jadi lewat tenggat + notifikasi', trigger: () => ({ type: 'schedule', cron: EVERY_TICK }), run: overdue },
  { key: 'work_slot', name: 'Saran slot pengerjaan', mode: 'agent', description: 'Cari waktu kosong untuk tugas baru, usulan dikonfirmasi di Beranda', trigger: () => ({ type: 'event', event: 'task.created' }), run: workSlot },
  { key: 'bills', name: 'Pengingat tagihan', mode: 'rule', description: 'H-3 dan H-1, cek saldo akun bawaan', trigger: () => ({ type: 'schedule', cron: '0 8 * * *' }), run: bills },
  { key: 'budget', name: 'Peringatan budget', mode: 'rule', description: 'Kategori melewati 80% dan 100% budget bulanan', trigger: () => ({ type: 'event', event: 'transaction.created' }), run: budget },
  { key: 'anomaly', name: 'Deteksi transaksi janggal', mode: 'agent', description: 'Nominal jauh di atas kebiasaan atau kemungkinan dobel', trigger: () => ({ type: 'event', event: 'transaction.created' }), run: anomaly },
  { key: 'research', name: 'Pengingat riset', mode: 'rule', description: 'Target aktif tidak disentuh lebih dari 4 hari', trigger: () => ({ type: 'schedule', cron: '0 9 * * *' }), run: research },
  { key: 'weekly', name: 'Rekap mingguan', mode: 'agent', description: 'Arus uang, progres riset, progres bahasa', trigger: () => ({ type: 'schedule', cron: '0 19 * * 0' }), run: weekly },
  { key: 'vocab', name: 'Review kosakata', mode: 'rule', description: 'Jumlah kata yang jatuh tempo', trigger: (s) => ({ type: 'schedule', cron: dailyCron(s.vocab_review_time, '19:30') }), run: vocabReview },
  { key: 'busy_week', name: 'Penyeimbang minggu padat', mode: 'agent', description: 'Minggu padat tugas atau ujian: saran mengurangi beban lain', trigger: () => ({ type: 'schedule', cron: '0 6 * * 1' }), run: busyWeek },
  { key: 'backup', name: 'Cadangan otomatis', mode: 'rule', auto_write: true, description: 'Tiap Minggu dini hari, simpan 8 cadangan terakhir di penyimpanan privat', trigger: () => ({ type: 'schedule', cron: '30 2 * * 0' }), run: backup },
  { key: 'fasting', name: 'Puasa terjadwal', mode: 'rule', auto_write: true, description: 'Mulai puasa saat jendela makan tutup, pengingat jendela buka dan satu jam sebelum tutup', trigger: () => ({ type: 'schedule', cron: EVERY_TICK }), run: fasting },
  { key: 'meal_plan', name: 'Pengingat makan', mode: 'rule', description: 'Di jam tiap menu rencana makan, dan 45 menit kemudian bila belum dicatat', trigger: () => ({ type: 'schedule', cron: EVERY_TICK }), run: mealPlan },
  { key: 'water', name: 'Pengingat minum', mode: 'rule', description: 'Tiap 1 sampai 3 jam sesuai profil makan, dilewati bila baru minum', trigger: () => ({ type: 'schedule', cron: EVERY_TICK }), run: water },
];
export const systemByKey = new Map(SYSTEM_AUTOMATIONS.map((d) => [d.key, d]));
