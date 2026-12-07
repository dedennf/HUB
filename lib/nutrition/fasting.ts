// Logika puasa dan pengingat air (Tahap A modul Makan & Puasa, D-76). Murni, tanpa database, supaya bisa diuji.
// Semua jam di zona aplikasi (Asia/Jakarta).
import { addDays, zonedParts, zonedToIso } from '../time';

export type FastingProtocol = '16_8' | '14_10' | '18_6' | 'custom';
export const PROTOCOLS: Record<Exclude<FastingProtocol, 'custom'>, { label: string; fastHours: number }> = {
  '16_8': { label: '16:8', fastHours: 16 },
  '14_10': { label: '14:10', fastHours: 14 },
  '18_6': { label: '18:6', fastHours: 18 },
};

export type FastingProfile = {
  fasting_enabled: boolean;
  fasting_protocol: FastingProtocol;
  /** "HH:MM" atau "HH:MM:SS" (kolom time Postgres). */
  eat_start: string;
  eat_end: string;
  remind_window_open: boolean;
  remind_window_close: boolean;
  remind_water: boolean;
  water_interval_min: number;
  water_start: string;
  water_end: string;
};

export type OpenSession = { id: string; started_at: string; target_hours: number };

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return (h % 24) * 60 + (m % 60); };
export const hhmm = (t: string) => t.slice(0, 5);
const minutesOf = (now: Date) => toMin(zonedParts(now).time);
const diffMin = (a: number, b: number) => (a - b + 1440) % 1440;

/** Jam selesai jendela makan untuk protokol baku: mulai + (24 - jam puasa). */
export function eatEndFor(protocol: Exclude<FastingProtocol, 'custom'>, eatStart: string): string {
  const m = (toMin(eatStart) + (24 - PROTOCOLS[protocol].fastHours) * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Lama puasa menurut jadwal (jam), dari tutup jendela sampai buka lagi. */
export function scheduledFastHours(p: Pick<FastingProfile, 'eat_start' | 'eat_end'>): number {
  return diffMin(toMin(p.eat_start), toMin(p.eat_end)) / 60;
}

export function inEatingWindow(p: Pick<FastingProfile, 'eat_start' | 'eat_end'>, now: Date): boolean {
  const m = minutesOf(now), s = toMin(p.eat_start), e = toMin(p.eat_end);
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** Kemunculan berikutnya jam `t` (HH:MM) setelah `now`, sebagai ISO. */
export function nextAt(t: string, now: Date): string {
  const today = zonedParts(now).date;
  const iso = zonedToIso(today, hhmm(t));
  return new Date(iso).getTime() > now.getTime() ? iso : zonedToIso(addDays(today, 1), hhmm(t));
}

/** Kemunculan terakhir jam `t` pada atau sebelum `now`. */
export function lastAt(t: string, now: Date): string {
  const today = zonedParts(now).date;
  const iso = zonedToIso(today, hhmm(t));
  return new Date(iso).getTime() <= now.getTime() ? iso : zonedToIso(addDays(today, -1), hhmm(t));
}

export type FastingView =
  | { mode: 'off' }
  | { mode: 'fasting'; sinceIso: string; elapsedMin: number; targetMin: number; progress: number; opensAt: string }
  | { mode: 'eating'; closesAt: string; remainingMin: number; progress: number }
  | { mode: 'waiting'; opensAt: string };

/**
 * Keadaan untuk kartu puasa. Sesi terbuka selalu menang (puasa yang benar-benar berjalan). Tanpa sesi:
 * di jendela makan tampil hitung mundur tutup, di luar jendela tampil "menunggu" sampai sesi dimulai.
 */
export function fastingView(p: FastingProfile | null, open: OpenSession | null, now: Date): FastingView {
  if (!p?.fasting_enabled) return { mode: 'off' };
  if (open) {
    const elapsedMin = Math.max(0, Math.floor((now.getTime() - new Date(open.started_at).getTime()) / 60_000));
    const targetMin = Math.round(Number(open.target_hours) * 60);
    return { mode: 'fasting', sinceIso: open.started_at, elapsedMin, targetMin, progress: Math.min(1, elapsedMin / targetMin), opensAt: nextAt(p.eat_start, now) };
  }
  if (inEatingWindow(p, now)) {
    const len = diffMin(toMin(p.eat_end), toMin(p.eat_start)) || 1440;
    const remainingMin = diffMin(toMin(p.eat_end), minutesOf(now));
    return { mode: 'eating', closesAt: nextAt(p.eat_end, now), remainingMin, progress: Math.min(1, (len - remainingMin) / len) };
  }
  return { mode: 'waiting', opensAt: nextAt(p.eat_start, now) };
}

/** "4 j 50 m", "35 m". */
export function formatDuration(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} j${r ? ` ${r} m` : ''}` : `${r} m`;
}

/* ---------- keputusan otomasi (dipanggil tiap tick 5 menit) ---------- */

/** Toleransi keterlambatan tick: peristiwa yang lewat lebih dari ini tidak dikirim lagi. */
export const GRACE_MIN = 30;

/** Menit sejak kemunculan terakhir jam `t`, atau null bila di luar toleransi. */
function within(t: string, now: Date, grace = GRACE_MIN): number | null {
  const d = diffMin(minutesOf(now), toMin(t));
  return d < grace ? d : null;
}

/** Jendela makan baru saja tutup: saatnya sesi puasa terjadwal dimulai. */
export function scheduledStartDue(p: FastingProfile, now: Date): string | null {
  return p.fasting_enabled && within(p.eat_end, now) !== null ? lastAt(p.eat_end, now) : null;
}

/** Notifikasi "jendela makan dibuka" jatuh tempo. Kunci = tanggal hari ini. */
export function windowOpenDue(p: FastingProfile, now: Date): boolean {
  return p.fasting_enabled && p.remind_window_open && within(p.eat_start, now) !== null;
}

/** Notifikasi 1 jam sebelum jendela tutup. */
export function windowCloseSoonDue(p: FastingProfile, now: Date): boolean {
  if (!p.fasting_enabled || !p.remind_window_close) return false;
  const oneHourBefore = (toMin(p.eat_end) - 60 + 1440) % 1440;
  const t = `${String(Math.floor(oneHourBefore / 60)).padStart(2, '0')}:${String(oneHourBefore % 60).padStart(2, '0')}`;
  return within(t, now) !== null && inEatingWindow(p, now);
}

/**
 * Sesi terbuka yang terlupa (lebih dari `minHours` jam): ditutup otomatis di jam buka jendela setelah targetnya
 * tercapai. 36 jam untuk pemeriksaan biasa, 20 jam saat sesi terjadwal berikutnya akan dimulai.
 */
export function staleSessionEnd(p: FastingProfile, open: OpenSession, now: Date, minHours = 36): string | null {
  const start = new Date(open.started_at).getTime();
  if (now.getTime() - start < minHours * 3600_000) return null;
  const reached = new Date(start + Number(open.target_hours) * 3600_000);
  return nextAt(p.eat_start, new Date(reached.getTime() - 60_000));
}

/** Slot pengingat minum yang jatuh tempo (indeks slot hari ini), atau null. Jam di luar rentang tidak dihitung. */
export function waterSlotDue(p: FastingProfile, now: Date): number | null {
  if (!p.remind_water) return null;
  const m = minutesOf(now), s = toMin(p.water_start), e = toMin(p.water_end);
  if (m < s || m > e) return null;
  const idx = Math.floor((m - s) / p.water_interval_min);
  const slot = s + idx * p.water_interval_min;
  return slot <= e && m - slot < GRACE_MIN ? idx : null;
}
