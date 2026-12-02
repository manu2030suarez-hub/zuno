-- Permit one initial manual username change for accounts that received an automatic handle.
-- Subsequent manual changes remain limited to once every 30 days.
alter table public.profiles
  add column if not exists username_first_changed_at timestamptz;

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
    new.username_first_changed_at := null;
    return new;
  end if;

  if new.username is null or btrim(new.username) = ''
     or lower(btrim(new.username)) is distinct from lower(coalesce(old.username, '')) then
    if old.username_first_changed_at is not null
       and old.username_changed_at is not null
       and now() < old.username_changed_at + interval '30 days' then
      raise exception 'USERNAME_CHANGE_COOLDOWN: podrás cambiar tu nombre de usuario nuevamente después del período de 30 días.';
    end if;
    if new.username is null or btrim(new.username) = '' then
      new.username := public.zuno_generate_username();
    else
      new.username := lower(btrim(new.username));
    end if;
    new.username_changed_at := now();
    new.username_first_changed_at := coalesce(old.username_first_changed_at, now());
  else
    new.username := lower(btrim(new.username));
    new.username_changed_at := old.username_changed_at;
    new.username_first_changed_at := old.username_first_changed_at;
  end if;
  return new;
end;
$$;

grant select (username_first_changed_at) on public.profiles to authenticated;
