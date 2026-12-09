// Bimbingan jadi tugas (D-85). Fungsi murni: memecah poin bimbingan, menebak bab, dan menentukan tenggat.
import { addDays } from '../time';
import { ROMAN } from './template';

export type ActionItem = { text: string; task_id: string | null; chapter_id: string | null };

const BULLET = /^\s*(?:[-*•·–]|\d{1,2}[.)]|[a-z][.)])\s+/i;

/**
 * Pecah teks poin bimbingan menjadi butir. Pemisahnya baris baru, butir bernomor atau berpoin,
 * dan titik koma. Butir sangat pendek (kurang dari 3 huruf) dibuang, duplikat digabung.
 */
export function splitPoints(text: string | null | undefined): string[] {
  if (!text) return [];
  const parts = text
    .replace(/\r/g, '')
    .split(/\n+|;|(?=\s\d{1,2}[.)]\s)/)
    .map((s) => s.replace(BULLET, '').replace(/\s+/g, ' ').trim().replace(/[.,]$/, ''))
    .filter((s) => s.length >= 3);
  const seen = new Set<string>();
  return parts.filter((p) => { const k = p.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 15);
}

const ROMAN_NUM = new Map<string, number>(ROMAN.map((r, i): [string, number] => [r.toLowerCase(), i]).filter(([r]) => r));

/**
 * Tebak bab dari teks: "bab 2", "Bab II", "BAB III", atau nomor subbab "2.1", lalu judul subbab atau bab yang disebut.
 * null bila tidak yakin.
 */
export function detectChapter(text: string, chapters: { id: string; number: number; title: string }[], sections: { chapter_id: string; number: string | null; title: string }[]): string | null {
  const t = text.toLowerCase();
  const byNum = (n: number) => chapters.find((c) => c.number === n)?.id ?? null;
  const m = t.match(/\bbab\s+(\d{1,2}|[ivx]{1,4})\b/);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : ROMAN_NUM.get(m[1]) ?? 0;
    const id = byNum(n);
    if (id) return id;
  }
  const sub = t.match(/\b(\d{1,2})\.\d{1,2}\b/);
  if (sub) { const id = byNum(Number(sub[1])); if (id) return id; }
  const sec = [...sections].sort((a, b) => b.title.length - a.title.length).find((s) => s.title.length >= 6 && t.includes(s.title.toLowerCase()));
  if (sec) return sec.chapter_id;
  const ch = [...chapters].sort((a, b) => b.title.length - a.title.length).find((c) => c.title.length >= 6 && t.includes(c.title.toLowerCase()));
  return ch?.id ?? null;
}

/**
 * Tenggat tugas revisi: sehari sebelum bimbingan berikutnya, atau seminggu setelah bimbingan bila belum dijadwalkan.
 * Tidak pernah lebih awal dari besok.
 */
export function revisionDue(metOn: string | null, nextOn: string | null, today: string): string {
  const d = nextOn ? addDays(nextOn, -1) : addDays(metOn && metOn > today ? metOn : today, 7);
  return d > today ? d : addDays(today, 1);
}

/** Judul tugas dari butir poin: diawali "Revisi:" dan dipotong 160 huruf. */
export function revisionTitle(text: string): string {
  const t = `Revisi: ${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  return t.length > 160 ? `${t.slice(0, 157)}...` : t;
}

/** Butir yang belum pernah dijadikan tugas (dibandingkan tanpa beda huruf besar kecil). */
export function newItems(points: string[], existing: ActionItem[]): string[] {
  const have = new Set(existing.filter((x) => x.task_id).map((x) => x.text.toLowerCase()));
  return points.filter((p) => !have.has(p.toLowerCase()));
}

/**
 * Perkiraan poin yang belum jadi tugas. Ra boleh merapikan kalimat poin, jadi teks butir tidak selalu sama
 * dengan teks catatan: dihitung dari selisih jumlah poin di catatan dan butir yang sudah punya tugas.
 */
export function pendingPoints(points: string | null | undefined, items: ActionItem[]): number {
  return Math.max(0, splitPoints(points).length - items.filter((x) => x.task_id).length);
}
