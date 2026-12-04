import 'server-only';
// Template Excel dan pembaca file untuk impor transaksi (D-73). Hanya di server.
import ExcelJS from 'exceljs';
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS } from './tx-import';

const ACCENT = 'FF0E7C6B';
const SOFT = 'FFE7F3F1';

/**
 * Template berisi tiga lembar:
 * - Transaksi: kolom isian dengan pilihan dropdown untuk Jenis, Akun, dan Kategori.
 * - Daftar: akun dan kategori milik pengguna (sumber dropdown).
 * - Petunjuk: cara mengisi dan contoh.
 */
export async function buildTemplate(accounts: string[], expense: string[], income: string[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Kompas';
  wb.created = new Date();

  const tx = wb.addWorksheet('Transaksi', { views: [{ state: 'frozen', ySplit: 1 }] });
  tx.columns = [
    { header: 'Tanggal', key: 'tanggal', width: 13, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Jam', key: 'jam', width: 8 },
    { header: 'Jenis', key: 'jenis', width: 14 },
    { header: 'Nominal', key: 'nominal', width: 14, style: { numFmt: '#,##0' } },
    { header: 'Akun', key: 'akun', width: 18 },
    { header: 'Akun tujuan', key: 'tujuan', width: 18 },
    { header: 'Kategori', key: 'kategori', width: 22 },
    { header: 'Catatan', key: 'catatan', width: 34 },
    { header: 'Orang', key: 'orang', width: 16 },
  ];
  const head = tx.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ACCENT } };
  head.alignment = { vertical: 'middle' };
  head.height = 22;

  const daftar = wb.addWorksheet('Daftar');
  daftar.columns = [{ header: 'Akun', width: 22 }, { header: 'Kategori', width: 26 }, { header: 'Jenis kategori', width: 16 }];
  daftar.getRow(1).font = { bold: true };
  const cats = [...expense.map((c) => [c, 'Pengeluaran']), ...income.map((c) => [c, 'Pemasukan'])];
  const n = Math.max(accounts.length, cats.length);
  for (let i = 0; i < n; i++) daftar.addRow([accounts[i] ?? null, cats[i]?.[0] ?? null, cats[i]?.[1] ?? null]);

  const last = MAX_IMPORT_ROWS + 1;
  const list = (formula: string) => ({ type: 'list' as const, allowBlank: true, formulae: [formula], showErrorMessage: false });
  for (let r = 2; r <= last; r++) {
    tx.getCell(`C${r}`).dataValidation = list('"Pengeluaran,Pemasukan,Transfer,Pinjamkan,Pengembalian,Pinjam,Bayar utang"');
    if (accounts.length) {
      tx.getCell(`E${r}`).dataValidation = list(`Daftar!$A$2:$A$${accounts.length + 1}`);
      tx.getCell(`F${r}`).dataValidation = list(`Daftar!$A$2:$A$${accounts.length + 1}`);
    }
    if (cats.length) tx.getCell(`G${r}`).dataValidation = list(`Daftar!$B$2:$B$${cats.length + 1}`);
  }

  const help = wb.addWorksheet('Petunjuk');
  help.columns = [{ width: 110 }];
  const lines: [string, boolean?][] = [
    ['Cara mengisi template transaksi Kompas', true],
    ['1. Isi lembar "Transaksi", satu baris satu transaksi. Jangan ubah baris judul. Maksimal 500 baris sekali unggah.'],
    ['2. Tanggal: 03/12/2026 atau 3 Des 2026. Jam boleh kosong (dianggap 12:00), atau tulis 13:45 atau cukup 14.'],
    ['3. Jenis: Pengeluaran, Pemasukan, atau Transfer. Kosong dianggap Pengeluaran.'],
    ['4. Nominal: angka saja (25000), atau 25rb dan 1,5jt juga terbaca.'],
    ['5. Akun: pilih dari daftar (nama lain akun juga dikenali). Akun tujuan hanya untuk Transfer.'],
    ['6. Kategori boleh kosong. Kategori yang tidak dikenal tetap disimpan tanpa kategori.'],
    ['   Pinjam-meminjam bukan pengeluaran atau pemasukan. Isi kolom Orang, kosongkan Kategori:'],
    ['   Pinjamkan = kamu meminjamkan uang (saldo berkurang, tercatat sebagai piutang). Pengembalian = uang pinjaman itu dikembalikan ke kamu.'],
    ['   Pinjam = kamu meminjam uang (saldo bertambah, tercatat sebagai utang). Bayar utang = kamu mengembalikan pinjaman itu.'],
    ['7. Simpan file, lalu unggah di Kompas: Uang, Transaksi, Impor dari Excel. Kompas menampilkan pratinjau dulu, tidak ada yang tersimpan sebelum kamu menekan Simpan.'],
    ['8. Bisa juga dibuka di Google Sheets atau Numbers. Unduh sebagai .xlsx atau .csv sebelum diunggah.'],
    [''],
    ['Contoh (jangan disalin ke lembar Transaksi kalau tidak terjadi):', true],
    ['01/12/2026 | 07:30 | Pengeluaran | 18000 | GoPay | | Makan & minum | Kopi pagi'],
    ['01/12/2026 |       | Pemasukan   | 1500000 | BCA | | Gaji | Honor asisten'],
    ['02/12/2026 |       | Transfer    | 200000 | BCA | GoPay | | Isi saldo'],
    ['01/12/2026 |       | Pinjamkan   | 325900 | BCA | | | Nalangin lab | Rizky'],
    ['02/12/2026 |       | Pengembalian | 325900 | BCA | | | Diganti | Rizky'],
  ];
  for (const [t, bold] of lines) {
    const row = help.addRow([t]);
    if (bold) row.font = { bold: true, color: { argb: ACCENT } };
  }
  help.getRow(1).font = { bold: true, size: 14, color: { argb: ACCENT } };
  help.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SOFT } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Nilai sel ExcelJS menjadi nilai biasa: rumus memakai hasilnya, teks kaya digabung, tautan memakai teksnya. */
function plain(v: ExcelJS.CellValue): unknown {
  if (v == null) return '';
  if (v instanceof Date || typeof v !== 'object') return v;
  if ('result' in v) return plain(v.result as ExcelJS.CellValue);
  if ('richText' in v) return v.richText.map((t) => t.text).join('');
  if ('text' in v) return String(v.text);
  if ('error' in v) return '';
  return String(v);
}

/** Baca lembar "Transaksi" (atau lembar pertama). Mengembalikan baris judul dan baris data. */
export async function readXlsx(buf: ArrayBuffer): Promise<{ header: unknown[]; rows: unknown[][] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet('Transaksi') ?? wb.worksheets[0];
  if (!ws) return { header: [], rows: [] };
  const width = Math.max(ws.columnCount, IMPORT_COLUMNS.length);
  const out: unknown[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    if (n > MAX_IMPORT_ROWS + 50) return;
    const vals: unknown[] = [];
    for (let c = 1; c <= width; c++) vals.push(plain(row.getCell(c).value));
    out[n - 1] = vals;
  });
  const rows = Array.from(out, (r) => r ?? []);
  return { header: rows[0] ?? [], rows: rows.slice(1) };
}
