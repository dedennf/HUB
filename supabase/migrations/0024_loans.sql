-- Pinjam-meminjam (D-74): transaksi yang tertaut ke utang atau piutang (debt_id) tetap menggeser saldo akun
-- lewat pemicu saldo yang sudah ada, tetapi tidak dihitung sebagai pengeluaran, pemasukan, atau budget.

alter table public.transactions add column if not exists debt_id uuid references public.debts on delete set null;
create index if not exists transactions_debt_idx on public.transactions (debt_id) where debt_id is not null;
alter table public.debts add column if not exists import_batch_id uuid references public.import_batches on delete set null;

/*
 * Impor transaksi sekaligus dalam satu transaksi database (D-73, D-74). Baris diproses urut tanggal, jam,
 * lalu urutan di file, supaya pinjaman yang dicatat lebih dulu bisa dilunasi baris sesudahnya.
 * Jenis: expense, income, transfer, lend (meminjamkan), borrow (meminjam), collect (terima pengembalian), repay (bayar utang).
 * Berjalan sebagai pengguna (SECURITY INVOKER), jadi tetap tunduk pada RLS.
 */
create or replace function public.import_transactions(p_file_name text, p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_batch uuid;
  r jsonb;
  v_line int;
  v_kind text;
  v_amount bigint;
  v_at timestamptz;
  v_person text;
  v_note text;
  v_debt uuid;
  v_dir text;
  v_count int := 0;
  v_exp bigint := 0;
  v_inc bigint := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Tidak ada baris untuk diimpor.';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'Maksimal 500 baris sekali impor.';
  end if;

  insert into import_batches (file_name) values (left(coalesce(p_file_name, 'Impor'), 120)) returning id into v_batch;

  for r, v_line in
    select e.value, e.ord::int from jsonb_array_elements(p_rows) with ordinality as e(value, ord)
    order by e.value->>'date', e.value->>'time', e.ord
  loop
    v_kind := r->>'kind';
    v_amount := (r->>'amount')::bigint;
    v_at := ((r->>'date') || ' ' || (r->>'time'))::timestamp at time zone 'Asia/Jakarta';
    v_person := nullif(btrim(coalesce(r->>'person', '')), '');
    v_note := nullif(r->>'note', '');

    if v_kind in ('expense', 'income', 'transfer') then
      insert into transactions (kind, amount, account_id, to_account_id, category_id, note, occurred_at, source, import_batch_id)
      values (v_kind, v_amount, (r->>'account_id')::uuid, nullif(r->>'to_account_id', '')::uuid, nullif(r->>'category_id', '')::uuid,
              v_note, v_at, 'import', v_batch);
      if v_kind = 'expense' then v_exp := v_exp + v_amount; elsif v_kind = 'income' then v_inc := v_inc + v_amount; end if;

    elsif v_kind in ('lend', 'borrow') then
      if v_person is null then raise exception 'Baris %: pinjaman butuh nama orang.', r->>'line'; end if;
      insert into debts (direction, person, amount, paid_amount, occurred_on, note, import_batch_id)
      values (case v_kind when 'lend' then 'receivable' else 'payable' end, v_person, v_amount, 0, (r->>'date')::date, v_note, v_batch)
      returning id into v_debt;
      insert into transactions (kind, amount, account_id, note, occurred_at, source, import_batch_id, debt_id)
      values (case v_kind when 'lend' then 'expense' else 'income' end, v_amount, (r->>'account_id')::uuid,
              coalesce(v_note, case v_kind when 'lend' then 'Pinjamkan ke ' else 'Pinjam dari ' end || v_person),
              v_at, 'import', v_batch, v_debt);

    elsif v_kind in ('collect', 'repay') then
      if v_person is null then raise exception 'Baris %: pengembalian butuh nama orang.', r->>'line'; end if;
      v_dir := case v_kind when 'collect' then 'receivable' else 'payable' end;
      select id into v_debt from debts
      where direction = v_dir and lower(btrim(person)) = lower(v_person) and amount - paid_amount >= v_amount
      order by occurred_on nulls first, created_at
      limit 1
      for update;
      if v_debt is null then
        raise exception 'Baris %: tidak ada % atas nama % dengan sisa minimal %.', r->>'line',
          case v_dir when 'receivable' then 'piutang' else 'utang' end, v_person, v_amount;
      end if;
      update debts set paid_amount = paid_amount + v_amount where id = v_debt;
      insert into transactions (kind, amount, account_id, note, occurred_at, source, import_batch_id, debt_id)
      values (case v_kind when 'collect' then 'income' else 'expense' end, v_amount, (r->>'account_id')::uuid,
              coalesce(v_note, case v_kind when 'collect' then 'Terima pengembalian dari ' else 'Bayar utang ke ' end || v_person),
              v_at, 'import', v_batch, v_debt);
    else
      raise exception 'Baris %: jenis % tidak dikenal.', r->>'line', v_kind;
    end if;
    v_count := v_count + 1;
  end loop;

  update import_batches set row_count = v_count, total_expense = v_exp, total_income = v_inc where id = v_batch;
  return jsonb_build_object('batch_id', v_batch, 'count', v_count);
end;
$$;

/*
 * Batalkan satu impor: cicilan yang dibayarkan ke utang atau piutang lama dikembalikan, semua transaksi batch dihapus
 * (pemicu saldo mengembalikan saldo akun), lalu utang atau piutang yang dibuat batch itu dihapus.
 */
create or replace function public.undo_import(p_batch uuid)
returns int
language plpgsql
security invoker
set search_path = public
as $$
declare
  n int;
begin
  if not exists (select 1 from import_batches where id = p_batch and undone_at is null) then
    raise exception 'Impor tidak ditemukan atau sudah dibatalkan.';
  end if;
  update debts d set paid_amount = greatest(0, d.paid_amount - s.total)
  from (
    select t.debt_id, sum(t.amount) as total
    from transactions t join debts dd on dd.id = t.debt_id
    where t.import_batch_id = p_batch
      and dd.import_batch_id is distinct from p_batch
      and ((dd.direction = 'receivable' and t.kind = 'income') or (dd.direction = 'payable' and t.kind = 'expense'))
    group by t.debt_id
  ) s
  where d.id = s.debt_id;
  delete from transactions where import_batch_id = p_batch;
  get diagnostics n = row_count;
  delete from debts where import_batch_id = p_batch;
  update import_batches set undone_at = now() where id = p_batch;
  return n;
end;
$$;

grant execute on function public.import_transactions(text, jsonb) to authenticated;
grant execute on function public.undo_import(uuid) to authenticated;
