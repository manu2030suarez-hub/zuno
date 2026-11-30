-- Fix hashtag matching for sticker values that contain multiple tags.
create or replace function public.zuno_get_story_hashtag_results(p_hashtag text)
returns table (
  story_id uuid, user_id uuid, media_path text, media_type text, caption text,
  metadata jsonb, created_at timestamptz, expires_at timestamptz,
  username text, display_name text, avatar_url text
)
language plpgsql stable security definer
set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_tag text := lower(regexp_replace(btrim(coalesce(p_hashtag,'')), '^#', ''));
begin
  if v_user is null then raise exception 'Iniciá sesión para explorar hashtags.'; end if;
  if v_tag !~ '^[[:alnum:]_]{1,64}$' then raise exception 'El hashtag no es válido.'; end if;
  return query
  select s.id, s.user_id, s.media_path, s.media_type, s.caption, s.metadata,
         s.created_at, s.expires_at, p.username, p.display_name, p.avatar_url
    from public.stories s
    join public.profiles p on p.id = s.user_id
   where s.archived_at is null
     and not public.zuno_is_blocked_between(v_user, s.user_id)
     and (
       exists (
         select 1
           from jsonb_array_elements(case when jsonb_typeof(s.metadata->'stickers') = 'array' then s.metadata->'stickers' else '[]'::jsonb end) as stickers(item)
          cross join lateral regexp_matches(coalesce(stickers.item->>'value',''), '#?([[:alnum:]_]+)', 'g') as tags(parts)
          where stickers.item->>'type' = 'hashtag' and lower(tags.parts[1]) = v_tag
       )
       or exists (
         select 1 from regexp_matches(coalesce(s.caption,''), '#([[:alnum:]_]+)', 'g') as tags(parts)
          where lower(tags.parts[1]) = v_tag
       )
     )
   order by s.created_at desc;
end;
$$;
revoke all on function public.zuno_get_story_hashtag_results(text) from public, anon;
grant execute on function public.zuno_get_story_hashtag_results(text) to authenticated;
