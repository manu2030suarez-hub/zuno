-- Return only the calculated age for profiles that are currently discoverable.
-- Exact birth dates remain private and are never exposed to the client.
create or replace function public.get_discovery_profile_ages(p_user_ids uuid[])
returns table(user_id uuid, age_years integer)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    pp.user_id,
    extract(year from age(current_date, pp.birth_date))::integer as age_years
  from public.private_profiles pp
  join public.profiles p on p.id = pp.user_id
  where pp.user_id = any(coalesce(p_user_ids, array[]::uuid[]))
    and pp.user_id <> auth.uid()
    and p.show_age = true
    and pp.birth_date is not null
    and pp.birth_date <= (current_date - interval '18 years')::date
    and pp.user_id in (
      select candidate.user_id
      from public.get_discovery_profile_ids(null, null, null, false) candidate
    );
$function$;

revoke all on function public.get_discovery_profile_ages(uuid[]) from public, anon;
grant execute on function public.get_discovery_profile_ages(uuid[]) to authenticated;
