// Ringkasan papan skripsi (D-83). Fungsi murni supaya mudah diuji.
import { zonedParts } from '../time';

export type ThesisStatus = 'not_started' | 'drafting' | 'review' | 'revising' | 'approved';
export const STATUS_LABEL: Record<ThesisStatus, string> = {
  not_started: 'Belum mulai', drafting: 'Menulis', review: 'Diperiksa dosen', revising: 'Revisi', approved: 'Disetujui',
};
export const STATUS_TONE: Record<ThesisStatus, 'neutral' | 'info' | 'warn' | 'ok'> = {
  not_started: 'neutral', drafting: 'info', review: 'info', revising: 'warn', approved: 'ok',
};
// bobot kemajuan per status, untuk persen keseluruhan
const WEIGHT: Record<ThesisStatus, number> = { not_started: 0, drafting: 0.4, review: 0.7, revising: 0.8, approved: 1 };

export type Section = { id: string; chapter_id: string; number: string | null; title: string; status: ThesisStatus; sort: number };
export type Chapter = { id: string; number: number; title: string; status: ThesisStatus; word_target: number | null; word_count: number; last_touched_at: string | null };
export type Milestone = { id: string; kind: string; title: string; due_date: string | null; done_at: string | null; sort: number };

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400_000);

/** Kemajuan satu bab: rata-rata bobot subbab, atau bobot status bab bila belum punya subbab. Bab disetujui selalu 100. */
export function chapterProgress(ch: Chapter, sections: Section[]): number {
  if (ch.status === 'approved') return 100;
  const own = sections.filter((s) => s.chapter_id === ch.id);
  if (!own.length) return Math.round(WEIGHT[ch.status] * 100);
  return Math.round((own.reduce((n, s) => n + WEIGHT[s.status], 0) / own.length) * 100);
}

/** Persen keseluruhan = rata-rata kemajuan bab. */
export function thesisProgress(chapters: Chapter[], sections: Section[]): number {
  if (!chapters.length) return 0;
  return Math.round(chapters.reduce((n, c) => n + chapterProgress(c, sections), 0) / chapters.length);
}

/** Hari sejak bab disentuh. null bila belum pernah. */
export function daysSinceTouched(ch: Chapter, today: string): number | null {
  return ch.last_touched_at ? Math.max(0, days(zonedParts(ch.last_touched_at).date, today)) : null;
}

/** Bab belum disetujui yang paling lama tidak disentuh (bab yang belum pernah disentuh tidak dihitung, karena memang belum mulai). */
export function stalestChapter(chapters: Chapter[], today: string): { chapter: Chapter; days: number } | null {
  let best: { chapter: Chapter; days: number } | null = null;
  for (const c of chapters) {
    if (c.status === 'approved') continue;
    const d = daysSinceTouched(c, today);
    if (d != null && (!best || d > best.days)) best = { chapter: c, days: d };
  }
  return best;
}

export type NextMilestone = { milestone: Milestone; daysLeft: number } | null;

/** Milestone terdekat yang belum selesai dan sudah bertanggal. daysLeft negatif berarti terlewat. */
export function nextMilestone(ms: Milestone[], today: string): NextMilestone {
  const open = ms.filter((m) => !m.done_at && m.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!) || a.sort - b.sort);
  if (!open.length) return null;
  return { milestone: open[0], daysLeft: days(today, open[0].due_date!) };
}

/** Teks hitung mundur: "hari ini", "H-12", atau "terlewat 3 hari". */
export function countdownLabel(daysLeft: number): string {
  if (daysLeft === 0) return 'hari ini';
  return daysLeft > 0 ? `H-${daysLeft}` : `terlewat ${-daysLeft} hari`;
}
