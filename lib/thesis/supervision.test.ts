import { describe, expect, it } from 'vitest';
import { detectChapter, newItems, pendingPoints, revisionDue, revisionTitle, splitPoints } from './supervision';

const chapters = [
  { id: 'c1', number: 1, title: 'Pendahuluan' }, { id: 'c2', number: 2, title: 'Kajian Pustaka' }, { id: 'c3', number: 3, title: 'Metode Penelitian' },
];
const sections = [{ chapter_id: 'c1', number: '1.4', title: 'Rumusan Masalah' }, { chapter_id: 'c3', number: '3.2', title: 'Diagram Alir Penelitian' }];

describe('bimbingan jadi tugas (D-85)', () => {
  it('memecah poin bernomor, berpoin, per baris, dan titik koma', () => {
    expect(splitPoints('1. Perjelas rumusan masalah\n2. Tambah 3 jurnal Bab II\n- rapikan diagram alir; cek sitasi APA')).toEqual([
      'Perjelas rumusan masalah', 'Tambah 3 jurnal Bab II', 'rapikan diagram alir', 'cek sitasi APA',
    ]);
    expect(splitPoints('Perbaiki latar belakang 1) data BPS 2) peta lokasi')).toEqual(['Perbaiki latar belakang', 'data BPS', 'peta lokasi']);
    expect(splitPoints('ok\n\n- sama\n- Sama')).toEqual(['sama']);
    expect(splitPoints(null)).toEqual([]);
  });

  it('menebak bab dari nomor, angka romawi, nomor subbab, dan judul', () => {
    expect(detectChapter('Tambah 3 jurnal Bab II', chapters, sections)).toBe('c2');
    expect(detectChapter('bab 3 belum jelas', chapters, sections)).toBe('c3');
    expect(detectChapter('perbaiki 1.4', chapters, sections)).toBe('c1');
    expect(detectChapter('Perjelas rumusan masalah', chapters, sections)).toBe('c1');
    expect(detectChapter('rapikan diagram alir penelitian', chapters, sections)).toBe('c3');
    expect(detectChapter('cek sitasi APA', chapters, sections)).toBeNull();
    expect(detectChapter('bab 9', chapters, sections)).toBeNull();
  });

  it('tenggat sehari sebelum bimbingan berikutnya, atau seminggu setelahnya, minimal besok', () => {
    expect(revisionDue('2026-12-05', '2026-12-19', '2026-12-09')).toBe('2026-12-18');
    expect(revisionDue('2026-12-05', null, '2026-12-09')).toBe('2026-12-16');
    expect(revisionDue('2026-12-01', '2026-12-10', '2026-12-09')).toBe('2026-12-10');
  });

  it('judul dan butir baru', () => {
    expect(revisionTitle('perjelas rumusan masalah')).toBe('Revisi: Perjelas rumusan masalah');
    expect(revisionTitle('x'.repeat(200))).toHaveLength(160);
    expect(pendingPoints('poin satu\npoin dua\npoin tiga', [{ text: 'A dirapikan', task_id: 't1', chapter_id: null }])).toBe(2);
    expect(pendingPoints('poin satu', [{ text: 'x', task_id: 't1', chapter_id: null }, { text: 'y', task_id: 't2', chapter_id: null }])).toBe(0);
    expect(newItems(['A', 'b', 'C'], [{ text: 'a', task_id: 't1', chapter_id: null }, { text: 'C', task_id: null, chapter_id: null }])).toEqual(['b', 'C']);
  });
});
