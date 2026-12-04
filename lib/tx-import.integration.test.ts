// Uji integrasi impor transaksi dan pinjam-meminjam (D-73, D-74) di Supabase lokal. Dilewati bila env tidak ada.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const URL = process.env.KOMPAS_IT_URL;
const ANON = process.env.KOMPAS_IT_ANON;
const SERVICE = process.env.KOMPAS_IT_SERVICE;
const run = !!(URL && ANON && SERVICE);

describe.skipIf(!run)('impor transaksi dan pinjaman', () => {
  let admin: SupabaseClient;
  let db: SupabaseClient;
  let userId = '';
  let bca = '';
  const balance = async () => (await db.from('accounts').select('balance').eq('id', bca).single()).data!.balance as number;
  const row = (line: number, kind: string, amount: number, date: string, person: string | null = null, note: string | null = null) =>
    ({ line, date, time: '12:00', kind, amount, account_id: bca, to_account_id: null, category_id: null, note, person });

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const email = `uji-impor-${Date.now()}@example.com`;
    const password = `Uji-${Math.random().toString(36).slice(2)}-Aa1!`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    db = createClient(URL!, ANON!, { auth: { persistSession: false } });
    await db.auth.signInWithPassword({ email, password });
    await db.rpc('bootstrap_user');
    bca = (await db.from('accounts').insert({ name: 'BCA', type: 'bank', opening_balance: 1_000_000 }).select('id').single()).data!.id;
  });
  afterAll(async () => { if (userId) await admin.auth.admin.deleteUser(userId); });

  it('pinjamkan lalu dikembalikan dalam satu impor: saldo kembali, piutang lunas, bukan pengeluaran atau pemasukan', async () => {
    // urutan di file terbalik: fungsi database mengurutkan menurut tanggal
    const { data, error } = await db.rpc('import_transactions', { p_file_name: 'uji.xlsx', p_rows: [
      row(3, 'collect', 325_900, '2026-12-02', 'Rizky', 'Reimburs'),
      row(2, 'lend', 325_900, '2026-12-01', 'Rizky', 'Nalangin lab'),
      row(4, 'expense', 20_000, '2026-12-02'),
    ] });
    expect(error).toBeNull();
    expect(data).toMatchObject({ count: 3 });
    expect(await balance()).toBe(980_000);
    const { data: debt } = await db.from('debts').select('direction,person,amount,paid_amount').single();
    expect(debt).toEqual({ direction: 'receivable', person: 'Rizky', amount: 325_900, paid_amount: 325_900 });
    const { data: b } = await db.from('import_batches').select('row_count,total_expense,total_income').eq('id', data.batch_id).single();
    expect(b).toEqual({ row_count: 3, total_expense: 20_000, total_income: 0 });
    const { count } = await db.from('transactions').select('id', { count: 'exact', head: true }).not('debt_id', 'is', null);
    expect(count).toBe(2);
  });

  it('pengembalian untuk piutang lama, lalu batal impor mengembalikan sisa piutang', async () => {
    const { data: d } = await db.from('debts').insert({ direction: 'receivable', person: 'Sari', amount: 100_000, paid_amount: 0 }).select('id').single();
    const before = await balance();
    const { data } = await db.rpc('import_transactions', { p_file_name: 'b.csv', p_rows: [row(2, 'collect', 60_000, '2026-12-03', 'sari')] });
    expect(await balance()).toBe(before + 60_000);
    expect((await db.from('debts').select('paid_amount').eq('id', d!.id).single()).data!.paid_amount).toBe(60_000);
    const { data: n, error } = await db.rpc('undo_import', { p_batch: data.batch_id });
    expect(error).toBeNull();
    expect(n).toBe(1);
    expect(await balance()).toBe(before);
    expect((await db.from('debts').select('paid_amount').eq('id', d!.id).single()).data!.paid_amount).toBe(0);
    const again = await db.rpc('undo_import', { p_batch: data.batch_id });
    expect(again.error?.message).toContain('sudah dibatalkan');
  });

  it('batal impor menghapus utang yang dibuat impor itu', async () => {
    const before = await balance();
    const { data } = await db.rpc('import_transactions', { p_file_name: 'c.xlsx', p_rows: [row(2, 'borrow', 500_000, '2026-12-03', 'Budi')] });
    expect(await balance()).toBe(before + 500_000);
    await db.rpc('undo_import', { p_batch: data.batch_id });
    expect(await balance()).toBe(before);
    expect((await db.from('debts').select('id').eq('person', 'Budi')).data).toEqual([]);
  });

  it('pengembalian tanpa piutang membatalkan seluruh impor', async () => {
    const before = await balance();
    const { count: batches } = await db.from('import_batches').select('id', { count: 'exact', head: true });
    const { error } = await db.rpc('import_transactions', { p_file_name: 'd.xlsx', p_rows: [row(2, 'expense', 10_000, '2026-12-03'), row(3, 'collect', 5_000, '2026-12-03', 'Tidak Ada')] });
    expect(error?.message).toContain('Baris 3: tidak ada piutang atas nama Tidak Ada');
    expect(await balance()).toBe(before);
    const { count: after } = await db.from('import_batches').select('id', { count: 'exact', head: true });
    expect(after).toBe(batches);
  });
});
