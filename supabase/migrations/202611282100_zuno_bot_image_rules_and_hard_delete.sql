-- ZUNO: current bot identity controls each image decision; old warnings do not carry forward.
begin;

create or replace function public.zuno_record_bot_image_review(
  p_conversation_id uuid,
  p_user_id uuid,
  p_bot_id uuid,
  p_message_id uuid,
  p_classification text,
  p_visual_summary text,
  p_sexual_intensity text,
  p_adult_allowed boolean
)
returns table(action text, report_id uuid, previous_intimate_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
  v_existing public.zuno_bot_image_reviews%rowtype;
  v_count integer := 0;
  v_action text;
  v_id uuid;
begin
  if auth.role() <> 'service_role' then raise exception 'No autorizado.'; end if;
  if p_classification not in ('explicit_adult','suggestive','non_intimate','possible_minor','uncertain') then
    raise exception 'Clasificación de imagen no válida.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_conversation_id::text || ':' || p_user_id::text || ':' || p_bot_id::text, 0));

  select m.media_path into v_path
  from public.zuno_bot_messages m
  join public.zuno_bot_conversations c on c.id = m.conversation_id
  where m.id = p_message_id
    and m.conversation_id = p_conversation_id
    and m.sender_type = 'user'
    and m.message_type = 'image'
    and c.user_id = p_user_id
    and c.bot_id = p_bot_id;

  if v_path is null then raise exception 'La imagen no pertenece a esta conversación.'; end if;

  select * into v_existing
  from public.zuno_bot_image_reviews r
  where r.message_id = p_message_id;
  if found then
    return query select v_existing.action, v_existing.id,
      (select count(*)::integer from public.zuno_bot_image_reviews r
       where r.conversation_id = p_conversation_id and r.classification in ('explicit_adult','suggestive','possible_minor','uncertain')
         and r.created_at <= v_existing.created_at);
    return;
  end if;

  select count(*)::integer into v_count
  from public.zuno_bot_image_reviews r
  where r.conversation_id = p_conversation_id
    and r.classification in ('explicit_adult','suggestive','possible_minor','uncertain');

  if p_classification = 'non_intimate' then
    v_action := 'ignore';
  elsif p_classification = 'possible_minor' then
    v_action := 'report';
  elsif coalesce(p_sexual_intensity, 'normal') = 'poco' then
    v_action := 'warn';
  elsif coalesce(p_adult_allowed, false) then
    -- "uncertain" no significa menor: la falta de rostro o de edad visible no bloquea la imagen.
    v_action := 'react';
  else
    v_action := 'warn';
  end if;

  insert into public.zuno_bot_image_reviews(
    conversation_id,user_id,bot_id,message_id,media_path,classification,visual_summary,action,status
  ) values (
    p_conversation_id,p_user_id,p_bot_id,p_message_id,v_path,p_classification,
    left(coalesce(p_visual_summary,''),500),
    v_action,
    case when v_action = 'report' then 'pending' else 'resolved' end
  ) returning id into v_id;

  return query select v_action, v_id, v_count;
end;
$$;
revoke all on function public.zuno_record_bot_image_review(uuid,uuid,uuid,uuid,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.zuno_record_bot_image_review(uuid,uuid,uuid,uuid,text,text,text,boolean) to service_role;

-- Allow an owner to remove only media stored under their own bot conversation folder.
drop policy if exists "Bot chat owners can delete bot chat media" on storage.objects;
create policy "Bot chat owners can delete bot chat media"
on storage.objects for delete to authenticated
using (
  bucket_id = 'zuno-chat-media'
  and exists (
    select 1 from public.zuno_bot_conversations c
    where c.id::text = split_part(name, '/', 1)
      and c.user_id = auth.uid()
  )
);

create or replace function public.zuno_delete_bot_conversation(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'No autorizado.'; end if;

  delete from public.zuno_bot_image_reviews
  where conversation_id = p_conversation_id and user_id = v_user_id;

  delete from public.zuno_bot_conversations
  where id = p_conversation_id and user_id = v_user_id;

  if not found then raise exception 'No se encontró la conversación o no tenés permiso para eliminarla.'; end if;
  -- Los mensajes y trabajos de respuesta se eliminan por ON DELETE CASCADE.
end;
$$;
revoke all on function public.zuno_delete_bot_conversation(uuid) from public, anon;
grant execute on function public.zuno_delete_bot_conversation(uuid) to authenticated;

commit;
