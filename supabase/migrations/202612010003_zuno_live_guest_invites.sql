-- ZUNO Live: secure invitations for co-host participation.
-- Older ZUNO versions may already have additional notification types; do not
-- reintroduce a restrictive whitelist that would reject existing notification types.
alter table public.notifications drop constraint if exists notifications_notification_type_check;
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


-- Viewer -> host guest requests. Four participants maximum including the host.
alter table public.zuno_live_guest_invites
  drop constraint if exists zuno_live_guest_invites_status_check;
alter table public.zuno_live_guest_invites
  add constraint zuno_live_guest_invites_status_check
  check (status in ('pending','requested','accepted','rejected','cancelled'));

drop policy if exists "Live hosts can invite guests" on public.zuno_live_guest_invites;
create policy "Live hosts and viewers can create guest requests"
  on public.zuno_live_guest_invites for insert to authenticated
  with check (
    guest_id = auth.uid()
    and status = 'requested'
    and host_id <> auth.uid()
    and exists (
      select 1 from public.zuno_live_streams s
      where s.id = stream_id and s.host_id = zuno_live_guest_invites.host_id and s.status = 'live'
    )
  );

drop policy if exists "Invited guests can respond" on public.zuno_live_guest_invites;
drop policy if exists "Hosts can cancel guest invitations" on public.zuno_live_guest_invites;
drop policy if exists "Hosts can moderate guest requests" on public.zuno_live_guest_invites;
create policy "Hosts can moderate guest requests"
  on public.zuno_live_guest_invites for update to authenticated
  using (host_id = auth.uid() and status in ('requested','pending'))
  with check (
    host_id = auth.uid()
    and status in ('accepted','rejected','cancelled')
  );

drop policy if exists "Guests can cancel own requests" on public.zuno_live_guest_invites;
create policy "Guests can cancel own requests"
  on public.zuno_live_guest_invites for update to authenticated
  using (guest_id = auth.uid() and status = 'requested')
  with check (guest_id = auth.uid() and status = 'cancelled');

create or replace function public.notify_zuno_live_guest_invite()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications(recipient_id,actor_id,notification_type,entity_id,title,body,metadata)
  values (
    case when new.status = 'requested' then new.host_id else new.guest_id end,
    case when new.status = 'requested' then new.guest_id else new.host_id end,
    case when new.status = 'requested' then 'live_guest_request' else 'live_invite' end,
    new.id,
    case when new.status = 'requested' then 'Solicitud para unirse a tu Live' else 'Invitación a un Live' end,
    case when new.status = 'requested' then 'quiere participar en tu Live con cámara y micrófono' else 'te invitó a participar en su Live con cámara y micrófono' end,
    jsonb_build_object('stream_id',new.stream_id,'invite_id',new.id)
  );
  return new;
end;
$$;

create or replace function public.enforce_zuno_live_guest_limit()
returns trigger language plpgsql as $$
declare
  active_guests integer;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    perform pg_advisory_xact_lock(hashtext(new.stream_id::text));
    select count(*) into active_guests
    from public.zuno_live_guest_invites
    where stream_id = new.stream_id and status = 'accepted' and id <> new.id;
    if active_guests >= 3 then
      raise exception 'Este Live ya alcanzó el máximo de 4 participantes.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists zuno_live_guest_limit_guard on public.zuno_live_guest_invites;
create trigger zuno_live_guest_limit_guard
  before update of status on public.zuno_live_guest_invites
  for each row execute function public.enforce_zuno_live_guest_limit();
