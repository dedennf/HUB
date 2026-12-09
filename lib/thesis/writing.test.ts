import { describe, expect, it } from 'vitest';
import { formatMinutes, sessionMinutes, writingStats, type WritingSession } from './writing';

const ws = (start: string, min: number | null, words: number | null = null): WritingSession => ({
  id: start, chapter_id: 'c1', started_at: start, ended_at: min == null ? null : new Date(Date.parse(start) + min * 60_000).toISOString(), planned_minutes: 25, words_added: words,
});

describe('statistik sesi menulis (D-84)', () => {
  it('menit dibatasi 4 jam, sesi berjalan bernilai 0', () => {
    expect(sessionMinutes(ws('2026-12-09T01:00:00Z', 30))).toBe(30);
    expect(sessionMinutes(ws('2026-12-09T01:00:00Z', 600))).toBe(240);
    expect(sessionMinutes(ws('2026-12-09T01:00:00Z', null))).toBe(0);
  });

  it('pekan Senin sampai Minggu WIB, streak sampai hari ini', () => {
    // Rabu 9 Des 2026. Senin 7 Des.
    const st = writingStats([
      ws('2026-12-06T17:30:00Z', 50, 400), // Senin 7 Des 00.30 WIB
      ws('2026-12-08T03:00:00Z', 25, 200),
      ws('2026-12-09T02:00:00Z', 30, 150),
      ws('2026-12-05T03:00:00Z', 60, 999), // Sabtu pekan lalu, tidak masuk pekan ini
      ws('2026-12-09T05:00:00Z', null),    // sedang berjalan
    ], '2026-12-09');
    expect(st).toMatchObject({ weekMinutes: 105, weekWords: 750, weekSessions: 3, streakDays: 3, wroteToday: true });
    expect(st.days.map((d) => d.minutes)).toEqual([50, 25, 30, 0, 0, 0, 0]);
  });

  it('belum menulis hari ini: streak dihitung sampai kemarin, putus bila kemarin kosong', () => {
    expect(writingStats([ws('2026-12-08T03:00:00Z', 25), ws('2026-12-07T03:00:00Z', 25)], '2026-12-09')).toMatchObject({ streakDays: 2, wroteToday: false });
    expect(writingStats([ws('2026-12-07T03:00:00Z', 25)], '2026-12-09').streakDays).toBe(0);
  });

  it('format menit', () => {
    expect([formatMinutes(0), formatMinutes(40), formatMinutes(60), formatMinutes(85)]).toEqual(['0 m', '40 m', '1 j', '1 j 25 m']);
  });
});
