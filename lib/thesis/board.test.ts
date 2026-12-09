import { describe, expect, it } from 'vitest';
import { chapterProgress, countdownLabel, nextMilestone, stalestChapter, thesisProgress, type Chapter, type Section } from './board';
import { SPIG_CHAPTERS } from './template';

const ch = (id: string, number: number, o: Partial<Chapter> = {}): Chapter => ({ id, number, title: `Bab ${number}`, status: 'not_started', word_target: null, word_count: 0, last_touched_at: null, ...o });
const sec = (chapter_id: string, status: Section['status']): Section => ({ id: Math.random().toString(), chapter_id, number: null, title: 'x', status, sort: 0 });

describe('papan skripsi (D-83)', () => {
  it('templat SPIG berisi lima bab dengan subbab sesuai templat prodi', () => {
    expect(SPIG_CHAPTERS.map((c) => c.number)).toEqual([1, 2, 3, 4, 5]);
    expect(SPIG_CHAPTERS[0].sections).toHaveLength(7);
    expect(SPIG_CHAPTERS[2].sections.map((s) => s.number)).toEqual(['3.1', '3.2', '3.3', '3.4', '3.5']);
  });

  it('kemajuan bab dari subbab, dari status bila tanpa subbab, dan 100 bila disetujui', () => {
    const chapters = [ch('a', 1), ch('b', 2, { status: 'drafting' }), ch('c', 3, { status: 'approved' })];
    const sections = [sec('a', 'approved'), sec('a', 'not_started'), sec('c', 'drafting')];
    expect(chapterProgress(chapters[0], sections)).toBe(50);
    expect(chapterProgress(chapters[1], sections)).toBe(40);
    expect(chapterProgress(chapters[2], sections)).toBe(100);
    expect(thesisProgress(chapters, sections)).toBe(63);
    expect(thesisProgress([], [])).toBe(0);
  });

  it('bab paling lama tidak disentuh, tanpa bab disetujui atau yang belum pernah disentuh', () => {
    const r = stalestChapter([
      ch('a', 1, { last_touched_at: '2026-12-01T03:00:00Z' }),
      ch('b', 2, { last_touched_at: '2026-11-20T03:00:00Z', status: 'approved' }),
      ch('c', 3, { last_touched_at: '2026-12-07T03:00:00Z' }),
      ch('d', 4),
    ], '2026-12-09');
    expect(r).toMatchObject({ chapter: { id: 'a' }, days: 8 });
  });

  it('milestone terdekat yang belum selesai, dengan hitung mundur', () => {
    const ms = [
      { id: '1', kind: 'proposal', title: 'Proposal', due_date: '2026-12-01', done_at: '2026-12-01T00:00:00Z', sort: 0 },
      { id: '2', kind: 'seminar_proposal', title: 'Seminar', due_date: '2027-01-15', done_at: null, sort: 1 },
      { id: '3', kind: 'defense', title: 'Sidang', due_date: null, done_at: null, sort: 3 },
    ];
    expect(nextMilestone(ms, '2026-12-09')).toMatchObject({ milestone: { id: '2' }, daysLeft: 37 });
    expect(nextMilestone([], '2026-12-09')).toBeNull();
    expect([countdownLabel(0), countdownLabel(5), countdownLabel(-2)]).toEqual(['hari ini', 'H-5', 'terlewat 2 hari']);
  });
});
