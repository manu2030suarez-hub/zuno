-- ZUNO: every real and fictional account gets a stable public username.
alter table public.profiles
  add column if not exists username_changed_at timestamptz;

create or replace function public.zuno_generate_username()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_candidate text;
begin
  loop
    v_candidate := 'zuno_' || substr(md5(random()::text || clock_timestamp()::text || txid_current()::text), 1, 8);
    exit when not exists (
      select 1 from public.profiles p where lower(p.username) = lower(v_candidate)
    );
  end loop;
  return v_candidate;
end;
$$;

-- Backfill accounts that were created before automatic usernames existed.
update public.profiles
set username = public.zuno_generate_username(),
    username_changed_at = coalesce(username_changed_at, now())
where username is null or btrim(username) = '';

update public.profiles
set username_changed_at = coalesce(username_changed_at, now())
where username_changed_at is null;

create unique index if not exists profiles_username_lower_unique
  on public.profiles (lower(username))
  where username is not null;

create or replace function public.zuno_profiles_assign_and_guard_username()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.username is null or btrim(new.username) = '' then
      new.username := public.zuno_generate_username();
    else
      new.username := lower(btrim(new.username));
    end if;
    new.username_changed_at := coalesce(new.username_changed_at, now());
    return new;
  end if;

  if new.username is null or btrim(new.username) = ''
     or lower(btrim(new.username)) is distinct from lower(coalesce(old.username, '')) then
    if old.username_changed_at is not null
       and now() < old.username_changed_at + interval '30 days' then
      raise exception 'USERNAME_CHANGE_COOLDOWN: podrás cambiar tu nombre de usuario una vez cada 30 días.';
    end if;
    if new.username is null or btrim(new.username) = '' then
      new.username := public.zuno_generate_username();
    else
      new.username := lower(btrim(new.username));
    end if;
    new.username_changed_at := now();
  else
    new.username := lower(btrim(new.username));
    new.username_changed_at := old.username_changed_at;
  end if;
  return new;
end;
$$;

drop trigger if exists zuno_profiles_assign_and_guard_username on public.profiles;
create trigger zuno_profiles_assign_and_guard_username
  before insert or update of username on public.profiles
  for each row execute function public.zuno_profiles_assign_and_guard_username();

-- Fictional profiles also have random handles; keep slug unchanged because it is an internal bot identifier.
alter table public.zuno_bots add column if not exists username text;

update public.zuno_bots
set username = 'zuno_' || substr(md5(random()::text || clock_timestamp()::text || txid_current()::text), 1, 8)
where username is null or btrim(username) = '';

create unique index if not exists zuno_bots_username_lower_unique
  on public.zuno_bots (lower(username))
  where username is not null;

-- The profile table has column-level API grants; expose the cooldown timestamp for account settings.
grant select (username_changed_at) on public.profiles to authenticated;
grant select (username) on public.zuno_bots to authenticated;

-- Secure host-side removal of a co-host. The RPC returns false if the guest is no longer active.
create or replace function public.zuno_kick_live_guest(p_invite_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_host_id uuid;
  v_status text;
begin
  select host_id, status
    into v_host_id, v_status
    from public.zuno_live_guest_invites
   where id = p_invite_id
   for update;

  if not found or v_host_id <> auth.uid() then
    raise exception 'No autorizado para expulsar a este participante.';
  end if;

  if v_status <> 'accepted' then
    return false;
  end if;

  update public.zuno_live_guest_invites
     set status = 'cancelled',
         responded_at = now()
   where id = p_invite_id
     and host_id = auth.uid()
     and status = 'accepted';

  return found;
end;
$$;

revoke all on function public.zuno_kick_live_guest(uuid) from public, anon;
grant execute on function public.zuno_kick_live_guest(uuid) to authenticated;
