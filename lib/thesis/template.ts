// Templat TA Prodi SPIG UPI (`2_TEMPLATE LAPORAN TA_2024_rev 1`), ROADMAP Fase 10 dan D-83.
// Ini hanya data awal: tombol "Pasang templat" menyalinnya menjadi baris biasa yang bisa diubah, dihapus, atau ditambah.

export type ChapterTemplate = { number: number; title: string; sections: { number: string | null; title: string }[] };

export const SPIG_CHAPTERS: ChapterTemplate[] = [
  {
    number: 1, title: 'Pendahuluan', sections: [
      { number: '1.1', title: 'Latar Belakang Penelitian' },
      { number: '1.2', title: 'Identifikasi Masalah' },
      { number: '1.3', title: 'Batasan Masalah' },
      { number: '1.4', title: 'Rumusan Masalah' },
      { number: '1.5', title: 'Tujuan Penelitian' },
      { number: '1.6', title: 'Manfaat Penelitian' },
      { number: '1.7', title: 'Kerangka Pemikiran' },
    ],
  },
  {
    number: 2, title: 'Kajian Pustaka', sections: [
      { number: '2.1', title: 'Penelitian Terdahulu' },
      // dasar teori jumlahnya bebas, ditambah sendiri
    ],
  },
  {
    number: 3, title: 'Metode Penelitian', sections: [
      { number: '3.1', title: 'Lokasi dan Waktu Penelitian (termasuk Alat dan Bahan)' },
      { number: '3.2', title: 'Diagram Alir Penelitian' },
      { number: '3.3', title: 'Pelaksanaan Penelitian' },
      { number: '3.4', title: 'Tutorial Penggunaan Software' },
      { number: '3.5', title: 'Pengujian Penelitian' },
    ],
  },
  { number: 4, title: 'Hasil dan Pembahasan', sections: [] },
  {
    number: 5, title: 'Kesimpulan dan Saran', sections: [
      { number: '5.1', title: 'Kesimpulan' },
      { number: '5.2', title: 'Saran' },
    ],
  },
];

export const SPIG_EXTRAS = [
  'Abstrak (bahasa Indonesia)',
  'Abstract (bahasa Inggris)',
  'Kata pengantar',
  'Daftar pustaka',
  'Lampiran',
  'Curriculum vitae',
  'Surat pernyataan bebas plagiat',
];

export type MilestoneKind = 'proposal' | 'seminar_proposal' | 'ethics_permit' | 'fieldwork' | 'analysis' | 'seminar_result' | 'defense' | 'revision' | 'other';

// Alur TA SPIG menurut ROADMAP Fase 10. Tanggal sengaja kosong, diisi pemilik (sidang ditargetkan 2027).
export const SPIG_MILESTONES: { kind: MilestoneKind; title: string }[] = [
  { kind: 'proposal', title: 'Proposal TA' },
  { kind: 'seminar_proposal', title: 'Seminar proposal' },
  { kind: 'fieldwork', title: 'Pengambilan dan pengolahan data' },
  { kind: 'defense', title: 'Sidang TA' },
  { kind: 'revision', title: 'Revisi' },
];

export const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
