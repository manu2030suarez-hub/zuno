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
