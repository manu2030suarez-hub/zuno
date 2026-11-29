-- ZUNO: opt-out map encounter alerts. No row means enabled by default,
-- but an encounter is only possible while BOTH people explicitly appear on the map.
create table if not exists public.map_encounter_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.map_encounter_preferences enable row level security;
drop policy if exists "Users can read own map encounter preference" on public.map_encounter_preferences;
create policy "Users can read own map encounter preference"
  on public.map_encounter_preferences for select to authenticated
  using (auth.uid() = user_id);
revoke all on public.map_encounter_preferences from anon, authenticated;
grant select on public.map_encounter_preferences to authenticated;

create or replace function public.get_my_map_encounters_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select enabled from public.map_encounter_preferences where user_id = auth.uid()),
    true
  );
$$;

create or replace function public.set_my_map_encounters_enabled(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into public.map_encounter_preferences(user_id, enabled, updated_at)
  values (auth.uid(), coalesce(p_enabled, true), now())
  on conflict (user_id) do update
    set enabled = excluded.enabled, updated_at = now();
end;
$$;

revoke all on function public.get_my_map_encounters_enabled() from public, anon;
revoke all on function public.set_my_map_encounters_enabled(boolean) from public, anon;
grant execute on function public.get_my_map_encounters_enabled() to authenticated;
grant execute on function public.set_my_map_encounters_enabled(boolean) to authenticated;

-- One encounter event per pair every 6 hours to avoid repeat alerts while people
-- remain close or their devices refresh GPS. Coordinates are coarse and participant-only.
create table if not exists public.map_encounters (
  id uuid primary key default gen_random_uuid(),
  user_one uuid not null references auth.users(id) on delete cascade,
  user_two uuid not null references auth.users(id) on delete cascade,
  last_encounter_at timestamptz not null default now(),
  approximate_latitude numeric(8,5),
  approximate_longitude numeric(8,5),
  area_label text not null default 'zona cercana',
  constraint map_encounters_pair_order check (user_one < user_two),
  constraint map_encounters_pair_unique unique (user_one, user_two)
);
create index if not exists map_encounters_user_one_idx on public.map_encounters(user_one, last_encounter_at desc);
create index if not exists map_encounters_user_two_idx on public.map_encounters(user_two, last_encounter_at desc);
alter table public.map_encounters enable row level security;
drop policy if exists "Participants can read their map encounters" on public.map_encounters;
create policy "Participants can read their map encounters"
  on public.map_encounters for select to authenticated
  using (auth.uid() = user_one or auth.uid() = user_two);
revoke all on public.map_encounters from anon, authenticated;
grant select on public.map_encounters to authenticated;

create or replace function public.zuno_detect_map_encounter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_other record;
  v_distance_m double precision;
  v_one uuid;
  v_two uuid;
  v_encounter_id uuid;
  v_mid_lat double precision;
  v_mid_lng double precision;
  v_area text;
  v_new_name text;
  v_other_name text;
begin
  if new.map_visible is not true or new.latitude is null or new.longitude is null
     or new.updated_at is null or new.updated_at < now() - interval '2 minutes' then
    return new;
  end if;

  if not coalesce((select enabled from public.map_encounter_preferences where user_id = new.user_id), true)
     or not coalesce((select location_terms_accepted from public.profiles where id = new.user_id), false) then
    return new;
  end if;

  for v_other in
    select l.user_id, l.latitude, l.longitude, p.display_name, p.username, p.city, p.region
    from public.user_map_locations l
    join public.profiles p on p.id = l.user_id
    join public.private_profiles pp on pp.user_id = p.id
    where l.user_id <> new.user_id
      and l.map_visible = true
      and l.latitude is not null and l.longitude is not null
      and l.updated_at > now() - interval '2 minutes'
      and pp.birth_date <= (current_date - interval '18 years')::date
      and coalesce(p.location_terms_accepted, false) = true
      and coalesce((select enabled from public.map_encounter_preferences where user_id = l.user_id), true)
      and not public.zuno_is_blocked_between(new.user_id, l.user_id)
  loop
    v_distance_m := 6371000 * 2 * asin(sqrt(least(1.0, greatest(0.0,
      power(sin(radians(v_other.latitude - new.latitude) / 2), 2)
      + cos(radians(new.latitude)) * cos(radians(v_other.latitude))
      * power(sin(radians(v_other.longitude - new.longitude) / 2), 2)
    ))));

    -- 150 metres: close enough to plausibly have crossed paths, not merely nearby.
    if v_distance_m <= 150 then
      v_one := least(new.user_id, v_other.user_id);
      v_two := greatest(new.user_id, v_other.user_id);
      v_mid_lat := (new.latitude + v_other.latitude) / 2;
      v_mid_lng := (new.longitude + v_other.longitude) / 2;
      v_area := coalesce(nullif(concat_ws(', ', nullif((select city from public.profiles where id = new.user_id), ''), nullif((select region from public.profiles where id = new.user_id), '')), ''), nullif(concat_ws(', ', nullif(v_other.city, ''), nullif(v_other.region, '')), ''), 'zona cercana');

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
        select coalesce(display_name, username, 'Alguien de ZUNO') into v_new_name from public.profiles where id = new.user_id;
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
  after insert or update of latitude, longitude, map_visible, updated_at
  on public.user_map_locations
  for each row execute function public.zuno_detect_map_encounter();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_encounters'
     ) then
    alter publication supabase_realtime add table public.map_encounters;
  end if;
end;
$$;
