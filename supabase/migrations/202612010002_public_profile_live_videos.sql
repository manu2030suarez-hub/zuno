-- Public visibility controls for saved ZUNO Live recordings.
alter table public.zuno_live_streams
  add column if not exists is_public boolean not null default false,
  add column if not exists thumbnail_path text;

update storage.buckets
set allowed_mime_types = array['video/webm','video/mp4','image/jpeg']
where id = 'zuno-live-recordings';

drop policy if exists "Users can read their own live recordings" on storage.objects;
create policy "Users can read own or public ZUNO live recordings"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'zuno-live-recordings'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1
        from public.zuno_live_streams s
        where (s.recording_path = name or s.thumbnail_path = name)
          and s.status = 'ended'
          and s.is_saved = true
          and s.is_public = true
          and s.is_archived = false
      )
    )
  );

grant select, update on public.zuno_live_streams to authenticated;


-- By default, a saved recording is visible on its owner's profile unless they hide it.
alter table public.zuno_live_streams alter column is_public set default true;
