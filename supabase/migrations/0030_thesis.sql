-- Fase 10 Tahap A (D-83): Ruang Skripsi. Kerangka bab dan subbab, peta jalan menuju sidang, dan daftar periksa bagian pelengkap.
-- Semua menempel ke research_projects (proyek skripsi). Templat TA SPIG UPI dipasang dari aplikasi sebagai baris biasa,
-- jadi bisa diubah, dihapus, atau ditambah. Sesi menulis (writing_sessions) menyusul di Tahap B.

create table public.thesis_chapters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  project_id uuid not null references public.research_projects on delete cascade,
  number int not null check (number between 1 and 20),
  title text not null check (char_length(title) between 1 and 160),
  status text not null default 'not_started'
    check (status in ('not_started', 'drafting', 'review', 'revising', 'approved')),
  word_target int check (word_target is null or word_target between 1 and 200000),
  word_count int not null default 0 check (word_count between 0 and 500000),
  last_touched_at timestamptz,
  note text check (note is null or char_length(note) <= 4000)
);
create unique index thesis_chapters_project_number_uq on public.thesis_chapters (project_id, number);

create table public.thesis_sections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  chapter_id uuid not null references public.thesis_chapters on delete cascade,
  number text check (number is null or char_length(number) <= 12),   -- "1.1", kosong untuk subbab bebas
  title text not null check (char_length(title) between 1 and 200),
  status text not null default 'not_started'
    check (status in ('not_started', 'drafting', 'review', 'revising', 'approved')),
  sort int not null default 0,
  note text check (note is null or char_length(note) <= 4000)
);
create index thesis_sections_chapter_idx on public.thesis_sections (chapter_id, sort);

create table public.thesis_milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  project_id uuid not null references public.research_projects on delete cascade,
  kind text not null check (kind in ('proposal', 'seminar_proposal', 'ethics_permit', 'fieldwork', 'analysis', 'seminar_result', 'defense', 'revision', 'other')),
  title text not null check (char_length(title) between 1 and 160),
  due_date date,
  done_at timestamptz,
  sort int not null default 0,
  note text check (note is null or char_length(note) <= 2000)
);
create index thesis_milestones_project_idx on public.thesis_milestones (project_id, sort);

-- bagian pelengkap (abstrak, kata pengantar, daftar pustaka, lampiran, CV, surat bebas plagiat) sebagai daftar periksa
create table public.thesis_extras (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  project_id uuid not null references public.research_projects on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  done_at timestamptz,
  sort int not null default 0
);
create index thesis_extras_project_idx on public.thesis_extras (project_id, sort);

do $$
declare t text;
begin
  foreach t in array array['thesis_chapters', 'thesis_sections', 'thesis_milestones', 'thesis_extras'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end;
$$;

-- induk harus milik pengguna yang sama (RLS hanya memeriksa user_id baris itu sendiri)
create or replace function public.thesis_same_owner()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_table_name = 'thesis_sections' then
    if not exists (select 1 from public.thesis_chapters c where c.id = new.chapter_id and c.user_id = new.user_id) then
      raise exception 'Bab tidak ditemukan';
    end if;
  elsif not exists (select 1 from public.research_projects p where p.id = new.project_id and p.user_id = new.user_id) then
    raise exception 'Proyek riset tidak ditemukan';
  end if;
  return new;
end;
$$;
create trigger thesis_chapters_same_owner before insert or update of project_id on public.thesis_chapters
  for each row execute function public.thesis_same_owner();
create trigger thesis_sections_same_owner before insert or update of chapter_id on public.thesis_sections
  for each row execute function public.thesis_same_owner();
create trigger thesis_milestones_same_owner before insert or update of project_id on public.thesis_milestones
  for each row execute function public.thesis_same_owner();
create trigger thesis_extras_same_owner before insert or update of project_id on public.thesis_extras
  for each row execute function public.thesis_same_owner();

-- "terakhir disentuh": mengubah bab atau subbabnya menyentuh bab itu
create or replace function public.thesis_touch_chapter()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_table_name = 'thesis_chapters' then
    if new.status is distinct from old.status or new.word_count is distinct from old.word_count or new.title is distinct from old.title or new.note is distinct from old.note then
      new.last_touched_at := now();
    end if;
    return new;
  end if;
  update public.thesis_chapters set last_touched_at = now() where id = coalesce(new.chapter_id, old.chapter_id);
  return coalesce(new, old);
end;
$$;
create trigger thesis_chapters_touch before update on public.thesis_chapters
  for each row execute function public.thesis_touch_chapter();
create trigger thesis_sections_touch after insert or update or delete on public.thesis_sections
  for each row execute function public.thesis_touch_chapter();

-- Pemulihan cadangan (D-70) ikut mengenali tabel baru. Isi fungsi sama dengan 0028, hanya daftar tabelnya bertambah.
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
    'thesis_chapters', 'thesis_sections', 'thesis_milestones', 'thesis_extras'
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
