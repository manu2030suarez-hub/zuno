-- ZUNO: only alert on a genuine moving pass, not stationary proximity.
alter table public.user_map_locations
  add column if not exists previous_latitude double precision,
  add column if not exists previous_longitude double precision,
  add column if not exists previous_updated_at timestamptz;

create or replace function public.zuno_capture_previous_map_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.latitude is not null and old.longitude is not null and old.updated_at is not null
     and (new.latitude is distinct from old.latitude or new.longitude is distinct from old.longitude)
  then
    new.previous_latitude := old.latitude;
    new.previous_longitude := old.longitude;
    new.previous_updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

drop trigger if exists zuno_map_location_capture_previous on public.user_map_locations;
create trigger zuno_map_location_capture_previous
before update of latitude, longitude, updated_at on public.user_map_locations
for each row execute function public.zuno_capture_previous_map_location();

revoke all on function public.zuno_capture_previous_map_location() from public, anon, authenticated;

create or replace function public.zuno_detect_map_encounter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_other record;
  v_dt double precision;
  v_other_dt double precision;
  v_own_speed double precision;
  v_other_speed double precision;
  v_previous_distance double precision;
  v_current_distance double precision;
  v_dot double precision;
  v_one uuid;
  v_two uuid;
  v_encounter_id uuid;
  v_mid_lat double precision;
  v_mid_lng double precision;
  v_area text;
  v_new_name text;
  v_other_name text;
  v_own_north double precision;
  v_own_east double precision;
  v_other_north double precision;
  v_other_east double precision;
