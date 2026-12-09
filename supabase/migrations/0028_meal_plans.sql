-- Fase 9b Tahap D (D-79): rencana makan harian yang disusun mesin rencana tanpa Gemini.
-- meal_plans: satu rencana per tanggal. meal_plan_items: satu slot makan berisi snapshot item (nama, gram,
-- gizi) dari kandidat, sehingga mengubah katalog atau menghapus catatan lama tidak mengubah rencana.

alter table public.nutrition_profiles
  add column daily_food_budget int check (daily_food_budget is null or daily_food_budget between 1000 and 1000000),
  add column avoid text[] not null default '{}',
  add column remind_meals boolean not null default true;

create table public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  plan_date date not null,
  status text not null default 'proposed' check (status in ('proposed', 'accepted')),
  energy_target numeric(7,1),
  budget int check (budget is null or budget >= 0),
  notes text[] not null default '{}'
);
create unique index meal_plans_user_date_uq on public.meal_plans (user_id, plan_date);

create table public.meal_plan_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  meal_plan_id uuid not null references public.meal_plans on delete cascade,
  slot_time time not null,
  meal_type text not null check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack', 'drink')),
  label text not null check (char_length(label) between 1 and 200),
  -- kunci kandidat dari mesin rencana (nama item terurut), untuk variasi antarhari dan tombol Ganti
  candidate_key text not null check (char_length(candidate_key) between 1 and 500),
  place text check (place is null or char_length(place) <= 80),
  -- [{name, grams, food_id, energy_kcal, protein_g, ...}] snapshot dari kandidat
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 15),
  est_price int check (est_price is null or est_price >= 0),
  account_id uuid references public.accounts on delete set null,
  energy_kcal numeric(7,1) not null check (energy_kcal >= 0),
  protein_g numeric(6,1),
  sugar_g numeric(6,1),
  done_meal_log_id uuid references public.meal_logs on delete set null
);
create index meal_plan_items_plan_idx on public.meal_plan_items (meal_plan_id, slot_time);

do $$
declare t text;
begin
  foreach t in array array['meal_plans', 'meal_plan_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;

-- slot hanya boleh menempel ke rencana milik sendiri
create or replace function public.meal_plan_items_same_owner()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (select 1 from public.meal_plans p where p.id = new.meal_plan_id and p.user_id = new.user_id) then
    raise exception 'Rencana makan tidak ditemukan';
  end if;
  return new;
end;
$$;
create trigger meal_plan_items_same_owner before insert or update of meal_plan_id on public.meal_plan_items
  for each row execute function public.meal_plan_items_same_owner();

-- Pemulihan cadangan (D-70) ikut mengenali tabel baru. Isi fungsi sama dengan 0026, hanya daftar tabelnya bertambah.
create or replace function public.restore_kompas_backup(payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  ordered text[] := array[
    'accounts', 'categories', 'semesters', 'courses', 'course_schedules', 'materials',
    'tasks', 'task_work_slots', 'holidays',
    'research_projects', 'research_needs', 'research_targets', 'research_ideas', 'readings', 'supervisions',
    'events', 'transactions', 'investments', 'bills', 'savings_goals', 'debts', 'sinking_funds',
    'settings', 'agent_memory', 'automations',
    'vocab', 'vocab_reviews', 'writing_submissions', 'mistake_patterns', 'practice_sessions',
    'nutrition_profiles', 'fasting_sessions', 'water_logs', 'foods', 'meal_logs', 'meal_log_items', 'meal_plans', 'meal_plan_items'
  ];
  t text;
  rows jsonb;
  cols text;
  n int;
  result jsonb := '{}';
begin
  if auth.uid() is null then
    raise exception 'Harus login';
  end if;

  for t in select jsonb_object_keys(coalesce(payload -> 'tables', '{}')) loop
    if not t = any(ordered) then
      raise exception 'Tabel % tidak boleh dipulihkan', t;
    end if;
  end loop;

  foreach t in array ordered loop
    rows := payload -> 'tables' -> t;
    if rows is null or jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) = 0 then
      continue;
    end if;
    -- hanya kolom yang ada di tabel sekarang (cadangan bisa dari versi skema lain), tanpa kolom terhitung dan pemilik
    select string_agg(quote_ident(c.column_name), ', ' order by c.column_name)
      into cols
      from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = t
        and c.is_generated = 'NEVER'
        and c.column_name not in ('user_id', 'updated_at')
        and exists (select 1 from jsonb_array_elements(rows) r where r ? c.column_name);
    if cols is null then
      continue;
    end if;
    execute format(
      'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1) on conflict do nothing',
      t, cols, cols, t
    ) using rows;
    get diagnostics n = row_count;
    result := result || jsonb_build_object(t, n);
  end loop;

  -- data lama yang dipulihkan bukan peristiwa baru: jangan memicu saran slot, peringatan budget, atau deteksi janggal
  delete from public.automation_events where user_id = auth.uid() and created_at = now();

  return result;
end;
$$;

revoke execute on function public.restore_kompas_backup(jsonb) from anon, public;
grant execute on function public.restore_kompas_backup(jsonb) to authenticated;
