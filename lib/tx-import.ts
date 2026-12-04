// Impor transaksi dari Excel atau CSV (D-73): membaca baris mentah menjadi transaksi yang siap disimpan.
// Fungsi murni. Setiap baris mendapat galat (tidak bisa disimpan) atau peringatan (boleh disimpan).
import { matchName, normalize, type Named } from '@/lib/agent/resolve';
import { parseRupiah } from '@/lib/money';
import { isHhmm } from '@/lib/time';

export const IMPORT_COLUMNS = ['Tanggal', 'Jam', 'Jenis', 'Nominal', 'Akun', 'Akun tujuan', 'Kategori', 'Catatan', 'Orang'] as const;
export const MAX_IMPORT_ROWS = 500;

export type Kind = 'expense' | 'income' | 'transfer' | 'lend' | 'borrow' | 'collect' | 'repay';
/** Jenis pinjam-meminjam (D-74): menggeser saldo tetapi bukan pengeluaran atau pemasukan. */
export const LOAN_KINDS: Kind[] = ['lend', 'borrow', 'collect', 'repay'];
export const isLoan = (k: Kind | null) => !!k && LOAN_KINDS.includes(k);
export type ImportLookups = {
  accounts: (Named & { type?: string })[];
  categories: (Named & { kind: 'expense' | 'income' })[];
  /** Utang dan piutang yang belum lunas, untuk mencocokkan baris pengembalian. */
  debts?: { direction: 'receivable' | 'payable'; person: string; remaining: number }[];
};
export type ParsedRow = {
  line: number;
  date: string | null; time: string; kind: Kind | null; amount: number | null;
  account_id: string | null; to_account_id: string | null; category_id: string | null; note: string | null; person: string | null;
  labels: { account?: string; to_account?: string; category?: string };
  errors: string[]; warnings: string[];
};

const KIND_WORDS: Record<string, Kind> = {
  // pinjam-meminjam dicek dulu karena frasa lengkapnya ("bayar utang") mengandung kata jenis biasa ("bayar")
  pinjamkan: 'lend', meminjamkan: 'lend', 'kasih pinjam': 'lend', 'beri pinjaman': 'lend', piutang: 'lend', 'pinjamkan uang': 'lend',
  pinjam: 'borrow', meminjam: 'borrow', utang: 'borrow', hutang: 'borrow', 'pinjam uang': 'borrow',
  pengembalian: 'collect', 'pengembalian piutang': 'collect', 'terima pengembalian': 'collect', 'terima piutang': 'collect', dikembalikan: 'collect', 'piutang kembali': 'collect',
  'bayar utang': 'repay', 'bayar hutang': 'repay', 'cicil utang': 'repay', 'cicil hutang': 'repay', 'kembalikan pinjaman': 'repay', 'lunasi utang': 'repay',
  pengeluaran: 'expense', keluar: 'expense', expense: 'expense', belanja: 'expense', bayar: 'expense', out: 'expense',
  pemasukan: 'income', masuk: 'income', income: 'income', terima: 'income', in: 'income',
  transfer: 'transfer', pindah: 'transfer', tf: 'transfer',
};

export function parseKind(v: unknown): Kind | null {
  const s = normalize(String(v ?? ''));
  return KIND_WORDS[s] ?? KIND_WORDS[s.split(' ')[0]] ?? null;
}

const MONTHS: Record<string, number> = {
  jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, mar: 3, maret: 3, march: 3, apr: 4, april: 4,
  mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, agu: 8, agt: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, september: 9, okt: 10, oktober: 10, oct: 10, october: 10, nov: 11, november: 11, des: 12, desember: 12, dec: 12, december: 12,
};

const iso = (y: number, m: number, d: number): string | null => {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/**
 * Tanggal dari sel Excel atau teks. Didukung: objek Date, nomor seri Excel, "2026-12-03", "03/12/2026" atau
 * "3-12-26" (hari dulu, gaya Indonesia), "3/12" (tahun ini), dan "3 Des 2026".
 */
export function parseDate(v: unknown, today: string): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    // nomor seri Excel: hari sejak 1899-12-30
    return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5).toISOString().slice(0, 10);
  }
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) return iso(m[3] ? +m[3] : +today.slice(0, 4), +m[2], +m[1]);
  m = s.match(/^(\d{1,2})\s+([a-z]+)\.?(?:\s+(\d{2,4}))?$/);
  if (m && MONTHS[m[2]]) return iso(m[3] ? +m[3] : +today.slice(0, 4), MONTHS[m[2]], +m[1]);
  return null;
}

