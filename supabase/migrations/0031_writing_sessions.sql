-- Fase 10 Tahap B (D-84): sesi fokus menulis.
-- Satu sesi berjalan paling banyak satu (ended_at kosong). Saat sesi diakhiri, kata tambahan masuk ke jumlah kata bab
-- dan bab tersentuh, lewat pemicu supaya tidak ada jalur yang lupa memperbaruinya.

create table public.writing_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  project_id uuid references public.research_projects on delete set null,
  chapter_id uuid references public.thesis_chapters on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  planned_minutes int check (planned_minutes is null or planned_minutes between 5 and 240),
  words_added int check (words_added is null or words_added between 0 and 20000),
  note text check (note is null or char_length(note) <= 1000),
  check (ended_at is null or ended_at >= started_at)
);
create index writing_sessions_user_time_idx on public.writing_sessions (user_id, started_at desc);
create unique index writing_sessions_one_running_uq on public.writing_sessions (user_id) where ended_at is null;

alter table public.writing_sessions enable row level security;
create policy owner_all on public.writing_sessions for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.writing_sessions to authenticated;
grant all on public.writing_sessions to service_role;
revoke all on public.writing_sessions from anon;
create trigger set_updated_at before update on public.writing_sessions for each row execute function public.set_updated_at();

-- bab dan proyek harus milik sendiri
create or replace function public.writing_sessions_same_owner()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.chapter_id is not null and not exists (select 1 from public.thesis_chapters c where c.id = new.chapter_id and c.user_id = new.user_id) then
    raise exception 'Bab tidak ditemukan';
  end if;
  if new.project_id is not null and not exists (select 1 from public.research_projects p where p.id = new.project_id and p.user_id = new.user_id) then
    raise exception 'Proyek riset tidak ditemukan';
  end if;
  return new;
end;
$$;
create trigger writing_sessions_same_owner before insert or update of chapter_id, project_id on public.writing_sessions
  for each row execute function public.writing_sessions_same_owner();

-- mengakhiri sesi: kata tambahan masuk ke bab, bab tersentuh. Hanya sekali, saat ended_at berubah dari kosong
-- atau saat sesi dicatat langsung dalam keadaan selesai.
create or replace function public.writing_sessions_apply()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- baris pulihan cadangan (created_at lama) tidak dihitung ulang: jumlah kata babnya sudah ikut dipulihkan
  if new.ended_at is not null and new.chapter_id is not null
     and ((tg_op = 'INSERT' and new.created_at = now()) or (tg_op = 'UPDATE' and old.ended_at is null)) then
    update public.thesis_chapters
       set word_count = least(500000, word_count + coalesce(new.words_added, 0)), last_touched_at = now()
     where id = new.chapter_id;
  end if;
  return new;
end;
$$;
create trigger writing_sessions_apply after insert or update of ended_at on public.writing_sessions
  for each row execute function public.writing_sessions_apply();

-- Pemulihan cadangan (D-70) ikut mengenali tabel baru. Isi fungsi sama dengan 0030, hanya daftar tabelnya bertambah.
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
    'nutrition_profiles', 'fasting_sessions', 'water_logs', 'foods', 'meal_logs', 'meal_log_items', 'meal_plans', 'meal_plan_items',
    'thesis_chapters', 'thesis_sections', 'thesis_milestones', 'thesis_extras', 'writing_sessions'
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
