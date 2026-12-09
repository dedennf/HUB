import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { cardFor } from '../cards';
import { splitSupervisionToTasks } from './research';
import type { ToolCtx } from './types';

function fakeDb(tables: Record<string, Record<string, unknown>[]>): SupabaseClient {
  const q = (rows: Record<string, unknown>[]) => {
    let out = rows;
    const chain: Record<string, unknown> = {
      select: () => chain, is: () => chain, order: () => chain, limit: () => chain, neq: () => chain, in: () => chain,
      eq: (col: string, v: unknown) => { out = out.filter((r) => r[col] === v); return chain; },
      maybeSingle: async () => ({ data: out[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: out, error: null }).then(ok),
    };
    return chain;
  };
  return { from: (t: string) => q(tables[t] ?? []) } as unknown as SupabaseClient;
}
const ctx = (tables: Record<string, Record<string, unknown>[]>): ToolCtx => ({ db: fakeDb(tables), today: '2026-12-09', now: new Date('2026-12-09T05:00:00Z') });
const base = {
  research_projects: [{ id: 'p1', title: 'Skripsi', status: 'active' }],
  thesis_chapters: [{ id: 'c1', project_id: 'p1', number: 1, title: 'Pendahuluan' }, { id: 'c2', project_id: 'p1', number: 2, title: 'Kajian Pustaka' }],
  thesis_sections: [{ chapter_id: 'c1', number: '1.4', title: 'Rumusan Masalah' }],
};

describe('split_supervision_to_tasks (D-85)', () => {
  it('memecah poin bimbingan terakhir, menebak bab, tenggat sehari sebelum bimbingan berikutnya', async () => {
    const r = await splitSupervisionToTasks.prepare(ctx({ ...base, supervisions: [{ id: 's1', met_on: '2026-12-05', next_on: '2026-12-19', supervisor: 'Bu Rina', points: '1. Perjelas rumusan masalah\n2. Tambah jurnal Bab II\n3. Cek sitasi APA', action_items: [] }] }), {});
    if (!r.ok) throw new Error(r.error);
    expect(r.resolved.due_date).toBe('2026-12-18');
    expect(r.resolved.items).toEqual([
      { text: 'Perjelas rumusan masalah', title: 'Revisi: Perjelas rumusan masalah', chapter_id: 'c1' },
      { text: 'Tambah jurnal Bab II', title: 'Revisi: Tambah jurnal Bab II', chapter_id: 'c2' },
      { text: 'Cek sitasi APA', title: 'Revisi: Cek sitasi APA', chapter_id: null },
    ]);
    expect(r.summary).toBe('3 tugas revisi dari Bu Rina 2026-12-05 · tenggat 2026-12-18');
    const card = cardFor({ id: 'a1', tool_name: 'split_supervision_to_tasks', summary: r.summary, permission: 'write', status: 'proposed', args: r.resolved as never }, { accounts: [], categories: [], courses: [] }, '2026-12-09');
    expect(card.kindLabel).toBe('Bimbingan jadi tugas');
    expect(card.chips.map((c) => c.label)).toEqual(['Perjelas rumusan masalah', 'Tambah jurnal Bab II', 'Cek sitasi APA']);
  });

  it('butir dari Ra memakai nomor bab yang diberikan dan melewati yang sudah jadi tugas', async () => {
    const sup = { id: 's1', met_on: '2026-12-05', next_on: null, supervisor: null, points: 'x', action_items: [{ text: 'Perbaiki abstrak', task_id: 't1', chapter_id: null }] };
    const r = await splitSupervisionToTasks.prepare(ctx({ ...base, supervisions: [sup] }), { items: [{ text: 'Perbaiki abstrak' }, { text: 'Tambah teori SIG', chapter: 2 }] });
    if (!r.ok) throw new Error(r.error);
    expect(r.resolved.items).toEqual([{ text: 'Tambah teori SIG', title: 'Revisi: Tambah teori SIG', chapter_id: 'c2' }]);
    expect(r.resolved.due_date).toBe('2026-12-16');
    expect(r.summary).toContain('1 poin sudah jadi tugas');
  });

  it('menolak pemecahan otomatis ulang dan bimbingan kosong, supaya tidak ada tugas ganda atau karangan', async () => {
    const done = { id: 's1', met_on: '2026-12-05', next_on: null, supervisor: null, points: 'a panjang\nb panjang', action_items: [{ text: 'A dirapikan', task_id: 't1', chapter_id: null }] };
    expect(await splitSupervisionToTasks.prepare(ctx({ ...base, supervisions: [done] }), {})).toMatchObject({ ok: false, field: 'items' });
    expect(await splitSupervisionToTasks.prepare(ctx({ ...base, supervisions: [{ ...done, points: '', action_items: [] }] }), {})).toMatchObject({ ok: false, field: 'items' });
    expect(await splitSupervisionToTasks.prepare(ctx({ ...base, supervisions: [] }), {})).toMatchObject({ ok: false, field: 'supervision' });
  });
});
