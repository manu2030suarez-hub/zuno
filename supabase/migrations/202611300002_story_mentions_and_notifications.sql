-- Notify users when a story author selects their account as a mention.
-- Mention targets are stored in stories.metadata.mentions as [{user_id, username}].
alter table public.notifications drop constraint if exists notifications_notification_type_check;
create or replace function public.zuno_notify_story_mentions()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_mention record;
  v_actor_name text;
begin
  select coalesce(nullif(display_name, ''), nullif(username, ''), 'Alguien')
    into v_actor_name
    from public.profiles
   where id = new.user_id;

  for v_mention in
    select distinct case when coalesce(mention.value->>'user_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
           nullif(mention.value->>'username', '') as username
      from jsonb_array_elements(
        case
          when jsonb_typeof(new.metadata->'mentions') = 'array' then new.metadata->'mentions'
          else '[]'::jsonb
        end
      ) as mention(value)
     where coalesce(mention.value->>'user_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  loop
    if v_mention.user_id <> new.user_id
       and exists (select 1 from public.profiles p where p.id = v_mention.user_id)
       and not public.zuno_is_blocked_between(new.user_id, v_mention.user_id) then
      insert into public.notifications
        (recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
      values
        (v_mention.user_id, new.user_id, 'story_mention', new.id,
         'Te mencionaron en una historia',
         coalesce(v_actor_name, 'Alguien') || ' te mencionó en su historia',
         jsonb_build_object('story_id', new.id, 'can_reshare', true));
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.zuno_notify_story_mentions() from public, anon, authenticated;

drop trigger if exists zuno_story_mention_notification on public.stories;
create trigger zuno_story_mention_notification
  after insert on public.stories
  for each row
  execute function public.zuno_notify_story_mentions();
 then (mention.value->>'user_id')::uuid end as user_id,
           nullif(mention.value->>'username', '') as username
      from jsonb_array_elements(
        case
          when jsonb_typeof(new.metadata->'mentions') = 'array' then new.metadata->'mentions'
          else '[]'::jsonb
        end
      ) as mention(value)
     where coalesce(mention.value->>'user_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  loop
    if v_mention.user_id <> new.user_id
       and exists (select 1 from public.profiles p where p.id = v_mention.user_id)
       and not public.zuno_is_blocked_between(new.user_id, v_mention.user_id) then
      insert into public.notifications
        (recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
      values
        (v_mention.user_id, new.user_id, 'story_mention', new.id,
         'Te mencionaron en una historia',
         coalesce(v_actor_name, 'Alguien') || ' te mencionó en su historia',
         jsonb_build_object('story_id', new.id, 'can_reshare', true));
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function public.zuno_notify_story_mentions() from public, anon, authenticated;

drop trigger if exists zuno_story_mention_notification on public.stories;
create trigger zuno_story_mention_notification
  after insert on public.stories
  for each row
  execute function public.zuno_notify_story_mentions();
