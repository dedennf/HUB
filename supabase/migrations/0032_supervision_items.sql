-- Fase 10 Tahap C (D-85): poin revisi bimbingan sebagai butir yang tertaut ke tugas dan bab, dan literatur per bab.
-- action_items: [{ text, task_id, chapter_id }]. Status selesai dibaca dari tugasnya, tidak disalin.

alter table public.supervisions
  add column action_items jsonb not null default '[]'
    check (jsonb_typeof(action_items) = 'array' and jsonb_array_length(action_items) <= 50);

alter table public.readings
  add column linked_chapter_ids uuid[] not null default '{}';

create index readings_linked_chapters_idx on public.readings using gin (linked_chapter_ids);
