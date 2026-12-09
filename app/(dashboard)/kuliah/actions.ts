'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

const input = z.object({ id: z.uuid(), done: z.boolean() });

/** Centang tugas dari TaskRow. Ditulis oleh pengguna sendiri, jadi tidak perlu kartu konfirmasi Ra. */
export async function setTaskDone(id: string, done: boolean): Promise<{ ok: boolean }> {
  await requireUser();
  const v = input.safeParse({ id, done });
  if (!v.success) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.from('tasks')
    .update({ status: done ? 'done' : 'todo', completed_at: done ? new Date().toISOString() : null })
    .eq('id', v.data.id);
  if (error) return { ok: false };
  revalidatePath('/', 'layout');
  return { ok: true };
}

const subInput = z.object({ parent_id: z.uuid(), title: z.string().trim().min(1, 'Judul subtugas wajib diisi.').max(160) });

/** Tambah subtugas dari halaman ubah tugas (D-81). Satu tingkat saja: induknya harus tugas utama. */
export async function addSubtask(formData: FormData): Promise<void> {
  await requireUser();
  const v = subInput.safeParse({ parent_id: formData.get('parent_id'), title: formData.get('title') });
  if (!v.success) return;
  const supabase = await createClient();
  const { data: parent } = await supabase.from('tasks').select('id,course_id,kind,parent_id').eq('id', v.data.parent_id).maybeSingle();
  if (!parent || parent.parent_id) return;
  await supabase.from('tasks').insert({ parent_id: parent.id, title: v.data.title, course_id: parent.course_id, kind: parent.kind, priority: 'medium', status: 'todo' });
  revalidatePath('/', 'layout');
}
