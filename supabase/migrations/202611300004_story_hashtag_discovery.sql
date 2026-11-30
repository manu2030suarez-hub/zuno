-- Hashtag discovery includes unarchived stories after their 24-hour display window.
-- Archived stories remain private and are deliberately excluded.
create or replace function public.zuno_get_story_hashtag_results(p_hashtag text)
returns table (
  story_id uuid,
  user_id uuid,
  media_path text,
  media_type text,
  caption text,
  metadata jsonb,
  created_at timestamptz,
  expires_at timestamptz,
  username text,
  display_name text,
  avatar_url text
)
language plpgsql
stable
security definer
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
           from jsonb_array_elements(
             case when jsonb_typeof(s.metadata->'stickers') = 'array'
               then s.metadata->'stickers' else '[]'::jsonb end
           ) as stickers(item)
          where stickers.item->>'type' = 'hashtag'
            and lower(regexp_replace(btrim(coalesce(stickers.item->>'value','')), '^#', '')) = v_tag
       )
       or exists (
         select 1
           from regexp_matches(coalesce(s.caption,''), '#([[:alnum:]_]+)', 'g') as tags(parts)
          where lower(tags.parts[1]) = v_tag
       )
     )
   order by s.created_at desc
   limit 250;
end;
$$;

revoke all on function public.zuno_get_story_hashtag_results(text) from public, anon;
grant execute on function public.zuno_get_story_hashtag_results(text) to authenticated;

-- Allow authenticated viewers to load media for hashtag-discovered stories that
-- have expired but were never archived. The story rows themselves remain hidden
-- by the normal stories RLS policy; this helper only authorizes the media path.
create or replace function public.zuno_can_view_unarchived_story_media(p_media_path text)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select auth.uid() is not null and exists (
    select 1 from public.stories s
     where s.media_path = p_media_path
       and s.archived_at is null
       and not public.zuno_is_blocked_between(auth.uid(), s.user_id)
  );
$$;

revoke all on function public.zuno_can_view_unarchived_story_media(text) from public, anon;
grant execute on function public.zuno_can_view_unarchived_story_media(text) to authenticated;

drop policy if exists "Users can view active story media" on storage.objects;
create policy "Users can view active and hashtag-discovered story media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'zuno-stories'
    and public.zuno_can_view_unarchived_story_media(name)
  );
