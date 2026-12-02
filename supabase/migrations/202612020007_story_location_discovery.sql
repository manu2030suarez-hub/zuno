-- Discover public, unarchived stories tagged with the same selected place.
-- Archived stories stay private; blocked users are excluded in both directions.
create or replace function public.zuno_get_story_location_results(p_location text)
returns table (
  story_id uuid, user_id uuid, media_path text, media_type text, caption text,
  metadata jsonb, created_at timestamptz, expires_at timestamptz,
  username text, display_name text, avatar_url text
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_location text := lower(regexp_replace(btrim(coalesce(p_location,'')), '\s+', ' ', 'g'));
begin
  if v_user is null then raise exception 'Iniciá sesión para explorar ubicaciones.'; end if;
  if length(v_location) < 2 or length(v_location) > 160 then
    raise exception 'La ubicación no es válida.';
  end if;

  return query
  select s.id, s.user_id, s.media_path, s.media_type, s.caption,
         s.metadata, s.created_at, s.expires_at, p.username, p.display_name, p.avatar_url
    from public.stories s
    join public.profiles p on p.id = s.user_id
   where s.archived_at is null
     and not public.zuno_is_blocked_between(v_user, s.user_id)
     and exists (
       select 1
         from jsonb_array_elements(
           case when jsonb_typeof(s.metadata->'stickers') = 'array'
             then s.metadata->'stickers' else '[]'::jsonb end
         ) as stickers(item)
        where stickers.item->>'type' = 'location'
          and lower(regexp_replace(btrim(coalesce(
            stickers.item->'place'->>'name',
            regexp_replace(coalesce(stickers.item->>'value',''), '^📍\s*', '')
          )), '\s+', ' ', 'g')) = v_location
     )
   order by s.created_at desc;
end;
$$;

revoke all on function public.zuno_get_story_location_results(text) from public, anon;
grant execute on function public.zuno_get_story_location_results(text) to authenticated;
