-- Bot-owned chat video gallery and support for video attachments in bot conversations.
begin;

alter table public.zuno_bots
  add column if not exists chat_video_urls jsonb not null default '[]'::jsonb,
  add column if not exists chat_video_paths jsonb not null default '[]'::jsonb;

alter table public.zuno_bot_messages
  drop constraint if exists zuno_bot_messages_message_type_check;
alter table public.zuno_bot_messages
  add constraint zuno_bot_messages_message_type_check
  check (message_type in ('text','image','audio','video','location'));

update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']
where id = 'zuno-bot-avatars';

create or replace function public.admin_set_bot_chat_video_gallery(
  p_bot_id uuid,
  p_video_urls jsonb,
  p_video_paths jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_urls jsonb := coalesce(p_video_urls, '[]'::jsonb);
  v_paths jsonb := coalesce(p_video_paths, '[]'::jsonb);
  v_result jsonb;
begin
  if not public.zuno_is_admin() then raise exception 'Admin access required'; end if;
  if jsonb_typeof(v_urls) <> 'array' or jsonb_typeof(v_paths) <> 'array'
     or jsonb_array_length(v_urls) <> jsonb_array_length(v_paths)
     or jsonb_array_length(v_urls) > 10 then
    raise exception 'La galería para el chat debe contener hasta 10 videos válidos.';
  end if;
  update public.zuno_bots
  set chat_video_urls = v_urls,
      chat_video_paths = v_paths,
      updated_at = now()
  where id = p_bot_id;
  if not found then raise exception 'No se encontró el bot'; end if;
  select to_jsonb(b) into v_result from public.zuno_bots b where b.id = p_bot_id;
  return v_result;
end;
$function$;

revoke all on function public.admin_set_bot_chat_video_gallery(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.admin_set_bot_chat_video_gallery(uuid,jsonb,jsonb) to authenticated;

commit;
