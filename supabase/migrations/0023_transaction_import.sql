-- Impor transaksi dari Excel atau CSV (D-73). Satu unggahan = satu batch, supaya bisa dibatalkan sekaligus.

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  file_name text,
  row_count int not null default 0,
  total_expense bigint not null default 0,
  total_income bigint not null default 0,
  undone_at timestamptz
);

alter table public.import_batches enable row level security;
create policy owner_all on public.import_batches for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create trigger set_updated_at before update on public.import_batches for each row execute function public.set_updated_at();
revoke all on public.import_batches from anon;

alter table public.transactions add column if not exists import_batch_id uuid references public.import_batches on delete set null;
create index if not exists transactions_import_batch_idx on public.transactions (import_batch_id) where import_batch_id is not null;
