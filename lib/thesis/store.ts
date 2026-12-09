// Baca dan tulis data Ruang Skripsi (D-83). Dipakai halaman /riset/skripsi dan nanti tool Ra (Tahap D).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Chapter, Milestone, Section } from './board';
import type { WritingSession } from './writing';
import type { ActionItem } from './supervision';
import { ROMAN, SPIG_CHAPTERS, SPIG_EXTRAS, SPIG_MILESTONES } from './template';

export type Extra = { id: string; title: string; done_at: string | null; sort: number };
export type ThesisData = { chapters: Chapter[]; sections: Section[]; milestones: Milestone[]; extras: Extra[] };

const CH_COLS = 'id,number,title,status,word_target,word_count,last_touched_at';

export async function loadThesis(db: SupabaseClient, projectId: string): Promise<ThesisData> {
  const [ch, ms, ex] = await Promise.all([
    db.from('thesis_chapters').select(CH_COLS).eq('project_id', projectId).order('number'),
    db.from('thesis_milestones').select('id,kind,title,due_date,done_at,sort').eq('project_id', projectId).order('sort').order('due_date', { nullsFirst: false }),
    db.from('thesis_extras').select('id,title,done_at,sort').eq('project_id', projectId).order('sort'),
  ]);
  if (ch.error) throw new Error(`Gagal memuat bab: ${ch.error.message}`);
  const chapters = (ch.data ?? []) as Chapter[];
  const ids = chapters.map((c) => c.id);
  const { data: secs } = ids.length
    ? await db.from('thesis_sections').select('id,chapter_id,number,title,status,sort').in('chapter_id', ids).order('sort').order('created_at')
    : { data: [] };
  return { chapters, sections: (secs ?? []) as Section[], milestones: (ms.data ?? []) as Milestone[], extras: (ex.data ?? []) as Extra[] };
}

/**
 * Pasang templat TA SPIG ke satu proyek. Aman diulang: bab dengan nomor yang sudah ada dilewati,
 * milestone dan bagian pelengkap hanya diisi bila proyek belum punya sama sekali.
 */
export async function installTemplate(db: SupabaseClient, projectId: string): Promise<{ chapters: number; sections: number; milestones: number; extras: number }> {
  const cur = await loadThesis(db, projectId);
  const have = new Set(cur.chapters.map((c) => c.number));
  const todo = SPIG_CHAPTERS.filter((c) => !have.has(c.number));
  let sections = 0;
  if (todo.length) {
    const { data, error } = await db.from('thesis_chapters').insert(todo.map((c) => ({ project_id: projectId, number: c.number, title: c.title }))).select('id,number');
    if (error) throw new Error(`Gagal memasang bab: ${error.message}`);
    const byNum = new Map((data ?? []).map((r) => [r.number as number, r.id as string]));
    const rows = todo.flatMap((c) => c.sections.map((s, i) => ({ chapter_id: byNum.get(c.number), number: s.number, title: s.title, sort: i })));
    if (rows.length) {
      const r = await db.from('thesis_sections').insert(rows);
      if (r.error) throw new Error(`Gagal memasang subbab: ${r.error.message}`);
      sections = rows.length;
    }
  }
  let milestones = 0; let extras = 0;
  if (!cur.milestones.length) {
    const r = await db.from('thesis_milestones').insert(SPIG_MILESTONES.map((m, i) => ({ project_id: projectId, kind: m.kind, title: m.title, sort: i })));
    if (r.error) throw new Error(`Gagal memasang peta jalan: ${r.error.message}`);
    milestones = SPIG_MILESTONES.length;
  }
  if (!cur.extras.length) {
    const r = await db.from('thesis_extras').insert(SPIG_EXTRAS.map((title, i) => ({ project_id: projectId, title, sort: i })));
    if (r.error) throw new Error(`Gagal memasang bagian pelengkap: ${r.error.message}`);
    extras = SPIG_EXTRAS.length;
  }
  return { chapters: todo.length, sections, milestones, extras };
}

export type RunningSession = WritingSession & { project_id: string | null; note: string | null };

/** Sesi berjalan (bila ada) dan sesi 120 hari terakhir untuk statistik dan streak (D-84). */
export async function loadWriting(db: SupabaseClient, now: Date): Promise<{ running: RunningSession | null; sessions: WritingSession[] }> {
  const since = new Date(now.getTime() - 120 * 86400_000).toISOString();
  const { data, error } = await db.from('writing_sessions').select('id,project_id,chapter_id,started_at,ended_at,planned_minutes,words_added,note')
    .gte('started_at', since).order('started_at', { ascending: false }).limit(1000);
  if (error) throw new Error(`Gagal memuat sesi menulis: ${error.message}`);
  const rows = (data ?? []) as RunningSession[];
  return { running: rows.find((r) => !r.ended_at) ?? null, sessions: rows };
}

export type SupervisionItemView = ActionItem & { done: boolean; task_title: string | null; chapter_label: string | null };

/**
 * Butir revisi per bimbingan dengan status tugasnya (D-85). Gagal baca (mis. migrasi 0032 belum jalan)
 * menghasilkan peta kosong supaya halaman tetap terbuka.
 */
export async function supervisionItems(db: SupabaseClient, ids?: string[]): Promise<Map<string, SupervisionItemView[]>> {
  let q = db.from('supervisions').select('id,action_items');
  if (ids) q = q.in('id', ids);
  const { data, error } = await q;
  const out = new Map<string, SupervisionItemView[]>();
  if (error || !data) return out;
  const all = data.flatMap((s) => (Array.isArray(s.action_items) ? (s.action_items as ActionItem[]) : []));
  const taskIds = [...new Set(all.map((x) => x.task_id).filter((x): x is string => !!x))];
  const chIds = [...new Set(all.map((x) => x.chapter_id).filter((x): x is string => !!x))];
  const [{ data: tasks }, { data: chs }] = await Promise.all([
    taskIds.length ? db.from('tasks').select('id,title,status').in('id', taskIds) : Promise.resolve({ data: [] as { id: string; title: string; status: string }[] }),
    chIds.length ? db.from('thesis_chapters').select('id,number,title').in('id', chIds) : Promise.resolve({ data: [] as { id: string; number: number; title: string }[] }),
  ]);
  const tm = new Map((tasks ?? []).map((t) => [t.id, t]));
  const cm = new Map((chs ?? []).map((c) => [c.id, `Bab ${ROMAN[c.number] ?? c.number}`]));
  for (const s of data) {
    const items = (Array.isArray(s.action_items) ? (s.action_items as ActionItem[]) : []).map((x) => {
      const t = x.task_id ? tm.get(x.task_id) : undefined;
      // tugas yang sudah dihapus dianggap selesai ditangani
      return { ...x, done: x.task_id ? !t || t.status === 'done' : false, task_title: t?.title ?? null, chapter_label: x.chapter_id ? cm.get(x.chapter_id) ?? null : null };
    });
    if (items.length) out.set(s.id as string, items);
  }
  return out;
}

/** Jumlah literatur per bab (D-85). Gagal baca menghasilkan peta kosong. */
export async function readingsPerChapter(db: SupabaseClient): Promise<Map<string, number>> {
  const { data, error } = await db.from('readings').select('linked_chapter_ids');
  const out = new Map<string, number>();
  if (error || !data) return out;
  for (const r of data) for (const id of (r.linked_chapter_ids as string[] | null) ?? []) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}
