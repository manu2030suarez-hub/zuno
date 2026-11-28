-- ZUNO: visual review of images sent to bots and automatic moderation reports.
begin;

create table if not exists public.zuno_bot_image_reviews (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.zuno_bot_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  bot_id uuid not null references public.zuno_bots(id) on delete cascade,
  message_id uuid not null unique references public.zuno_bot_messages(id) on delete cascade,
  media_path text not null,
  classification text not null check (classification in ('explicit_adult','suggestive','non_intimate','possible_minor','uncertain')),
  visual_summary text not null default '',
  action text not null check (action in ('ignore','neutral','react','warn','report')),
  status text not null default 'pending' check (status in ('pending','reviewed','resolved','dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);
create index if not exists zuno_bot_image_reports_created_idx
  on public.zuno_bot_image_reviews(created_at desc) where action = 'report';
create index if not exists zuno_bot_image_reviews_conversation_idx
  on public.zuno_bot_image_reviews(conversation_id, created_at);

alter table public.zuno_bot_image_reviews enable row level security;
revoke all on public.zuno_bot_image_reviews from public, anon, authenticated;
grant all on public.zuno_bot_image_reviews to service_role;

-- Owners of bot conversations and authorized administrators can open the private image
-- only through short-lived signed URLs; no public bucket access is introduced.
drop policy if exists "Bot chat owners and admins can view bot chat media" on storage.objects;
create policy "Bot chat owners and admins can view bot chat media"
on storage.objects for select to authenticated
using (
  bucket_id = 'zuno-chat-media'
  and (
    exists (
      select 1
      from public.zuno_bot_messages m
      join public.zuno_bot_conversations c on c.id = m.conversation_id
      where m.media_path = name and c.user_id = auth.uid()
    )
    or public.zuno_is_admin()
  )
);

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
       where r.conversation_id = p_conversation_id and r.classification in ('explicit_adult','suggestive','possible_minor')
         and r.created_at <= v_existing.created_at);
    return;
  end if;

  select count(*)::integer into v_count
  from public.zuno_bot_image_reviews r
  where r.conversation_id = p_conversation_id
    and r.classification in ('explicit_adult','suggestive','possible_minor');

  if p_classification = 'non_intimate' then
    v_action := 'ignore';
  elsif p_classification = 'uncertain' then
    v_action := 'neutral';
  elsif p_classification = 'possible_minor' then
    v_action := 'report';
  elsif coalesce(p_sexual_intensity, 'normal') = 'poco' and v_count = 0 then
    v_action := 'warn';
  elsif coalesce(p_sexual_intensity, 'normal') = 'poco' then
    v_action := 'report';
  elsif coalesce(p_adult_allowed, false) then
    v_action := 'react';
  else
    v_action := case when v_count = 0 then 'warn' else 'report' end;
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

create or replace function public.admin_list_bot_image_reports(
  p_status text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns table(
  report_id uuid, reporter_id uuid, reported_user_id uuid, reason text, details text,
  status text, created_at timestamptz, reporter_username text, reporter_display_name text,
  reported_username text, reported_display_name text, bot_image_report boolean,
  image_message_id uuid, image_media_path text, bot_display_name text, classification text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.zuno_is_admin() then raise exception 'No autorizado.'; end if;
  insert into public.admin_moderation_audit(admin_user_id, action, details)
  values (auth.uid(), 'bot_image_reports_list_view', jsonb_build_object('status_filter',p_status));

  return query
  select r.id, null::uuid, r.user_id,
    case when r.classification = 'possible_minor' then 'Imagen posiblemente asociada a una persona menor de edad'
         else 'Envío reiterado de imágenes íntimas a un bot' end,
    'Bot: ' || b.display_name || '. Clasificación automática: ' || r.classification ||
      case when r.visual_summary <> '' then '. Descripción neutral: ' || r.visual_summary else '' end,
    r.status, r.created_at, 'moderacion'::text, 'Moderación automática de ZUNO'::text,
    p.username::text, p.display_name::text, true, r.message_id, r.media_path, b.display_name, r.classification
  from public.zuno_bot_image_reviews r
  join public.zuno_bots b on b.id = r.bot_id
  left join public.profiles p on p.id = r.user_id
  where r.action = 'report' and (p_status is null or r.status = p_status)
  order by r.created_at desc
  limit greatest(1,least(coalesce(p_limit,100),200))
  offset greatest(coalesce(p_offset,0),0);
end;
$$;
revoke all on function public.admin_list_bot_image_reports(text,integer,integer) from public, anon;
grant execute on function public.admin_list_bot_image_reports(text,integer,integer) to authenticated;

create or replace function public.admin_update_bot_image_report(p_report_id uuid,p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid;
begin
  if auth.uid() is null or not public.zuno_is_admin() then raise exception 'No autorizado.'; end if;
  if p_status not in ('pending','reviewed','resolved','dismissed') then raise exception 'Estado no permitido.'; end if;
  update public.zuno_bot_image_reviews
  set status=p_status, reviewed_at=now(), reviewed_by=auth.uid()
  where id=p_report_id and action='report'
  returning user_id into v_user;
  if v_user is null then raise exception 'No se encontró el reporte.'; end if;
  insert into public.admin_moderation_audit(admin_user_id,target_user_id,action,details)
  values(auth.uid(),v_user,'bot_image_report_status_changed',jsonb_build_object('report_id',p_report_id,'status',p_status));
end;
$$;
revoke all on function public.admin_update_bot_image_report(uuid,text) from public, anon;
grant execute on function public.admin_update_bot_image_report(uuid,text) to authenticated;

create or replace function public.admin_get_bot_image_report_context(p_report_id uuid)
returns table(report_id uuid,message_id uuid,conversation_id uuid,content_type text,message_body text,message_type text,has_media boolean,content_state text,media_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare v_row public.zuno_bot_image_reviews%rowtype;
begin
  if auth.uid() is null or not public.zuno_is_admin() then raise exception 'No autorizado.'; end if;
  select * into v_row from public.zuno_bot_image_reviews where id=p_report_id and action='report';
  if not found then raise exception 'No se encontró el reporte.'; end if;
  insert into public.admin_moderation_audit(admin_user_id,target_user_id,action,details)
  values(auth.uid(),v_row.user_id,'bot_image_report_context_view',jsonb_build_object('report_id',p_report_id,'message_id',v_row.message_id));
  return query
  select p_report_id,v_row.message_id,v_row.conversation_id,'bot_image'::text,
    m.body,m.message_type,(v_row.media_path is not null),
    case when m.id is not null then 'active_message' else 'message_unavailable' end,
    v_row.media_path
  from (select 1) q
  left join public.zuno_bot_messages m on m.id=v_row.message_id;
end;
$$;
revoke all on function public.admin_get_bot_image_report_context(uuid) from public, anon;
grant execute on function public.admin_get_bot_image_report_context(uuid) to authenticated;

commit;
