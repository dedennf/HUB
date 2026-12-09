// Statistik sesi menulis (D-84). Fungsi murni.
import { addDays, isoWeekday, zonedParts } from '../time';

export type WritingSession = { id: string; chapter_id: string | null; started_at: string; ended_at: string | null; planned_minutes: number | null; words_added: number | null };

/** Durasi satu sesi berakhir dihitung maksimal 4 jam, supaya sesi yang lupa diakhiri tidak menggelembungkan statistik. */
export const MAX_MINUTES = 240;

export function sessionMinutes(s: WritingSession): number {
  if (!s.ended_at) return 0;
  return Math.min(MAX_MINUTES, Math.max(0, Math.round((Date.parse(s.ended_at) - Date.parse(s.started_at)) / 60_000)));
}

export type WritingStats = {
  weekMinutes: number;
  weekWords: number;
  weekSessions: number;
  streakDays: number;     // hari berturut-turut yang punya sesi selesai, sampai hari ini (atau kemarin bila hari ini belum menulis)
  wroteToday: boolean;
  days: { date: string; minutes: number }[]; // Senin sampai Minggu pekan ini
};

/** Pekan dihitung Senin sampai Minggu (WIB). Sesi masuk ke tanggal mulainya. */
export function writingStats(sessions: WritingSession[], today: string): WritingStats {
  const done = sessions.filter((s) => s.ended_at);
  const byDay = new Map<string, number>();
  for (const s of done) {
    const d = zonedParts(s.started_at).date;
    byDay.set(d, (byDay.get(d) ?? 0) + sessionMinutes(s));
  }
  const monday = addDays(today, 1 - isoWeekday(today));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => ({ date, minutes: byDay.get(date) ?? 0 }));
  const inWeek = done.filter((s) => { const d = zonedParts(s.started_at).date; return d >= monday && d <= today; });
  const wroteToday = byDay.has(today);
  let streak = 0;
  for (let d = wroteToday ? today : addDays(today, -1); byDay.has(d); d = addDays(d, -1)) streak += 1;
  return {
    weekMinutes: inWeek.reduce((n, s) => n + sessionMinutes(s), 0),
    weekWords: inWeek.reduce((n, s) => n + (s.words_added ?? 0), 0),
    weekSessions: inWeek.length,
    streakDays: streak,
    wroteToday,
    days,
  };
}

/** "1 j 25 m", "40 m", atau "0 m". */
export function formatMinutes(m: number): string {
  const h = Math.floor(m / 60); const r = m % 60;
  return h ? `${h} j${r ? ` ${r} m` : ''}` : `${r} m`;
}
