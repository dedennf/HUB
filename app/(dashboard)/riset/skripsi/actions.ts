'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { installTemplate } from '@/lib/thesis/store';

// Aksi Ruang Skripsi (D-83). Ditulis pengguna sendiri dari halaman, jadi tidak lewat kartu konfirmasi Ra.
const STATUS = z.enum(['not_started', 'drafting', 'review', 'revising', 'approved']);
const done = () => revalidatePath('/riset', 'layout');

export async function installTemplateAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('project_id'));
  if (!id.success) return;
  await installTemplate(await createClient(), id.data);
  done();
}

export async function setThesisStatus(kind: 'chapter' | 'section', id: string, status: string): Promise<{ ok: boolean }> {
  await requireUser();
  const v = z.object({ id: z.uuid(), status: STATUS }).safeParse({ id, status });
  if (!v.success) return { ok: false };
  const { error } = await (await createClient()).from(kind === 'chapter' ? 'thesis_chapters' : 'thesis_sections').update({ status: v.data.status }).eq('id', v.data.id);
  done();
  return { ok: !error };
}

export async function toggleThesisItem(kind: 'milestone' | 'extra', id: string, isDone: boolean): Promise<{ ok: boolean }> {
  await requireUser();
  if (!z.uuid().safeParse(id).success) return { ok: false };
  const { error } = await (await createClient()).from(kind === 'milestone' ? 'thesis_milestones' : 'thesis_extras')
    .update({ done_at: isDone ? new Date().toISOString() : null }).eq('id', id);
  done();
  return { ok: !error };
}

const addSec = z.object({ chapter_id: z.uuid(), title: z.string().trim().min(1).max(200) });
export async function addSectionAction(formData: FormData): Promise<void> {
  await requireUser();
  const v = addSec.safeParse({ chapter_id: formData.get('chapter_id'), title: formData.get('title') });
  if (!v.success) return;
  const db = await createClient();
  const { data: last } = await db.from('thesis_sections').select('sort').eq('chapter_id', v.data.chapter_id).order('sort', { ascending: false }).limit(1).maybeSingle();
  await db.from('thesis_sections').insert({ chapter_id: v.data.chapter_id, title: v.data.title, sort: (last?.sort ?? -1) + 1 });
  done();
}

// Sesi menulis (D-84)
const startIn = z.object({ project_id: z.uuid(), chapter_id: z.uuid().nullable(), planned_minutes: z.coerce.number().int().min(5).max(240) });
export async function startWritingAction(formData: FormData): Promise<void> {
  await requireUser();
  const v = startIn.safeParse({ project_id: formData.get('project_id'), chapter_id: formData.get('chapter_id') || null, planned_minutes: formData.get('planned_minutes') });
  if (!v.success) return;
  // indeks unik menolak sesi kedua saat masih ada yang berjalan
  await (await createClient()).from('writing_sessions').insert(v.data);
  done();
}

const endIn = z.object({
  id: z.uuid(),
  words_added: z.preprocess((x) => (x === '' || x == null ? null : String(x).replace(/\D/g, '')), z.coerce.number().int().min(0).max(20000).nullable()),
  note: z.preprocess((x) => (typeof x === 'string' && x.trim() ? x.trim() : null), z.string().max(1000).nullable()),
});
export async function endWritingAction(formData: FormData): Promise<void> {
  await requireUser();
  const v = endIn.safeParse({ id: formData.get('id'), words_added: formData.get('words_added'), note: formData.get('note') });
  if (!v.success) return;
  await (await createClient()).from('writing_sessions')
    .update({ ended_at: new Date().toISOString(), words_added: v.data.words_added, note: v.data.note })
    .eq('id', v.data.id).is('ended_at', null);
  done();
}

/** Batalkan sesi yang tidak jadi (salah mulai). Sesi yang sudah selesai tidak bisa dibatalkan dari sini. */
export async function cancelWritingAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = z.uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  await (await createClient()).from('writing_sessions').delete().eq('id', id.data).is('ended_at', null);
  done();
}
