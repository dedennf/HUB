'use server';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { readHiddenGroups } from '@/lib/calendar';
import { createClient } from '@/lib/supabase/server';

/** D-75: simpan kelompok yang disembunyikan di Agenda. Tersimpan di akun, jadi sama di semua perangkat. */
export async function setCalendarHidden(groups: string[]): Promise<{ ok: boolean }> {
  await requireUser();
  const value = readHiddenGroups(groups);
  const { error } = await (await createClient()).from('settings').upsert({ key: 'calendar_hidden', value }, { onConflict: 'user_id,key' });
  revalidatePath('/kalender');
  return { ok: !error };
}