begin
  if new.map_visible is not true or new.latitude is null or new.longitude is null
     or new.updated_at is null or new.updated_at < now() - interval '2 minutes'
     or new.previous_latitude is null or new.previous_longitude is null
     or new.previous_updated_at is null then
    return new;
  end if;

  if not coalesce((select enabled from public.map_encounter_preferences where user_id = new.user_id), true)
     or not coalesce((select location_terms_accepted from public.profiles where id = new.user_id), false) then
    return new;
  end if;

  v_dt := extract(epoch from (new.updated_at - new.previous_updated_at));
  if v_dt < 10 or v_dt > 180 then return new; end if;
  v_own_speed := 6371000 * 2 * asin(sqrt(least(1.0, greatest(0.0,
    power(sin(radians(new.latitude - new.previous_latitude) / 2), 2)
    + cos(radians(new.previous_latitude)) * cos(radians(new.latitude))
    * power(sin(radians(new.longitude - new.previous_longitude) / 2), 2)
  )))) / v_dt;
  -- Walking pace only. Cars, stationary users and GPS drift do not qualify.
  if v_own_speed < 0.65 or v_own_speed > 2.7 then return new; end if;

  v_own_north := radians(new.latitude - new.previous_latitude) * 6371000;
  v_own_east := radians(new.longitude - new.previous_longitude) * 6371000 * cos(radians(new.latitude));

  for v_other in
    select l.user_id, l.latitude, l.longitude, l.previous_latitude, l.previous_longitude,
           l.previous_updated_at, l.updated_at, p.display_name, p.username, p.city, p.region
    from public.user_map_locations l
    join public.profiles p on p.id = l.user_id
    join public.private_profiles pp on pp.user_id = p.id
    where l.user_id <> new.user_id
      and l.map_visible = true
      and l.latitude is not null and l.longitude is not null
      and l.previous_latitude is not null and l.previous_longitude is not null
      and l.previous_updated_at is not null
      and l.updated_at > now() - interval '2 minutes'
      and abs(extract(epoch from (l.updated_at - new.updated_at))) <= 45
      and pp.birth_date <= (current_date - interval '18 years')::date
      and coalesce(p.location_terms_accepted, false) = true
      and coalesce((select enabled from public.map_encounter_preferences where user_id = l.user_id), true)
      and not public.zuno_is_blocked_between(new.user_id, l.user_id)
  loop
    v_other_dt := extract(epoch from (v_other.updated_at - v_other.previous_updated_at));
    if v_other_dt < 10 or v_other_dt > 180 then continue; end if;

    v_other_speed := 6371000 * 2 * asin(sqrt(least(1.0, greatest(0.0,
      power(sin(radians(v_other.latitude - v_other.previous_latitude) / 2), 2)
      + cos(radians(v_other.previous_latitude)) * cos(radians(v_other.latitude))
      * power(sin(radians(v_other.longitude - v_other.previous_longitude) / 2), 2)
    )))) / v_other_dt;
    if v_other_speed < 0.65 or v_other_speed > 2.7 then continue; end if;

    v_other_north := radians(v_other.latitude - v_other.previous_latitude) * 6371000;
    v_other_east := radians(v_other.longitude - v_other.previous_longitude) * 6371000 * cos(radians(new.latitude));
    v_dot := (v_own_north * v_other_north + v_own_east * v_other_east)
      / nullif(sqrt(v_own_north^2 + v_own_east^2) * sqrt(v_other_north^2 + v_other_east^2), 0);
    -- Reject parallel/same-direction travel; accept crossing or opposing paths.
    if v_dot is null or v_dot >= 0.75 then continue; end if;

    v_previous_distance := 6371000 * 2 * asin(sqrt(least(1.0, greatest(0.0,
      power(sin(radians(v_other.previous_latitude - new.previous_latitude) / 2), 2)
      + cos(radians(new.previous_latitude)) * cos(radians(v_other.previous_latitude))
      * power(sin(radians(v_other.previous_longitude - new.previous_longitude) / 2), 2)
    ))));
    v_current_distance := 6371000 * 2 * asin(sqrt(least(1.0, greatest(0.0,
      power(sin(radians(v_other.latitude - new.latitude) / 2), 2)
      + cos(radians(new.latitude)) * cos(radians(v_other.latitude))
      * power(sin(radians(v_other.longitude - new.longitude) / 2), 2)
    ))));

    -- They were close and are now separating: this is the key pass-by signal.
    if v_previous_distance <= 45 and v_current_distance > v_previous_distance + 8
       and v_current_distance <= 85 then
      v_one := least(new.user_id, v_other.user_id);
      v_two := greatest(new.user_id, v_other.user_id);
      v_mid_lat := (new.latitude + v_other.latitude) / 2;
      v_mid_lng := (new.longitude + v_other.longitude) / 2;
      v_area := coalesce(
        nullif(concat_ws(', ', nullif((select city from public.profiles where id = new.user_id), ''), nullif((select region from public.profiles where id = new.user_id), '')), ''),
        nullif(concat_ws(', ', nullif(v_other.city, ''), nullif(v_other.region, '')), ''),
        'zona cercana'
      );

      insert into public.map_encounters(user_one, user_two, last_encounter_at, approximate_latitude, approximate_longitude, area_label)
      values (v_one, v_two, now(), round(v_mid_lat::numeric, 3), round(v_mid_lng::numeric, 3), v_area)
      on conflict (user_one, user_two) do update
        set last_encounter_at = now(),
            approximate_latitude = excluded.approximate_latitude,
            approximate_longitude = excluded.approximate_longitude,
            area_label = excluded.area_label
        where public.map_encounters.last_encounter_at < now() - interval '6 hours'
      returning id into v_encounter_id;

      if v_encounter_id is not null then
        select coalesce(display_name, username, 'Alguien de ZUNO') into v_new_name
          from public.profiles where id = new.user_id;
        v_other_name := coalesce(v_other.display_name, v_other.username, 'Alguien de ZUNO');
        insert into public.notifications(recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
        values
          (new.user_id, v_other.user_id, 'map_encounter', v_encounter_id, '¡Te cruzaste con alguien!', 'Te cruzaste con ' || v_other_name || ' cerca de ' || v_area || '.', jsonb_build_object('encounter_id', v_encounter_id, 'area', v_area)),
          (v_other.user_id, new.user_id, 'map_encounter', v_encounter_id, '¡Te cruzaste con alguien!', 'Te cruzaste con ' || coalesce(v_new_name, 'alguien de ZUNO') || ' cerca de ' || v_area || '.', jsonb_build_object('encounter_id', v_encounter_id, 'area', v_area));
      end if;
      v_encounter_id := null;
    end if;
  end loop;
  return new;
end;
$$;

revoke all on function public.zuno_detect_map_encounter() from public, anon, authenticated;

drop trigger if exists zuno_map_location_detect_encounter on public.user_map_locations;
create trigger zuno_map_location_detect_encounter
after update of latitude, longitude, updated_at on public.user_map_locations
for each row execute function public.zuno_detect_map_encounter();
