-- Fase 9b Tahap B (D-77): catat makan dan gizi.
-- foods: katalog pribadi, angka gizi per 100 g (minuman: per 100 mL dianggap 100 g).
-- meal_logs + meal_log_items: satu catatan makan berisi beberapa item. Angka gizi item adalah snapshot,
-- jadi mengubah katalog tidak mengubah riwayat. Kolom gizi boleh null = tidak diketahui (bukan nol).

create table public.foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  brand text check (brand is null or char_length(brand) between 1 and 80),
  serving_label text check (serving_label is null or char_length(serving_label) <= 60),
  serving_g numeric(7,1) not null check (serving_g > 0 and serving_g <= 5000),
  energy_kcal numeric(7,1) not null check (energy_kcal between 0 and 1000),
  protein_g numeric(6,1) check (protein_g between 0 and 100),
  fat_g numeric(6,1) check (fat_g between 0 and 100),
  carb_g numeric(6,1) check (carb_g between 0 and 100),
  fiber_g numeric(6,1) check (fiber_g between 0 and 100),
  sugar_g numeric(6,1) check (sugar_g between 0 and 100),
  sodium_mg numeric(7,1) check (sodium_mg between 0 and 40000),
  source text not null default 'manual' check (source in ('label', 'manual', 'ai_estimate', 'tkpi')),
  use_count int not null default 0 check (use_count >= 0),
  last_used_at timestamptz
);
create unique index foods_user_name_uq on public.foods (user_id, lower(name), lower(coalesce(brand, '')));

create table public.meal_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  eaten_at timestamptz not null default now(),
  meal_type text not null check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack', 'drink')),
  source text not null default 'manual' check (source in ('manual', 'agent', 'repeat', 'catalog', 'import')),
  note text check (note is null or char_length(note) <= 300)
);
create index meal_logs_user_eaten_idx on public.meal_logs (user_id, eaten_at desc);

create table public.meal_log_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  meal_log_id uuid not null references public.meal_logs on delete cascade,
  food_id uuid references public.foods on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  grams numeric(7,1) not null check (grams > 0 and grams <= 5000),
  energy_kcal numeric(7,1) not null check (energy_kcal >= 0),
  protein_g numeric(6,1) check (protein_g >= 0),
  fat_g numeric(6,1) check (fat_g >= 0),
  carb_g numeric(6,1) check (carb_g >= 0),
  fiber_g numeric(6,1) check (fiber_g >= 0),
  sugar_g numeric(6,1) check (sugar_g >= 0),
  sodium_mg numeric(7,1) check (sodium_mg >= 0),
  estimate boolean not null default false
);
create index meal_log_items_meal_idx on public.meal_log_items (meal_log_id);
create index meal_log_items_food_idx on public.meal_log_items (food_id) where food_id is not null;

do $$
declare t text;
begin
  foreach t in array array['foods', 'meal_logs', 'meal_log_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;

create trigger set_updated_at before update on public.foods
  for each row execute function public.set_updated_at();

-- item hanya boleh menempel ke catatan makan milik sendiri
create or replace function public.meal_log_items_same_owner()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (select 1 from public.meal_logs m where m.id = new.meal_log_id and m.user_id = new.user_id) then
    raise exception 'Catatan makan tidak ditemukan';
  end if;
  if new.food_id is not null and not exists (select 1 from public.foods f where f.id = new.food_id and f.user_id = new.user_id) then
    raise exception 'Makanan katalog tidak ditemukan';
  end if;
  return new;
end;
$$;
create trigger meal_log_items_same_owner before insert or update on public.meal_log_items
  for each row execute function public.meal_log_items_same_owner();

-- Pemulihan cadangan (D-70) ikut mengenali tabel baru. Isi fungsi sama dengan 0025, hanya daftar tabelnya bertambah.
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
    'nutrition_profiles', 'fasting_sessions', 'water_logs', 'foods', 'meal_logs', 'meal_log_items'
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
