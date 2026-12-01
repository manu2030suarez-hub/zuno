-- ZUNO Live: secure invitations for co-host participation.
alter table public.notifications drop constraint if exists notifications_notification_type_check;
alter table public.notifications add constraint notifications_notification_type_check
  check (notification_type in ('message','connection_request','favorite','live_invite'));
create table if not exists public.zuno_live_guest_invites (
  id uuid primary key default gen_random_uuid(),
  stream_id uuid not null references public.zuno_live_streams(id) on delete cascade,
  host_id uuid not null references public.profiles(id) on delete cascade,
  guest_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','rejected','cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint zuno_live_guest_invites_not_self check (host_id <> guest_id)
);
create index if not exists zuno_live_guest_invites_guest_status_idx
  on public.zuno_live_guest_invites(guest_id,status,created_at desc);
create index if not exists zuno_live_guest_invites_stream_status_idx
  on public.zuno_live_guest_invites(stream_id,status);

alter table public.zuno_live_guest_invites enable row level security;
drop policy if exists "Live hosts and invited guests can read invitations" on public.zuno_live_guest_invites;
create policy "Live hosts and invited guests can read invitations"
  on public.zuno_live_guest_invites for select to authenticated
  using (host_id = auth.uid() or guest_id = auth.uid());
drop policy if exists "Live hosts can invite guests" on public.zuno_live_guest_invites;
create policy "Live hosts can invite guests"
  on public.zuno_live_guest_invites for insert to authenticated
  with check (
    host_id = auth.uid()
    and status = 'pending'
    and exists (select 1 from public.zuno_live_streams s where s.id = stream_id and s.host_id = auth.uid() and s.status = 'live')
  );
drop policy if exists "Invited guests can respond" on public.zuno_live_guest_invites;
create policy "Invited guests can respond"
  on public.zuno_live_guest_invites for update to authenticated
  using (guest_id = auth.uid() and status = 'pending')
  with check (guest_id = auth.uid() and status in ('accepted','rejected'));
drop policy if exists "Hosts can cancel guest invitations" on public.zuno_live_guest_invites;
create policy "Hosts can cancel guest invitations"
  on public.zuno_live_guest_invites for update to authenticated
  using (host_id = auth.uid() and status = 'pending')
  with check (host_id = auth.uid() and status = 'cancelled');
grant select,insert,update on public.zuno_live_guest_invites to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='zuno_live_guest_invites'
  ) then
    alter publication supabase_realtime add table public.zuno_live_guest_invites;
  end if;
end $$;

-- A dedicated notification makes the invitation visible even when the recipient is outside Lives.
create or replace function public.notify_zuno_live_guest_invite()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications(recipient_id,actor_id,notification_type,entity_id,title,body,metadata)
  values (
    new.guest_id,new.host_id,'live_invite',new.id,'Invitación a un Live',
    'te invitó a participar en su Live con cámara y micrófono',
    jsonb_build_object('stream_id',new.stream_id,'invite_id',new.id)
  );
  return new;
end;
$$;
drop trigger if exists zuno_live_guest_invite_notification on public.zuno_live_guest_invites;
create trigger zuno_live_guest_invite_notification
  after insert on public.zuno_live_guest_invites
  for each row execute function public.notify_zuno_live_guest_invite();
