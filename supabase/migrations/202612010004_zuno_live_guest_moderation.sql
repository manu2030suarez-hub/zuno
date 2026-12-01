-- ZUNO Live: host moderation controls for accepted co-hosts.
alter table public.zuno_live_guest_invites
  add column if not exists host_muted boolean not null default false;

drop policy if exists "Live hosts can moderate active cohosts" on public.zuno_live_guest_invites;
create policy "Live hosts can moderate active cohosts"
  on public.zuno_live_guest_invites
  for update to authenticated
  using (host_id = auth.uid() and status = 'accepted')
  with check (
    host_id = auth.uid()
    and status in ('accepted','cancelled')
  );

grant select, update on public.zuno_live_guest_invites to authenticated;
