-- Add optional, openly licensed music metadata to ZUNO public notes.
alter table public.zuno_notes
  add column if not exists music_id text,
  add column if not exists music_title text,
  add column if not exists music_artist text,
  add column if not exists music_url text,
  add column if not exists music_thumbnail text,
  add column if not exists music_license text,
  add column if not exists music_license_url text,
  add column if not exists music_attribution text,
  add column if not exists music_source text,
  add column if not exists music_foreign_landing_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.zuno_notes'::regclass
      and conname = 'zuno_notes_music_license_allowed'
  ) then
    alter table public.zuno_notes
      add constraint zuno_notes_music_license_allowed
      check (music_license is null or lower(music_license) in ('cc0','by','by-sa','pdm'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.zuno_notes'::regclass
      and conname = 'zuno_notes_music_url_https'
  ) then
    alter table public.zuno_notes
      add constraint zuno_notes_music_url_https
      check (music_url is null or music_url ~ '^https://');
  end if;
end $$;

create index if not exists zuno_notes_music_id_idx
  on public.zuno_notes(music_id)
  where music_id is not null;
