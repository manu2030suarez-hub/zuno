-- Saved ZUNO Lives and private recordings.
alter table public.zuno_live_streams
  add column if not exists is_saved boolean not null default false,
  add column if not exists recording_path text;

drop policy if exists "Authenticated users can read live interactions" on public.zuno_live_interactions;
create policy "Authenticated users can read live interactions"
  on public.zuno_live_interactions for select to authenticated using (
    exists (
      select 1 from public.zuno_live_streams s
      where s.id = stream_id
        and (s.status = 'live' or (s.host_id = auth.uid() and s.is_saved = true))
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('zuno-live-recordings', 'zuno-live-recordings', false, 2147483648, array['video/webm','video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can upload their own live recordings" on storage.objects;
create policy "Users can upload their own live recordings"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'zuno-live-recordings' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users can read their own live recordings" on storage.objects;
create policy "Users can read their own live recordings"
  on storage.objects for select to authenticated
  using (bucket_id = 'zuno-live-recordings' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users can replace their own live recordings" on storage.objects;
create policy "Users can replace their own live recordings"
  on storage.objects for update to authenticated
  using (bucket_id = 'zuno-live-recordings' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'zuno-live-recordings' and (storage.foldername(name))[1] = auth.uid()::text);

grant select, insert, update on public.zuno_live_streams to authenticated;
