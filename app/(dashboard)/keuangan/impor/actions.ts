'use server';
// D-73: impor transaksi dari Excel atau CSV. Pratinjau dulu, lalu simpan sekaligus sebagai satu batch yang bisa dibatalkan.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { addDays, isHhmm, isIsoDate, todayIso, zonedParts, zonedToIso } from '@/lib/time';
import { isLoan, parseCsv, parseImport, MAX_IMPORT_ROWS, TX_KIND, type ParsedRow } from '@/lib/tx-import';
import { readXlsx } from '@/lib/tx-import-xlsx';

export type PreviewResult = { ok: true; fileName: string; rows: ParsedRow[] } | { ok: false; message: string };

const MAX_BYTES = 2 * 1024 * 1024;

export async function previewImport(form: FormData): Promise<PreviewResult> {
  await requireUser();
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return { ok: false, message: 'Pilih file dulu.' };
  if (file.size > MAX_BYTES) return { ok: false, message: 'File terlalu besar (maks 2 MB).' };
  const name = file.name.toLowerCase();
  let header: unknown[] = [];
  let rows: unknown[][] = [];
  try {
    if (name.endsWith('.csv') || file.type === 'text/csv') {
      const all = parseCsv(await file.text());
      header = all[0] ?? [];
      rows = all.slice(1);
    } else if (name.endsWith('.xlsx')) {
      ({ header, rows } = await readXlsx(await file.arrayBuffer()));
    } else {
      return { ok: false, message: 'Format belum didukung. Unggah .xlsx atau .csv (file .xls lama: simpan ulang sebagai .xlsx).' };
    }
  } catch (e) {
    console.error('[impor] gagal membaca file:', e);
    return { ok: false, message: 'File tidak bisa dibaca. Pastikan formatnya .xlsx atau .csv dan tidak dikunci kata sandi.' };
  }

  const db = await createClient();
  const today = todayIso();
  const [{ data: accounts }, { data: categories }, { data: debts }] = await Promise.all([
    db.from('accounts').select('id,name,aliases,type').eq('is_archived', false),
    db.from('categories').select('id,name,kind').eq('is_hidden', false),
    db.from('debts').select('direction,person,amount,paid_amount,occurred_on,created_at').order('occurred_on', { ascending: true, nullsFirst: true }).order('created_at'),
  ]);
  const lk = {
    accounts: accounts ?? [],
    categories: (categories ?? []) as { id: string; name: string; kind: 'expense' | 'income' }[],
    debts: (debts ?? []).map((d) => ({ direction: d.direction as 'receivable' | 'payable', person: d.person, remaining: d.amount - d.paid_amount })),
  };
  const first = parseImport(header, rows, lk, today);
  if (first.error) return { ok: false, message: first.error };
  if (!first.rows.length) return { ok: false, message: 'Tidak ada baris transaksi di file ini.' };

  // transaksi yang sudah ada di rentang tanggal file, untuk peringatan dobel
  const dates = first.rows.map((r) => r.date).filter((d): d is string => !!d).sort();
  let existing: { kind: string; amount: number; account_id: string; date: string }[] = [];
  if (dates.length) {
    const { data } = await db.from('transactions').select('kind,amount,account_id,occurred_at')
      .gte('occurred_at', zonedToIso(dates[0])).lt('occurred_at', zonedToIso(addDays(dates.at(-1)!, 1))).limit(5000);
    existing = (data ?? []).map((t) => ({ kind: t.kind, amount: t.amount, account_id: t.account_id, date: zonedParts(t.occurred_at).date }));
  }
  return { ok: true, fileName: file.name.slice(0, 120), rows: parseImport(header, rows, lk, today, existing).rows };
}

