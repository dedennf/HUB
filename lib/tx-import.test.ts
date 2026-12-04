import { describe, expect, it } from 'vitest';
import { IMPORT_COLUMNS, parseAmount, parseCsv, parseDate, parseImport, parseKind, parseTime } from './tx-import';

const TODAY = '2026-12-03';
const lk = {
  accounts: [{ id: 'bca', name: 'BCA', aliases: ['atm biru'] }, { id: 'gopay', name: 'GoPay' }, { id: 'tunai', name: 'Tunai', aliases: ['cash'] }],
  categories: [{ id: 'makan', name: 'Makan & minum', kind: 'expense' as const }, { id: 'gaji', name: 'Gaji', kind: 'income' as const }],
};
const H = [...IMPORT_COLUMNS];

describe('nilai sel', () => {
  it('tanggal dari berbagai bentuk', () => {
    expect(parseDate(new Date(Date.UTC(2026, 11, 1)), TODAY)).toBe('2026-12-01');
    expect(parseDate(46357, TODAY)).toBe('2026-12-01'); // nomor seri Excel
    expect(parseDate('2026-12-01', TODAY)).toBe('2026-12-01');
    expect(parseDate('01/12/2026', TODAY)).toBe('2026-12-01');
    expect(parseDate('1-12-26', TODAY)).toBe('2026-12-01');
    expect(parseDate('1/12', TODAY)).toBe('2026-12-01');
    expect(parseDate('1 Des 2026', TODAY)).toBe('2026-12-01');
    expect(parseDate('31/02/2026', TODAY)).toBeNull();
    expect(parseDate('kemarin', TODAY)).toBeNull();
  });
  it('jam, jenis, nominal', () => {
    expect(parseTime('')).toBe('12:00');
    expect(parseTime('7.30')).toBe('07:30');
    expect(parseTime(0.5)).toBe('12:00');
    expect(parseTime('25:00')).toBeNull();
    expect(parseTime(14)).toBe('14:00');
    expect(parseTime('9')).toBe('09:00');
    expect(parseTime('14 WIB')).toBe('14:00');
    expect(parseTime(24)).toBeNull();
    expect(parseKind('Pengeluaran')).toBe('expense');
    expect(parseKind('masuk')).toBe('income');
    expect(parseKind('TF')).toBe('transfer');
    expect(parseKind('hadiah')).toBeNull();
    expect(parseAmount(25000)).toBe(25000);
    expect(parseAmount('Rp 25.000')).toBe(25000);
    expect(parseAmount('25rb')).toBe(25000);
    expect(parseAmount('1,5jt')).toBe(1500000);
    expect(parseAmount(0)).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });
});

describe('parseImport', () => {
  it('baris lengkap, transfer, kategori, alias, dan baris kosong dilewati', () => {
    const r = parseImport(H, [
      ['01/12/2026', '', 'Pengeluaran', '25rb', 'gopay', '', 'makan', 'Nasi padang'],
      [],
      ['02/12/2026', '08:15', 'Pemasukan', 1500000, 'atm biru', '', 'Gaji', ''],
      ['02/12/2026', '', 'Transfer', 500000, 'BCA', 'GoPay', '', 'isi saldo'],
    ], lk, TODAY);
    expect(r.error).toBeUndefined();
    expect(r.rows).toHaveLength(3);
    expect(r.rows[0]).toMatchObject({ line: 2, date: '2026-12-01', time: '12:00', kind: 'expense', amount: 25000, account_id: 'gopay', category_id: 'makan', note: 'Nasi padang', errors: [] });
    expect(r.rows[1]).toMatchObject({ line: 4, kind: 'income', account_id: 'bca', category_id: 'gaji', time: '08:15' });
    expect(r.rows[2]).toMatchObject({ kind: 'transfer', account_id: 'bca', to_account_id: 'gopay', category_id: null, errors: [] });
  });
  it('jenis kosong dianggap pengeluaran, kategori tak dikenal hanya peringatan', () => {
    const [row] = parseImport(H, [['1/12', '', '', '10000', 'tunai', '', 'Hiburan', '']], lk, TODAY).rows;
    expect(row.kind).toBe('expense');
    expect(row.errors).toEqual([]);
    expect(row.warnings.join()).toContain('kategori "Hiburan" tidak dikenal');
  });
  it('galat: akun tak dikenal, transfer tanpa tujuan, tanggal dan nominal rusak', () => {
    const r = parseImport(H, [
      ['1/12', '', 'Pengeluaran', '10000', 'Mandiri', '', '', ''],
      ['1/12', '', 'Transfer', '10000', 'BCA', '', '', ''],
      ['kemarin', '', 'Pengeluaran', 'banyak', 'BCA', '', '', ''],
    ], lk, TODAY).rows;
    expect(r[0].errors.join()).toContain('akun "Mandiri" tidak dikenal');
    expect(r[1].errors.join()).toContain('transfer butuh akun tujuan');
    expect(r[2].errors).toHaveLength(2);
  });
  it('peringatan dobel: sudah ada di database atau berulang di file', () => {
    const rows = [['1/12', '', 'Pengeluaran', 25000, 'GoPay', '', '', ''], ['1/12', '', 'Pengeluaran', 25000, 'GoPay', '', '', '']];
    const r = parseImport(H, rows, lk, TODAY, [{ kind: 'expense', amount: 25000, account_id: 'gopay', date: '2026-12-01' }]).rows;
    expect(r[0].warnings.join()).toContain('mungkin sudah tercatat');
    expect(r[1].warnings.join()).toContain('sama dengan baris 2');
  });
  it('urutan kolom bebas dan nama kolom lain', () => {
    const r = parseImport(['Keterangan', 'Jumlah', 'Tgl', 'Akun'], [['kopi', '18rb', '3/12/2026', 'gopay']], lk, TODAY).rows;
    expect(r[0]).toMatchObject({ note: 'kopi', amount: 18000, date: '2026-12-03', account_id: 'gopay', kind: 'expense' });
  });
  it('judul tidak dikenal dan batas baris', () => {
    expect(parseImport(['a', 'b'], [], lk, TODAY).error).toContain('Baris judul tidak dikenali');
    expect(parseImport(H, Array.from({ length: 501 }, () => ['1/12', '', '', 1, 'BCA']), lk, TODAY).error).toContain('Maksimal 500');
  });
});

