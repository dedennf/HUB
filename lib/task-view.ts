// Menyiapkan properti TaskRow dari baris tugas.
import type { Course, Task } from './types';
import { dueChip } from './tasks';

const KIND: Record<string, string> = { assignment: 'tugas', exam: 'ujian', quiz: 'kuis', practicum: 'praktikum' };

export type SubCount = { done: number; total: number };

/** Jumlah subtugas per tugas induk (D-81). */
export function subtaskCounts(tasks: Pick<Task, 'parent_id' | 'status'>[]): Map<string, SubCount> {
  const m = new Map<string, SubCount>();
  for (const t of tasks) {
    if (!t.parent_id) continue;
    const c = m.get(t.parent_id) ?? { done: 0, total: 0 };
    c.total += 1; if (t.status === 'done') c.done += 1;
    m.set(t.parent_id, c);
  }
  return m;
}

export function taskRowProps(t: Task, courses: Map<string, Course>, today: string, subs?: Map<string, SubCount>) {
  const chip = dueChip(t.due_at, today);
  const sub = subs?.get(t.id);
  return {
    id: t.id,
    title: t.title,
    detail: [courses.get(t.course_id ?? '')?.name ?? 'Umum', KIND[t.kind], t.priority === 'high' ? 'prioritas tinggi' : '', sub ? `${sub.done}/${sub.total} subtugas` : ''].filter(Boolean).join(' · '),
    dueLabel: chip?.label,
    dueTone: chip?.tone,
    done: t.status === 'done',
  };
}
