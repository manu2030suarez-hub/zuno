-- Saved Lives archive controls and reliable end notifications for viewers.
alter table public.zuno_live_streams add column if not exists is_archived boolean not null default false;
drop policy if exists "Authenticated users can view active ZUNO lives" on public.zuno_live_streams;
create policy "Authenticated users can view ZUNO live status" on public.zuno_live_streams for select to authenticated using (status = 'live' or status = 'ended');
drop policy if exists "Hosts can delete their own saved ZUNO lives" on public.zuno_live_streams;
create policy "Hosts can delete their own saved ZUNO lives" on public.zuno_live_streams for delete to authenticated using (host_id = auth.uid() and is_saved = true and status = 'ended');
grant delete on public.zuno_live_streams to authenticated;