describe('CSV', () => {
  it('titik koma ala Excel Indonesia, kutip, dan BOM', () => {
    expect(parseCsv('﻿Tanggal;Nominal;Catatan\r\n1/12;25.000;"makan; minum"\r\n')).toEqual([['Tanggal', 'Nominal', 'Catatan'], ['1/12', '25.000', 'makan; minum']]);
    expect(parseCsv('a,b\n"x ""y""",2')).toEqual([['a', 'b'], ['x "y"', '2']]);
  });
});

describe('pinjam-meminjam (D-74)', () => {
  const H2 = [...IMPORT_COLUMNS];
  it('jenis pinjaman dikenali dari frasa lengkap', () => {
    expect(parseKind('Pinjamkan')).toBe('lend');
    expect(parseKind('Pengembalian')).toBe('collect');
    expect(parseKind('Terima piutang')).toBe('collect');
    expect(parseKind('Pinjam')).toBe('borrow');
    expect(parseKind('Bayar utang')).toBe('repay');
    expect(parseKind('bayar')).toBe('expense');
  });
  it('pinjamkan lalu dikembalikan di file yang sama: keduanya sah, kategori diabaikan', () => {
    const r = parseImport(H2, [
      ['02/12/2026', '', 'Pengembalian', 325900, 'BCA', '', '', 'Reimburs', 'Rizky'],
      ['01/12/2026', '', 'Pinjamkan', 325900, 'BCA', '', 'Riset & lapangan', 'Nalangin lab', 'Rizky'],
    ], lk, TODAY).rows;
    expect(r.map((x) => x.errors)).toEqual([[], []]);
    expect(r[1]).toMatchObject({ kind: 'lend', person: 'Rizky', category_id: null });
    expect(r[1].warnings.join()).toContain('kategori diabaikan');
  });
  it('pengembalian tanpa piutang terbuka ditolak, dengan piutang lama diterima', () => {
    const row = ['02/12/2026', '', 'Pengembalian', 50000, 'BCA', '', '', '', 'rizky '];
    expect(parseImport(H2, [row], lk, TODAY).rows[0].errors.join()).toContain('tidak ada piutang atas nama rizky');
    const ok = parseImport(H2, [row], { ...lk, debts: [{ direction: 'receivable', person: 'Rizky', remaining: 80000 }] }, TODAY).rows[0];
    expect(ok.errors).toEqual([]);
  });
  it('pelunasan melebihi sisa ditolak, utang dibedakan dari piutang', () => {
    const r = parseImport(H2, [
      ['01/12/2026', '', 'Pinjam', 100000, 'BCA', '', '', '', 'Budi'],
      ['02/12/2026', '', 'Bayar utang', 60000, 'BCA', '', '', '', 'Budi'],
      ['03/12/2026', '', 'Bayar utang', 60000, 'BCA', '', '', '', 'Budi'],
      ['03/12/2026', '', 'Pengembalian', 10000, 'BCA', '', '', '', 'Budi'],
    ], lk, TODAY).rows;
    expect(r[0].errors).toEqual([]);
    expect(r[1].errors).toEqual([]);
    expect(r[2].errors.join()).toContain('tidak ada utang atas nama Budi');
    expect(r[3].errors.join()).toContain('tidak ada piutang');
  });
  it('nama orang wajib untuk pinjaman', () => {
    expect(parseImport(H2, [['01/12/2026', '', 'Pinjamkan', 1000, 'BCA']], lk, TODAY).rows[0].errors.join()).toContain('butuh nama orang');
  });
});
