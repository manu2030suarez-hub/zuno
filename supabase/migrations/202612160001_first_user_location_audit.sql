-- Registrar una sola vez la primera ubicación que el usuario comparte con ZUNO.
-- La captura ocurre únicamente cuando la app ya recibió permiso y guarda una ubicación
-- mediante el flujo existente de consentimiento (update_my_map_location).
begin;

create table if not exists public.user_first_locations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  first_seen_at timestamptz not null default now()
);

alter table public.user_first_locations enable row level security;
revoke all on table public.user_first_locations from public, anon, authenticated;

-- Para cuentas que ya habían compartido ubicación antes de esta migración,
-- conservar la primera fecha que aún podemos demostrar (updated_at disponible).
insert into public.user_first_locations(user_id, latitude, longitude, first_seen_at)
select l.user_id, l.latitude, l.longitude, coalesce(l.updated_at, now())
from public.user_map_locations l
where l.latitude is not null and l.longitude is not null
on conflict (user_id) do nothing;

create or replace function public.zuno_capture_first_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.latitude is not null and new.longitude is not null then
    insert into public.user_first_locations(user_id, latitude, longitude, first_seen_at)
    values (new.user_id, new.latitude, new.longitude, coalesce(new.updated_at, now()))
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists zuno_capture_first_location on public.user_map_locations;
create trigger zuno_capture_first_location
after insert on public.user_map_locations
for each row execute function public.zuno_capture_first_location();

create or replace function public.admin_get_user_first_location(p_user_id uuid)
returns table(latitude double precision, longitude double precision, first_seen_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.zuno_is_admin() then
    raise exception 'No autorizado.';
  end if;

  return query
  select f.latitude, f.longitude, f.first_seen_at
  from public.user_first_locations f
  where f.user_id = p_user_id;
end;
$$;

revoke all on function public.admin_get_user_first_location(uuid) from public, anon;
grant execute on function public.admin_get_user_first_location(uuid) to authenticated;

commit;