const rowSchema = z.object({
  line: z.number().int().positive(),
  date: z.string().refine(isIsoDate), time: z.string().refine(isHhmm),
  kind: z.enum(['expense', 'income', 'transfer', 'lend', 'borrow', 'collect', 'repay']), amount: z.number().int().positive().max(1e13),
  account_id: z.uuid(), to_account_id: z.uuid().nullable(), category_id: z.uuid().nullable(), note: z.string().max(500).nullable(),
  person: z.string().trim().max(80).nullable(),
}).refine((r) => (r.kind === 'transfer' ? !!r.to_account_id && r.to_account_id !== r.account_id : !r.to_account_id), 'Akun tujuan tidak valid.')
  .refine((r) => (isLoan(r.kind) ? !!r.person && !r.category_id : true), 'Pinjaman butuh nama orang dan tanpa kategori.');

export async function commitImport(input: { fileName: string; rows: unknown[] }): Promise<{ ok: true; count: number; batchId: string } | { ok: false; message: string }> {
  await requireUser();
  if (!Array.isArray(input.rows) || !input.rows.length) return { ok: false, message: 'Tidak ada baris yang dipilih.' };
  if (input.rows.length > MAX_IMPORT_ROWS) return { ok: false, message: `Maksimal ${MAX_IMPORT_ROWS} baris.` };
  const parsed = z.array(rowSchema).safeParse(input.rows);
  if (!parsed.success) return { ok: false, message: 'Ada baris yang tidak valid. Unggah ulang file lalu coba lagi.' };
  const rows = parsed.data;
  const db = await createClient();

  // pastikan semua akun dan kategori milik pengguna dan masih ada
  const accIds = [...new Set(rows.flatMap((r) => [r.account_id, r.to_account_id]).filter((x): x is string => !!x))];
  const catIds = [...new Set(rows.map((r) => r.category_id).filter((x): x is string => !!x))];
  const [{ data: acc }, { data: cats }] = await Promise.all([
    db.from('accounts').select('id').in('id', accIds),
    catIds.length ? db.from('categories').select('id,kind').in('id', catIds) : Promise.resolve({ data: [] as { id: string; kind: string }[] }),
  ]);
  if ((acc ?? []).length !== accIds.length) return { ok: false, message: 'Ada akun yang sudah tidak ada. Unggah ulang file.' };
  const catKind = new Map((cats ?? []).map((c) => [c.id, c.kind]));
  if (rows.some((r) => r.category_id && catKind.get(r.category_id) !== TX_KIND[r.kind])) return { ok: false, message: 'Ada kategori yang tidak cocok dengan jenisnya. Unggah ulang file.' };

  // satu fungsi database: transaksi biasa, pinjaman baru, dan pengembalian tersimpan semua atau tidak sama sekali
  const { data, error } = await db.rpc('import_transactions', { p_file_name: input.fileName, p_rows: rows });
  if (error || !data) {
    console.error('[impor] gagal menyimpan:', error?.message);
    const msg = error?.message?.startsWith('Baris') ? error.message : 'Gagal menyimpan transaksi. Tidak ada yang tersimpan, coba lagi.';
    return { ok: false, message: msg };
  }
  const batch = data as { batch_id: string; count: number };
  revalidatePath('/', 'layout');
  return { ok: true, count: batch.count, batchId: batch.batch_id };
}

/** Batalkan satu impor: semua transaksinya dihapus, saldo dan utang-piutang kembali seperti sebelum impor (D-74). */
export async function undoImport(batchId: string): Promise<{ ok: boolean; message: string }> {
  await requireUser();
  if (!z.uuid().safeParse(batchId).success) return { ok: false, message: 'Impor tidak valid.' };
  const db = await createClient();
  const { data: count, error } = await db.rpc('undo_import', { p_batch: batchId });
  if (error) return { ok: false, message: error.message.includes('sudah dibatalkan') ? 'Impor ini sudah dibatalkan.' : 'Gagal membatalkan impor.' };
  revalidatePath('/', 'layout');
  return { ok: true, message: `${count ?? 0} transaksi dihapus, saldo dan utang-piutang kembali seperti sebelum impor.` };
}
