// Statistik belajar di halaman Kuliah (D-81, AUDIT 7 no. 13): tugas selesai, persen tepat waktu,
// streak hari tanpa terlambat, dan beban tugas terbuka per mata kuliah. Hanya tugas utama, subtugas tidak dihitung.
import { zonedParts } from './time';
import type { Task } from './types';

export type TaskStats = {
  done: number;
  onTimePct: number | null;   // null bila belum ada tugas selesai yang punya tenggat dan waktu selesai
  measured: number;           // jumlah tugas yang dihitung untuk persen tepat waktu
  streakDays: number | null;  // null bila belum ada tugas bertenggat
  lateCount: number;
  load: { course_id: string | null; open: number }[];
};

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);

/**
 * `since` membatasi ke tugas bertenggat mulai tanggal itu (awal semester aktif), tugas tanpa tenggat tetap ikut hitungan selesai dan beban.
 * Terlambat = selesai setelah tenggat, atau belum selesai padahal tenggat sudah lewat.
 * Streak = jumlah hari sejak tenggat terakhir yang terlambat (0 selama masih ada tugas terbuka yang lewat tenggat). Bila tidak pernah terlambat, dihitung sejak tenggat pertama.
 */
export function taskStats(tasks: Task[], now: Date, since?: string | null): TaskStats {
  const today = zonedParts(now).date;
  const roots = tasks.filter((t) => !t.parent_id && (!since || !t.due_at || zonedParts(t.due_at).date >= since));
  const done = roots.filter((t) => t.status === 'done');
  const measured = done.filter((t) => t.due_at && t.completed_at);
  const onTime = measured.filter((t) => Date.parse(t.completed_at!) <= Date.parse(t.due_at!)).length;
  const nowMs = now.getTime();
  const isLate = (t: Task) => !!t.due_at && (t.status === 'done'
    ? !!t.completed_at && Date.parse(t.completed_at) > Date.parse(t.due_at)
    : Date.parse(t.due_at) < nowMs);
  const dueDates = roots.filter((t) => t.due_at && Date.parse(t.due_at) <= nowMs).map((t) => zonedParts(t.due_at!).date).sort();
  // tugas terbuka yang lewat tenggat masih terlambat sampai hari ini, jadi streak-nya 0
  const lateDates = roots.filter(isLate).map((t) => (t.status === 'done' ? zonedParts(t.due_at!).date : today)).sort();
  const streakDays = lateDates.length ? Math.max(0, dayDiff(lateDates[lateDates.length - 1], today))
    : dueDates.length ? Math.max(0, dayDiff(dueDates[0], today)) : null;
  const load = new Map<string | null, number>();
  for (const t of roots) if (t.status !== 'done') load.set(t.course_id, (load.get(t.course_id) ?? 0) + 1);
  return {
    done: done.length,
    onTimePct: measured.length ? Math.round((onTime / measured.length) * 100) : null,
    measured: measured.length,
    streakDays,
    lateCount: lateDates.length,
    load: [...load].map(([course_id, open]) => ({ course_id, open })).sort((a, b) => b.open - a.open),
  };
}
