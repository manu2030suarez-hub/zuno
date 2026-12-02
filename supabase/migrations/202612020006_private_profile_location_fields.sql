-- Keep profile city/region private unless the profile owner has enabled
-- "show_location". The owner can always retrieve their own values for editing.

revoke select (city, region) on table public.profiles from anon, authenticated;

create or replace function public.get_profile_locations(p_user_ids uuid[])
returns table (
  user_id uuid,
  city text,
  region text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.city, p.region
  from public.profiles p
  where auth.uid() is not null
    and p.id = any(coalesce(p_user_ids, array[]::uuid[]))
    and (
      p.id = auth.uid()
      or (
        p.show_location is true
        and not public.zuno_is_blocked_between(auth.uid(), p.id)
      )
    )
  order by p.id
  limit 100;
$$;

revoke all on function public.get_profile_locations(uuid[]) from public, anon;
grant execute on function public.get_profile_locations(uuid[]) to authenticated;


-- Do not expose exact last-seen timestamps to other members. The UI only needs
-- a coarse status label, which is returned by a privacy-aware RPC below.
revoke select (last_seen_at) on table public.profiles from anon, authenticated;

create or replace function public.get_discovery_activity_status(p_user_ids uuid[])
returns table (
  user_id uuid,
  activity_status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    case
      when p.last_seen_at is null then 'offline'
      when p.last_seen_at >= now() - interval '2 minutes' then 'active'
      when p.last_seen_at >= now() - interval '15 minutes' then 'recent'
      else 'offline'
    end
  from public.profiles p
  join public.private_profiles pp on pp.user_id = p.id
  where auth.uid() is not null
    and p.id = any(coalesce(p_user_ids, array[]::uuid[]))
    and p.id <> auth.uid()
    and p.show_online is true
    and pp.birth_date is not null
    and pp.birth_date <= (current_date - interval '18 years')::date
    and p.id in (
      select discoverable.user_id
      from public.get_discovery_profile_ids(null, null, null, false) discoverable
    )
  order by p.id
  limit 100;
$$;

revoke all on function public.get_discovery_activity_status(uuid[]) from public, anon;
grant execute on function public.get_discovery_activity_status(uuid[]) to authenticated;
