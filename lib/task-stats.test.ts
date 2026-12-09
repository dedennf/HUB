import { describe, expect, it } from 'vitest';
import { taskStats } from './task-stats';
import type { Task } from './types';

const t = (id: string, o: Partial<Task>): Task => ({ id, course_id: 'c1', parent_id: null, title: id, kind: 'assignment', priority: 'medium', due_at: null, status: 'todo', description: null, completed_at: null, ...o });
const now = new Date('2026-12-09T10:00:00+07:00');

describe('statistik belajar (D-81)', () => {
  it('persen tepat waktu, streak sejak tenggat terakhir yang terlambat, dan beban per mata kuliah', () => {
    const s = taskStats([
      t('a', { status: 'done', due_at: '2026-12-01T16:59:00Z', completed_at: '2026-11-30T10:00:00Z' }),
      t('b', { status: 'done', due_at: '2026-12-03T16:59:00Z', completed_at: '2026-12-04T02:00:00Z' }), // terlambat, tenggat 3 Des WIB
      t('c', { status: 'done', due_at: '2026-12-06T16:59:00Z', completed_at: '2026-12-06T12:00:00Z' }),
      t('d', { status: 'done', due_at: null, completed_at: '2026-12-02T00:00:00Z' }),
      t('e', { course_id: 'c2', due_at: '2026-12-12T16:59:00Z' }),
      t('f', { course_id: 'c2' }),
      t('g', { course_id: 'c1' }),
      t('sub', { parent_id: 'e', status: 'done', due_at: '2026-12-02T16:59:00Z', completed_at: '2026-12-08T00:00:00Z' }),
    ], now);
    expect(s).toMatchObject({ done: 4, measured: 3, onTimePct: 67, streakDays: 6, lateCount: 1 });
    expect(s.load).toEqual([{ course_id: 'c2', open: 2 }, { course_id: 'c1', open: 1 }]);
  });

  it('tugas terbuka yang lewat tenggat memutus streak, belum ada data memberi null', () => {
    expect(taskStats([t('x', { due_at: '2026-12-08T16:59:00Z' })], now).streakDays).toBe(0);
    expect(taskStats([t('y', { due_at: '2026-12-20T16:59:00Z' })], now)).toMatchObject({ onTimePct: null, streakDays: null });
    expect(taskStats([t('z', { status: 'done', due_at: '2026-11-29T16:59:00Z', completed_at: '2026-11-28T00:00:00Z' })], now).streakDays).toBe(10);
  });

  it('batas awal semester menyaring tugas bertenggat sebelum semester', () => {
    const s = taskStats([t('lama', { status: 'done', due_at: '2026-06-01T16:59:00Z', completed_at: '2026-06-05T00:00:00Z' }), t('baru', { status: 'done', due_at: '2026-12-01T16:59:00Z', completed_at: '2026-12-01T00:00:00Z' })], now, '2026-09-01');
    expect(s).toMatchObject({ done: 1, onTimePct: 100, lateCount: 0 });
  });
});
