-- Safe, location-independent public profile preview for logged-out visitors.
-- Only curated profile fields for adult accounts are returned. No age, city,
-- coordinates, last-seen status, or private profile fields are exposed.
create or replace function public.zuno_get_guest_discovery_profiles()
returns table (
  id uuid,
  display_name text,
  username text,
  bio text,
  avatar_url text,
  zuno_verified boolean,
  interests text[],
  looking_for text[],
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    p.id,
    p.display_name,
    p.username,
    p.bio,
    p.avatar_url,
    p.zuno_verified,
    p.interests,
    p.looking_for,
    p.created_at
  from public.profiles p
  join public.private_profiles pp on pp.user_id = p.id
  where pp.birth_date is not null
    and pp.birth_date <= (current_date - interval '18 years')::date
  order by random()
  limit 24;
$function$;

revoke all on function public.zuno_get_guest_discovery_profiles() from public;
grant execute on function public.zuno_get_guest_discovery_profiles() to anon, authenticated;
