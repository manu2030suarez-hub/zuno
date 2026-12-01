-- Keep consented coordinates private when map visibility is off.
-- Explore uses the exact distance only inside this SECURITY DEFINER function
-- to sort cards. A user's distance is returned only when show_distance is enabled.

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
  v_terms_accepted boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude < -90 or p_latitude > 90
     or p_longitude < -180 or p_longitude > 180 then
    raise exception 'Invalid coordinates';
  end if;

  select coalesce(location_terms_accepted, false)
    into v_terms_accepted
    from public.profiles
   where id = v_user_id;

  if not coalesce(v_terms_accepted, false) then
    raise exception 'Location terms must be accepted';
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

create or replace function public.set_my_map_visibility(p_visible boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_terms_accepted boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select coalesce(location_terms_accepted, false)
    into v_terms_accepted
    from public.profiles
   where id = v_user_id;

  if p_visible and not coalesce(v_terms_accepted, false) then
    raise exception 'Location terms must be accepted';
  end if;

  insert into public.user_map_locations(user_id, map_visible)
  values (v_user_id, coalesce(p_visible, false))
  on conflict (user_id) do update
    set map_visible = excluded.map_visible;
end;
$$;

drop function if exists public.get_discovery_profile_ids(integer, integer, integer, boolean);

create function public.get_discovery_profile_ids(
  p_age_min integer default null,
  p_age_max integer default null,
  p_distance_km integer default null,
  p_online_recently boolean default false
)
returns table (
  user_id uuid,
  approximate_distance_km numeric,
  online_recently boolean
)
language sql
stable
security definer
set search_path = ''
as $function$
  with my_location as (
    select l.latitude, l.longitude
      from public.user_map_locations l
      join public.profiles me on me.id = l.user_id
     where l.user_id = auth.uid()
       and me.location_terms_accepted = true
       and l.latitude is not null
       and l.longitude is not null
       and l.updated_at > now() - interval '24 hours'
  ),
  candidate_distance as (
    select
      l.user_id,
      6371.0 * 2.0 * asin(sqrt(least(1.0, greatest(0.0,
        power(sin(radians(l.latitude - m.latitude) / 2.0), 2)
        + cos(radians(m.latitude)) * cos(radians(l.latitude))
        * power(sin(radians(l.longitude - m.longitude) / 2.0), 2)
      )))) as exact_distance_km
    from public.user_map_locations l
    join public.profiles candidate on candidate.id = l.user_id
    cross join my_location m
    where l.user_id <> auth.uid()
      and candidate.location_terms_accepted = true
      and l.latitude is not null
      and l.longitude is not null
      and l.updated_at > now() - interval '24 hours'
  ),
  candidate_locations as (
    select
      d.user_id,
      d.exact_distance_km,
      case when p.show_distance = true
        then round(d.exact_distance_km::numeric, 3)
        else null
      end as display_distance_km
    from candidate_distance d
    join public.profiles p on p.id = d.user_id
  )
  select
    p.id,
    cl.display_distance_km,
    (p.show_online = true and p.last_seen_at >= now() - interval '15 minutes') as online_recently
  from public.profiles p
  left join public.private_profiles pp on pp.user_id = p.id
  left join candidate_locations cl on cl.user_id = p.id
  where p.id <> auth.uid()
    and not public.zuno_is_blocked_between(auth.uid(), p.id)
    and (p_age_min is null or extract(year from age(current_date, pp.birth_date))::integer >= greatest(18, p_age_min))
    and (p_age_max is null or extract(year from age(current_date, pp.birth_date))::integer <= least(99, p_age_max))
    and (
      p_distance_km is null
      or (
        p.show_distance = true
        and cl.display_distance_km is not null
        and cl.display_distance_km <= greatest(1, least(500, p_distance_km))
      )
    )
    and (
      coalesce(p_online_recently, false) = false
      or (p.show_online = true and p.last_seen_at >= now() - interval '15 minutes')
    )
  order by cl.exact_distance_km asc nulls last, p.created_at desc;
$function$;

revoke all on function public.update_my_map_location(double precision, double precision) from public, anon;
revoke all on function public.set_my_map_visibility(boolean) from public, anon;
revoke all on function public.get_discovery_profile_ids(integer, integer, integer, boolean) from public, anon;
grant execute on function public.update_my_map_location(double precision, double precision) to authenticated;
grant execute on function public.set_my_map_visibility(boolean) to authenticated;
grant execute on function public.get_discovery_profile_ids(integer, integer, integer, boolean) to authenticated;
