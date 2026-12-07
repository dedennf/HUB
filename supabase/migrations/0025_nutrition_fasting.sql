-- Modul Makan & Puasa, Tahap A (docs/KONSEP-MAKAN.md, D-76): profil makan, sesi puasa, catatan air minum,
-- dan tombol aksi pada notifikasi push. Tahap B (catatan gizi) menyusul di migrasi terpisah.

create table public.nutrition_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  sex text check (sex in ('male', 'female')),
  birth_date date,
  height_cm numeric(5,1) check (height_cm between 100 and 250),
  weight_kg numeric(5,1) check (weight_kg between 25 and 300),
  goal text not null default 'maintain' check (goal in ('maintain', 'lose_slow')),
  -- target air harian (mL). Kosong = dari AKG 2019 bila kelompok umurnya tersedia.
  target_water_ml int check (target_water_ml between 500 and 6000),
  fasting_enabled boolean not null default false,
  fasting_protocol text not null default '16_8' check (fasting_protocol in ('16_8', '14_10', '18_6', 'custom')),
  eat_start time not null default '12:00',
  eat_end time not null default '20:00',
  safety_ack_at timestamptz,
  remind_window_open boolean not null default true,
  remind_window_close boolean not null default true,
  remind_water boolean not null default true,
  water_interval_min int not null default 120 check (water_interval_min in (60, 120, 180)),
  water_start time not null default '07:00',
  water_end time not null default '22:00',
  constraint nutrition_profiles_window check (eat_start <> eat_end),
  constraint nutrition_profiles_water_range check (water_start < water_end)
);

create table public.fasting_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  started_at timestamptz not null,
  ended_at timestamptz,
  target_hours numeric(4,1) not null check (target_hours between 1 and 72),
  started_by text not null default 'manual' check (started_by in ('manual', 'schedule', 'agent')),
  ended_by text check (ended_by in ('manual', 'meal', 'schedule', 'agent', 'push')),
  constraint fasting_sessions_order check (ended_at is null or ended_at > started_at),
  constraint fasting_sessions_end_reason check ((ended_at is null) = (ended_by is null))
);
create index fasting_sessions_user_started_idx on public.fasting_sessions (user_id, started_at desc);
-- paling banyak satu sesi puasa terbuka per pengguna
create unique index fasting_sessions_one_open_uq on public.fasting_sessions (user_id) where ended_at is null;

create table public.water_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  drank_at timestamptz not null default now(),
  ml int not null check (ml between 10 and 3000),
  source text not null default 'manual' check (source in ('manual', 'push', 'agent', 'import'))
);
create index water_logs_user_drank_idx on public.water_logs (user_id, drank_at desc);

do $$
declare t text;
begin
  foreach t in array array['nutrition_profiles', 'fasting_sessions', 'water_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;

create trigger set_updated_at before update on public.nutrition_profiles
  for each row execute function public.set_updated_at();

-- Notifikasi: kategori makan dan tombol aksi push (mis. "+250 mL"). Tombol hanya muncul di browser yang mendukung.
alter table public.notifications add column if not exists actions jsonb;
alter table public.notifications drop constraint if exists notifications_category_check;
alter table public.notifications add constraint notifications_category_check
  check (category in ('briefing', 'recap', 'deadline', 'task', 'bill', 'budget', 'anomaly', 'english', 'research', 'automation', 'nutrition'));

-- Pemulihan cadangan (D-70) ikut mengenali tabel baru. Isi fungsi sama dengan 0022, hanya daftar tabelnya bertambah.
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
    'nutrition_profiles', 'fasting_sessions', 'water_logs'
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
