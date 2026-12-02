-- Add server-side protection against obvious GPS jumps.
-- Browser geolocation is not cryptographically trustworthy, so this is a mitigation,
-- not a guarantee against a determined mock-location client.

create or replace function public.update_my_map_location(
  p_latitude double precision,
  p_longitude double precision
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_terms_accepted boolean := false;
  v_previous_latitude double precision;
  v_previous_longitude double precision;
  v_previous_updated_at timestamptz;
  v_elapsed_seconds double precision;
  v_distance_meters double precision;
  v_speed_mps double precision;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude < -90 or p_latitude > 90
     or p_longitude < -180 or p_longitude > 180
     or p_latitude = 'NaN'::double precision
     or p_longitude = 'NaN'::double precision
     or p_latitude in ('Infinity'::double precision, '-Infinity'::double precision)
     or p_longitude in ('Infinity'::double precision, '-Infinity'::double precision) then
    raise exception 'Invalid coordinates';
  end if;

  select coalesce(location_terms_accepted, false)
    into v_terms_accepted
    from public.profiles
   where id = v_user_id;

  if not coalesce(v_terms_accepted, false) then
    raise exception 'Location terms must be accepted';
  end if;

  -- Serialize updates for this account so simultaneous RPC calls cannot bypass
  -- the movement check by reading the same previous position.
  perform pg_advisory_xact_lock(hashtext(v_user_id::text)::bigint);

  select latitude, longitude, updated_at
    into v_previous_latitude, v_previous_longitude, v_previous_updated_at
    from public.user_map_locations
   where user_id = v_user_id
   for update;

  -- Ignore stale positions: after 24 hours they are no longer used by discovery
  -- or the map, so the next fix becomes a fresh starting point.
  if v_previous_latitude is not null
     and v_previous_longitude is not null
     and v_previous_updated_at is not null
     and v_previous_updated_at > now() - interval '24 hours' then
    v_elapsed_seconds := extract(epoch from (now() - v_previous_updated_at));

    if v_elapsed_seconds < 2 then
      raise exception 'Location updates are arriving too quickly. Try again in a moment.';
    end if;

    if v_elapsed_seconds > 0 then
      v_distance_meters := 6371000 * 2 * asin(sqrt(least(1.0, greatest(0.0,
        power(sin(radians(p_latitude - v_previous_latitude) / 2), 2)
        + cos(radians(v_previous_latitude)) * cos(radians(p_latitude))
        * power(sin(radians(p_longitude - v_previous_longitude) / 2), 2)
      ))));
      v_speed_mps := v_distance_meters / v_elapsed_seconds;

      -- 100 m/s = 360 km/h. Reject obvious teleports while allowing normal
      -- road travel and fast rail; map encounter alerts have a stricter walking check.
      if v_speed_mps > 100 then
        raise exception 'The reported location moved too far too quickly. Check device location settings and try again.';
      end if;
    end if;
  end if;

  insert into public.user_map_locations(
    user_id, latitude, longitude, map_visible, updated_at
  )
  values (v_user_id, p_latitude, p_longitude, false, now())
  on conflict (user_id) do update
    set latitude = excluded.latitude,
        longitude = excluded.longitude,
        updated_at = now();
end;
$$;

revoke all on function public.update_my_map_location(double precision, double precision) from public, anon;
grant execute on function public.update_my_map_location(double precision, double precision) to authenticated;
