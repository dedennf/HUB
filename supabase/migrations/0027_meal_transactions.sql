-- Fase 9b Tahap C (D-78): satu catatan makan bisa menunjuk transaksi pembeliannya.
-- Hapus transaksi tidak menghapus catatan makan (set null). Satu transaksi boleh dipakai beberapa
-- catatan makan, mis. satu pesanan antar untuk makan siang dan camilan.

alter table public.meal_logs
  add column transaction_id uuid references public.transactions on delete set null;
create index meal_logs_transaction_idx on public.meal_logs (transaction_id) where transaction_id is not null;

-- transaksi yang ditautkan harus milik sendiri dan berupa pengeluaran
create or replace function public.meal_logs_transaction_check()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.transaction_id is not null and not exists (
    select 1 from public.transactions t where t.id = new.transaction_id and t.user_id = new.user_id and t.kind = 'expense'
  ) then
    raise exception 'Transaksi pengeluaran tidak ditemukan';
  end if;
  return new;
end;
$$;
create trigger meal_logs_transaction_check before insert or update of transaction_id on public.meal_logs
  for each row execute function public.meal_logs_transaction_check();
