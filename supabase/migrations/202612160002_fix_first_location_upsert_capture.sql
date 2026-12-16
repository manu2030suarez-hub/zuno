-- Capture first shared location for both INSERT and UPSERT/UPDATE paths.
-- The existing update_my_map_location RPC validates authentication and consent
-- before writing coordinates; this trigger only records those coordinate writes.
begin;

create or replace function public.zuno_capture_first_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.latitude is not null
     and new.longitude is not null
     and new.latitude between -90 and 90
     and new.longitude between -180 and 180 then
    insert into public.user_first_locations (
      user_id,
      latitude,
      longitude,
      first_seen_at
    )
    values (
      new.user_id,
      new.latitude,
      new.longitude,
      now()
    )
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists zuno_capture_first_location
  on public.user_map_locations;

create trigger zuno_capture_first_location
after insert or update of latitude, longitude
on public.user_map_locations
for each row
execute function public.zuno_capture_first_location();

revoke all on function public.zuno_capture_first_location()
  from public, anon, authenticated;

commit;
