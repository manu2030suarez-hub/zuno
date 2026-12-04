-- Separate fictional bot chat-photo gallery and deliver note replies in private bot chats.
begin;

alter table public.zuno_bots
  add column if not exists chat_photo_urls jsonb not null default '[]'::jsonb,
  add column if not exists chat_photo_paths jsonb not null default '[]'::jsonb;

create or replace function public.admin_set_bot_chat_photo_gallery(
  p_bot_id uuid,
  p_photo_urls jsonb,
  p_photo_paths jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_urls jsonb := coalesce(p_photo_urls, '[]'::jsonb);
  v_paths jsonb := coalesce(p_photo_paths, '[]'::jsonb);
  v_result jsonb;
begin
  if not public.zuno_is_admin() then raise exception 'Admin access required'; end if;
  if jsonb_typeof(v_urls) <> 'array' or jsonb_typeof(v_paths) <> 'array'
     or jsonb_array_length(v_urls) <> jsonb_array_length(v_paths)
     or jsonb_array_length(v_urls) > 20 then
    raise exception 'La galería para el chat debe contener hasta 20 fotos válidas.';
  end if;
  update public.zuno_bots
  set chat_photo_urls = v_urls,
      chat_photo_paths = v_paths,
      updated_at = now()
  where id = p_bot_id;
  if not found then raise exception 'No se encontró el bot'; end if;
  select to_jsonb(b) into v_result from public.zuno_bots b where b.id = p_bot_id;
  return v_result;
end;
$function$;

revoke all on function public.admin_set_bot_chat_photo_gallery(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.admin_set_bot_chat_photo_gallery(uuid,jsonb,jsonb) to authenticated;

-- A note reply is a private bot-chat message, not a public annotation on the note.
create or replace function public.zuno_create_bot_note_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bot_id uuid;
  v_bot_name text;
  v_can_tap boolean := false;
  v_body text;
  v_reaction text;
  v_tap boolean := false;
  v_note text := pg_catalog.lower(pg_catalog.btrim(coalesce(new.note_text, '')));
  v_conversation_id uuid;
  v_message_id uuid;
begin
  select b.id, b.display_name, coalesce(b.can_send_taps, false)
    into v_bot_id, v_bot_name, v_can_tap
  from public.zuno_bots b
  where b.is_active = true
  order by pg_catalog.random()
  limit 1;

  if v_bot_id is null then
    delete from public.zuno_note_replies where note_user_id = new.user_id;
    return new;
  end if;

  if v_note ~ '(quien|quién|anda|alguien|hay alguien|estan|están|está)' then
    v_body := 'Yo ando por acá 👀';
  elsif v_note ~ '(que hacemos|qué hacemos|plan|sale|salimos|pintó|pinto)' then
    v_body := 'Yo me sumo, ¿qué hacemos? 😄';
  elsif v_note ~ '(hola|buenas|buen dia|buen día)' then
    v_body := 'Holaaa, ¿cómo va? 🙌';
  elsif v_note ~ '(aburr|solo|sola|triste|bajon|bajón)' then
    v_body := 'Acá estoy para hacerte compañía 💛';
  elsif v_note ~ '(musica|música|cancion|canción|tema)' then
    v_body := 'Pasame el tema, quiero escucharlo 🎶';
  elsif v_note ~ '(comer|hambre|pizza|mate|cafe|café)' then
    v_body := 'Uff, me re prendí 😋';
  else
    v_body := 'Jajaja, me dio curiosidad eso 👀';
  end if;

  v_reaction := (array['❤️','😂','👀','🔥','🙌','😍'])[1 + pg_catalog.floor(pg_catalog.random() * 6)::integer];
  v_tap := v_can_tap and pg_catalog.random() < 0.25;

  insert into public.zuno_note_replies(note_user_id, note_created_at, bot_id, body, reaction, sent_tap, created_at)
  values (new.user_id, new.created_at, v_bot_id, v_body, v_reaction, v_tap, now())
  on conflict (note_user_id) do update
  set note_created_at = excluded.note_created_at,
      bot_id = excluded.bot_id,
      body = excluded.body,
      reaction = excluded.reaction,
      sent_tap = excluded.sent_tap,
      created_at = excluded.created_at;

  insert into public.zuno_bot_conversations(user_id, bot_id, updated_at, deleted_at)
  values (new.user_id, v_bot_id, now(), null)
  on conflict (user_id, bot_id) do update
    set updated_at = now(), deleted_at = null
  returning id into v_conversation_id;

  insert into public.zuno_bot_messages(conversation_id, sender_type, body, message_type)
  values (
    v_conversation_id,
    'bot',
    'Respondió a tu nota: “' || coalesce(new.note_text, '') || '”' || E'\n' || v_body,
    'text'
  ) returning id into v_message_id;

  insert into public.notifications(recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
  values (
    new.user_id, null, 'bot_message', v_message_id,
    coalesce(v_bot_name, 'Un bot de ZUNO') || ' ha respondido a tu nota',
    v_body,
    jsonb_build_object('is_bot', true, 'bot_id', v_bot_id, 'note_created_at', new.created_at)
  );

  if v_tap and not exists (
    select 1 from public.notifications n
    where n.recipient_id = new.user_id
      and n.notification_type = 'tap'
      and n.metadata->>'bot_note_created_at' = new.created_at::text
      and n.metadata->>'bot_id' = v_bot_id::text
  ) then
    insert into public.notifications(recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
    values (
      new.user_id, null, 'tap', null,
      coalesce(v_bot_name, 'Un bot de ZUNO') || ' te mandó un tap 🔥',
      'Reaccionó a tu nota',
      jsonb_build_object('is_bot', true, 'bot_id', v_bot_id, 'bot_note_created_at', new.created_at)
    );
  end if;
  return new;
end;
$function$;

commit;
