'use server';
// D-73: impor transaksi dari Excel atau CSV. Pratinjau dulu, lalu simpan sekaligus sebagai satu batch yang bisa dibatalkan.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { addDays, isHhmm, isIsoDate, todayIso, zonedParts, zonedToIso } from '@/lib/time';
import { parseCsv, parseImport, MAX_IMPORT_ROWS, type ParsedRow } from '@/lib/tx-import';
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
  const [{ data: accounts }, { data: categories }] = await Promise.all([
    db.from('accounts').select('id,name,aliases,type').eq('is_archived', false),
    db.from('categories').select('id,name,kind').eq('is_hidden', false),
  ]);
  const lk = { accounts: accounts ?? [], categories: (categories ?? []) as { id: string; name: string; kind: 'expense' | 'income' }[] };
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
  date: z.string().refine(isIsoDate), time: z.string().refine(isHhmm),
  kind: z.enum(['expense', 'income', 'transfer']), amount: z.number().int().positive().max(1e13),
  account_id: z.uuid(), to_account_id: z.uuid().nullable(), category_id: z.uuid().nullable(), note: z.string().max(500).nullable(),
}).refine((r) => (r.kind === 'transfer' ? !!r.to_account_id && r.to_account_id !== r.account_id : !r.to_account_id), 'Akun tujuan tidak valid.');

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
  if (rows.some((r) => r.category_id && catKind.get(r.category_id) !== r.kind)) return { ok: false, message: 'Ada kategori yang tidak cocok dengan jenisnya. Unggah ulang file.' };

  const sum = (k: string) => rows.filter((r) => r.kind === k).reduce((n, r) => n + r.amount, 0);
  const { data: batch, error: bErr } = await db.from('import_batches')
    .insert({ file_name: input.fileName.slice(0, 120), row_count: rows.length, total_expense: sum('expense'), total_income: sum('income') })
    .select('id').single();
  if (bErr || !batch) return { ok: false, message: 'Gagal memulai impor.' };
  // satu perintah insert: semua baris tersimpan, atau tidak sama sekali
  const { error } = await db.from('transactions').insert(rows.map((r) => ({
    kind: r.kind, amount: r.amount, account_id: r.account_id, to_account_id: r.to_account_id, category_id: r.category_id,
    note: r.note, occurred_at: zonedToIso(r.date, r.time), source: 'import', import_batch_id: batch.id,
  })));
  if (error) {
    await db.from('import_batches').delete().eq('id', batch.id);
    console.error('[impor] gagal menyimpan:', error.message);
    return { ok: false, message: 'Gagal menyimpan transaksi. Tidak ada yang tersimpan, coba lagi.' };
  }
  revalidatePath('/', 'layout');
  return { ok: true, count: rows.length, batchId: batch.id };
}

/** Batalkan satu impor: semua transaksinya dihapus dan saldo kembali seperti sebelum impor. */
export async function undoImport(batchId: string): Promise<{ ok: boolean; message: string }> {
  await requireUser();
  if (!z.uuid().safeParse(batchId).success) return { ok: false, message: 'Impor tidak valid.' };
  const db = await createClient();
  const { data: b } = await db.from('import_batches').select('id,undone_at').eq('id', batchId).maybeSingle();
  if (!b) return { ok: false, message: 'Impor tidak ditemukan.' };
  if (b.undone_at) return { ok: false, message: 'Impor ini sudah dibatalkan.' };
  const { error, count } = await db.from('transactions').delete({ count: 'exact' }).eq('import_batch_id', batchId);
  if (error) return { ok: false, message: 'Gagal membatalkan impor.' };
  await db.from('import_batches').update({ undone_at: new Date().toISOString() }).eq('id', batchId);
  revalidatePath('/', 'layout');
  return { ok: true, message: `${count ?? 0} transaksi dihapus, saldo kembali seperti sebelum impor.` };
}
