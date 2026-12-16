-- Include the first public profile photo in logged-out Discover previews.
-- The signed URL policy is restricted to photos belonging to verified adult profiles.
drop function if exists public.zuno_get_guest_discovery_profiles();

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
  created_at timestamptz,
  photo_path text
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
    p.created_at,
    photo.storage_path
  from public.profiles p
  join public.private_profiles pp on pp.user_id = p.id
  left join lateral (
    select ph.storage_path
    from public.profile_photos ph
    where ph.user_id = p.id
    order by ph.sort_order asc
    limit 1
  ) photo on true
  where pp.birth_date is not null
    and pp.birth_date <= (current_date - interval '18 years')::date
  order by random()
  limit 24;
$function$;

revoke all on function public.zuno_get_guest_discovery_profiles() from public;
grant execute on function public.zuno_get_guest_discovery_profiles() to anon, authenticated;

create or replace function public.zuno_can_view_guest_profile_photo(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.profile_photos ph
    join public.private_profiles pp on pp.user_id = ph.user_id
    where ph.storage_path = p_storage_path
      and pp.birth_date is not null
      and pp.birth_date <= (current_date - interval '18 years')::date
  );
$function$;

revoke all on function public.zuno_can_view_guest_profile_photo(text) from public;
grant execute on function public.zuno_can_view_guest_profile_photo(text) to anon, authenticated;

drop policy if exists "Guest can view adult public profile photos" on storage.objects;
create policy "Guest can view adult public profile photos"
on storage.objects
for select
to anon
using (
  bucket_id = 'zuno-profile-photos'
  and public.zuno_can_view_guest_profile_photo(name)
);