export function parseTime(v: unknown): string | null {
  if (v == null || v === '') return '12:00';
  if (v instanceof Date) return v.toISOString().slice(11, 16);
  if (typeof v === 'number' && v >= 0 && v < 1) {
    // pecahan hari Excel
    const mins = Math.round(v * 1440);
    return `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  }
  // jam bulat: angka 14 atau teks "14" atau "14 WIB" berarti 14:00
  const hour = String(v).trim().toLowerCase().replace(/\s*(wib|jam)$/, '');
  if (/^\d{1,2}$/.test(hour)) return Number(hour) <= 23 ? `${hour.padStart(2, '0')}:00` : null;
  const m = hour.match(/^(\d{1,2})[.:](\d{2})$/);
  if (!m) return null;
  const t = `${m[1].padStart(2, '0')}:${m[2]}`;
  return isHhmm(t) ? t : null;
}

export function parseAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  const s = String(v ?? '').trim().replace(/^rp\.?\s*/i, '').replace(/\s+/g, '');
  if (!s) return null;
  const n = parseRupiah(s);
  return n != null && n > 0 ? n : null;
}

const cell = (row: unknown[], i: number) => {
  const v = row[i];
  return v && typeof v === 'object' && !(v instanceof Date) && 'text' in (v as object) ? (v as { text: unknown }).text : v;
};
const text = (v: unknown) => String(v ?? '').trim();

/** Cari posisi kolom dari baris judul, supaya urutan kolom di file boleh berbeda dari template. */
export function headerIndex(header: unknown[]): Record<(typeof IMPORT_COLUMNS)[number], number> | null {
  const h = header.map((x) => normalize(text(x)));
  const find = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const idx = {
    Tanggal: find('tanggal', 'tgl', 'date'), Jam: find('jam', 'waktu', 'time'), Jenis: find('jenis', 'tipe', 'type', 'kind'),
    Nominal: find('nominal', 'jumlah', 'amount', 'nilai'), Akun: find('akun', 'akun asal', 'dari', 'account', 'sumber'),
    'Akun tujuan': find('akun tujuan', 'tujuan', 'ke', 'to account'), Kategori: find('kategori', 'category'),
    Catatan: find('catatan', 'keterangan', 'note', 'deskripsi', 'merchant'),
    Orang: find('orang', 'nama orang', 'peminjam', 'person', 'nama'),
  };
  return idx.Tanggal < 0 || idx.Nominal < 0 || idx.Akun < 0 ? null : idx;
}

const resolve = (q: string, items: Named[], what: string, errors: string[]): { id: string; label: string } | null => {
  const r = matchName(q, items);
  if (r.kind === 'found') return { id: r.id, label: r.label };
  errors.push(r.kind === 'ambiguous' ? `${what} "${q}" cocok dengan beberapa: ${r.candidates.map((c) => c.label).join(', ')}` : `${what} "${q}" tidak dikenal`);
  return null;
};

export type Existing = { kind: string; amount: number; account_id: string; date: string };

/**
 * Baca semua baris setelah judul. Baris kosong dilewati. `existing` = transaksi yang sudah ada di rentang tanggal
 * yang sama, untuk memperingatkan kemungkinan dobel.
 */
export function parseImport(header: unknown[], rows: unknown[][], lk: ImportLookups, today: string, existing: Existing[] = []): { rows: ParsedRow[]; error?: string } {
  const ix = headerIndex(header);
  if (!ix) return { rows: [], error: 'Baris judul tidak dikenali. Pakai template Kompas, atau pastikan ada kolom Tanggal, Nominal, dan Akun.' };
  const filled = rows.map((r, i) => ({ r, line: i + 2 })).filter(({ r }) => r.some((v) => text(cell([v], 0)) !== ''));
  if (filled.length > MAX_IMPORT_ROWS) return { rows: [], error: `Maksimal ${MAX_IMPORT_ROWS} baris sekali impor. File ini berisi ${filled.length} baris.` };
  const seen = new Map<string, number>();
  const key = (k: string, a: number, acc: string, d: string) => `${k}|${a}|${acc}|${d}`;
  const exist = new Map<string, number>();
  for (const e of existing) exist.set(key(e.kind, e.amount, e.account_id, e.date), (exist.get(key(e.kind, e.amount, e.account_id, e.date)) ?? 0) + 1);

  const out = filled.map(({ r, line }): ParsedRow => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const labels: ParsedRow['labels'] = {};
    const get = (c: (typeof IMPORT_COLUMNS)[number]) => (ix[c] >= 0 ? cell(r, ix[c]) : undefined);

    const date = parseDate(get('Tanggal'), today);
    if (!date) errors.push(`tanggal "${text(get('Tanggal'))}" tidak terbaca`);
    else if (date > today) warnings.push('tanggal di masa depan');
    const time = parseTime(get('Jam'));
    if (!time) errors.push(`jam "${text(get('Jam'))}" tidak terbaca (pakai 13:45)`);

    const rawKind = text(get('Jenis'));
    const kind = rawKind ? parseKind(rawKind) : 'expense';
    if (!kind) errors.push(`jenis "${rawKind}" tidak dikenal (Pengeluaran, Pemasukan, Transfer, Pinjamkan, Pengembalian, Pinjam, atau Bayar utang)`);
    const amount = parseAmount(get('Nominal'));
    if (!amount) errors.push(`nominal "${text(get('Nominal'))}" tidak terbaca`);

    const accQ = text(get('Akun'));
    const acc = accQ ? resolve(accQ, lk.accounts, 'akun', errors) : (errors.push('akun kosong'), null);
    if (acc) labels.account = acc.label;

    let to: { id: string; label: string } | null = null;
    let cat: { id: string; label: string } | null = null;
    if (kind === 'transfer') {
      const toQ = text(get('Akun tujuan'));
      if (!toQ) errors.push('transfer butuh akun tujuan');
      else to = resolve(toQ, lk.accounts, 'akun tujuan', errors);
      if (to && acc && to.id === acc.id) errors.push('akun tujuan sama dengan akun asal');
      if (to) labels.to_account = to.label;
    } else if (isLoan(kind)) {
      if (text(get('Kategori'))) warnings.push('kategori diabaikan: pinjaman tidak dihitung sebagai pengeluaran atau pemasukan');
    } else if (kind) {
      const catQ = text(get('Kategori'));
      if (catQ) {
        cat = resolve(catQ, lk.categories.filter((c) => c.kind === kind), 'kategori', warnings);
        if (cat) labels.category = cat.label;
      }
    }

    const person = isLoan(kind) ? text(get('Orang')).slice(0, 80) || null : null;
    if (isLoan(kind) && !person) errors.push('pinjaman butuh nama orang di kolom Orang');

    if (kind && amount && acc && date) {
      const k = key(TX_KIND[kind], amount, acc.id, date);
      if (exist.get(k)) warnings.push('mungkin sudah tercatat (tanggal, akun, dan nominal sama)');
      if (seen.has(k)) warnings.push(`sama dengan baris ${seen.get(k)} di file ini`);
      else seen.set(k, line);
    }
    const note = text(get('Catatan')).slice(0, 500) || null;
    return {
      line, date, time: time ?? '12:00', kind, amount, account_id: acc?.id ?? null, to_account_id: to?.id ?? null,
      category_id: cat?.id ?? null, note, person, labels, errors, warnings,
    };
  });

  // Cocokkan pengembalian dengan utang atau piutang terbuka, dengan aturan yang sama seperti fungsi database
  // import_transactions: urut tanggal dan jam, nama orang sama (abaikan huruf besar), sisa cukup, yang terlama dulu.
  const open = new Map<string, number[]>();
  const pkey = (dir: string, person: string) => `${dir}|${person.trim().toLowerCase()}`;
  for (const d of lk.debts ?? []) if (d.remaining > 0) open.set(pkey(d.direction, d.person), [...(open.get(pkey(d.direction, d.person)) ?? []), d.remaining]);
  const ordered = [...out].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`) || a.line - b.line);
  for (const r of ordered) {
    if (r.errors.length || !isLoan(r.kind) || !r.person || !r.amount) continue;
    const dir = r.kind === 'lend' || r.kind === 'collect' ? 'receivable' : 'payable';
    const list = open.get(pkey(dir, r.person)) ?? [];
    if (r.kind === 'lend' || r.kind === 'borrow') { open.set(pkey(dir, r.person), [...list, r.amount]); continue; }
    const i = list.findIndex((rem) => rem >= r.amount!);
    if (i < 0) {
      const what = dir === 'receivable' ? 'piutang' : 'utang';
      r.errors.push(`tidak ada ${what} atas nama ${r.person} dengan sisa minimal ${r.amount.toLocaleString('id-ID')}. Catat dulu ${dir === 'receivable' ? 'baris Pinjamkan' : 'baris Pinjam'}, atau tambahkan ${what}nya di Uang, Rencana`);
    } else list[i] -= r.amount;
  }
  return { rows: out };
}

/** Jenis transaksi yang benar-benar tersimpan untuk tiap jenis baris impor. */
export const TX_KIND: Record<Kind, 'expense' | 'income' | 'transfer'> = {
  expense: 'expense', income: 'income', transfer: 'transfer', lend: 'expense', borrow: 'income', collect: 'income', repay: 'expense',
};

/** Pemisah CSV: titik koma (Excel berbahasa Indonesia) atau koma. Mendukung tanda kutip. */
export function parseCsv(textIn: string): unknown[][] {
  const src = textIn.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
