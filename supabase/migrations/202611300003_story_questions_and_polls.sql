-- Interactive Instagram-style question and poll stickers for ZUNO Stories.
create table if not exists public.story_sticker_responses (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  sticker_id text not null,
  responder_id uuid not null references auth.users(id) on delete cascade,
  response_text text,
  option_index integer,
  created_at timestamptz not null default now(),
  constraint story_sticker_response_payload_check check (
    (response_text is not null and option_index is null)
    or (response_text is null and option_index is not null and option_index >= 0)
  )
);

create index if not exists story_sticker_responses_story_sticker_idx
  on public.story_sticker_responses(story_id, sticker_id, created_at desc);
create unique index if not exists story_sticker_poll_one_vote_idx
  on public.story_sticker_responses(story_id, sticker_id, responder_id)
  where option_index is not null;

alter table public.story_sticker_responses enable row level security;
revoke all on public.story_sticker_responses from anon, authenticated;

create or replace function public.zuno_submit_story_sticker_response(
  p_story_id uuid,
  p_sticker_id text,
  p_response_text text default null,
  p_option_index integer default null
) returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_story public.stories%rowtype;
  v_sticker jsonb;
  v_type text;
  v_options jsonb;
  v_count integer;
begin
  if v_user is null then raise exception 'Iniciá sesión para participar.'; end if;
  select * into v_story from public.stories where id = p_story_id and expires_at > now();
  if not found then raise exception 'Esta historia ya no está disponible.'; end if;
  if v_story.user_id = v_user then raise exception 'No podés responder tu propia historia.'; end if;
  if public.zuno_is_blocked_between(v_user, v_story.user_id) then raise exception 'No podés interactuar con esta historia.'; end if;

  select item into v_sticker
    from jsonb_array_elements(coalesce(v_story.metadata->'stickers','[]'::jsonb)) as stickers(item)
   where item->>'id' = p_sticker_id
   limit 1;
  if v_sticker is null then raise exception 'No encontramos esta interacción en la historia.'; end if;
  v_type := v_sticker->>'type';

  if v_type = 'question' then
    if nullif(btrim(v_sticker->>'value'),'') is null then raise exception 'La pregunta no está configurada.'; end if;
    if p_option_index is not null or nullif(btrim(p_response_text),'') is null then
      raise exception 'Escribí una respuesta antes de enviarla.';
    end if;
    if char_length(p_response_text) > 500 then raise exception 'La respuesta es demasiado larga.'; end if;
    insert into public.story_sticker_responses(story_id,sticker_id,responder_id,response_text)
    values(p_story_id,p_sticker_id,v_user,btrim(p_response_text));
    return jsonb_build_object('ok',true,'kind','question');
  elsif v_type = 'poll' then
    if nullif(btrim(v_sticker->>'value'),'') is null then raise exception 'La pregunta de la encuesta no está configurada.'; end if;
    v_options := v_sticker->'options';
    if p_response_text is not null or p_option_index is null
       or jsonb_typeof(v_options) <> 'array'
       or jsonb_array_length(case when jsonb_typeof(v_options) = 'array' then v_options else '[]'::jsonb end) <> 2
       or nullif(btrim(v_options->>0),'') is null or nullif(btrim(v_options->>1),'') is null
       or p_option_index < 0 or p_option_index >= jsonb_array_length(case when jsonb_typeof(v_options) = 'array' then v_options else '[]'::jsonb end) then
      raise exception 'Elegí una opción válida.';
    end if;
    insert into public.story_sticker_responses(story_id,sticker_id,responder_id,option_index)
    values(p_story_id,p_sticker_id,v_user,p_option_index)
    on conflict (story_id,sticker_id,responder_id) where option_index is not null
    do update set option_index = excluded.option_index, created_at = now();
    return jsonb_build_object('ok',true,'kind','poll');
  else
    raise exception 'Este sticker no admite respuestas.';
  end if;
end;
$$;

create or replace function public.zuno_get_story_sticker_results(
  p_story_id uuid,
  p_sticker_id text
) returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_story public.stories%rowtype;
  v_sticker jsonb;
  v_type text;
  v_options jsonb;
  v_counts jsonb;
  v_total integer;
  v_my_vote integer;
  v_responses jsonb;
begin
  if v_user is null then raise exception 'Iniciá sesión para ver los resultados.'; end if;
  select * into v_story from public.stories where id = p_story_id and expires_at > now();
  if not found then raise exception 'Esta historia ya no está disponible.'; end if;
  if public.zuno_is_blocked_between(v_user, v_story.user_id) then raise exception 'No podés ver esta interacción.'; end if;
  select item into v_sticker
    from jsonb_array_elements(coalesce(v_story.metadata->'stickers','[]'::jsonb)) as stickers(item)
   where item->>'id' = p_sticker_id limit 1;
  if v_sticker is null then raise exception 'No encontramos esta interacción.'; end if;
  v_type := v_sticker->>'type';

  if v_type = 'poll' then
    v_options := case when jsonb_typeof(v_sticker->'options') = 'array' then v_sticker->'options' else '[]'::jsonb end;
    select coalesce(jsonb_agg(jsonb_build_object('option_index',n,'count',coalesce(c.cnt,0)) order by n),'[]'::jsonb)
      into v_counts
      from generate_series(0,jsonb_array_length(v_options)-1) as gs(n)
      left join (select option_index,count(*)::int cnt from public.story_sticker_responses
                 where story_id=p_story_id and sticker_id=p_sticker_id and option_index is not null
                 group by option_index) c on c.option_index=n;
    select count(*)::int into v_total from public.story_sticker_responses
      where story_id=p_story_id and sticker_id=p_sticker_id and option_index is not null;
    select option_index into v_my_vote from public.story_sticker_responses
      where story_id=p_story_id and sticker_id=p_sticker_id and responder_id=v_user and option_index is not null;
    if v_story.user_id = v_user then
      select coalesce(jsonb_agg(jsonb_build_object('option_index',r.option_index,'user_id',r.responder_id,
        'username',p.username,'display_name',p.display_name) order by r.created_at desc),'[]'::jsonb)
        into v_responses
        from public.story_sticker_responses r join public.profiles p on p.id=r.responder_id
       where r.story_id=p_story_id and r.sticker_id=p_sticker_id and r.option_index is not null;
    else v_responses := '[]'::jsonb; end if;
    return jsonb_build_object('kind','poll','options',v_options,'counts',v_counts,'total',v_total,
      'my_vote',v_my_vote,'voters',v_responses,'is_owner',v_story.user_id=v_user);
  elsif v_type = 'question' then
    if v_story.user_id = v_user then
      select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'response_text',r.response_text,
        'user_id',r.responder_id,'username',p.username,'display_name',p.display_name,'created_at',r.created_at)
        order by r.created_at desc),'[]'::jsonb)
        into v_responses
        from public.story_sticker_responses r join public.profiles p on p.id=r.responder_id
       where r.story_id=p_story_id and r.sticker_id=p_sticker_id and r.response_text is not null;
    else
      v_responses := '[]'::jsonb;
    end if;
    return jsonb_build_object('kind','question','responses',v_responses,'is_owner',v_story.user_id=v_user);
  end if;
  raise exception 'Este sticker no admite resultados.';
end;
$$;

revoke all on function public.zuno_submit_story_sticker_response(uuid,text,text,integer) from public, anon;
revoke all on function public.zuno_get_story_sticker_results(uuid,text) from public, anon;
grant execute on function public.zuno_submit_story_sticker_response(uuid,text,text,integer) to authenticated;
grant execute on function public.zuno_get_story_sticker_results(uuid,text) to authenticated;

-- Notify the story owner when someone answers an open question sticker.
create or replace function public.zuno_notify_story_question_response()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_owner uuid;
  v_story_expires timestamptz;
  v_actor_name text;
begin
  if new.response_text is null then return new; end if;
  select s.user_id, s.expires_at into v_owner, v_story_expires
    from public.stories s where s.id = new.story_id;
  if v_owner is null or v_owner = new.responder_id or v_story_expires <= now() then return new; end if;
  select coalesce(nullif(display_name,''),nullif(username,''),'Alguien')
    into v_actor_name from public.profiles where id = new.responder_id;
  if not public.zuno_is_blocked_between(new.responder_id,v_owner) then
    insert into public.notifications(recipient_id,actor_id,notification_type,entity_id,title,body,metadata)
    values(v_owner,new.responder_id,'story_question_response',new.story_id,
      'Nueva respuesta a tu pregunta',
      coalesce(v_actor_name,'Alguien') || ' respondió a tu sticker de preguntas',
      jsonb_build_object('story_id',new.story_id,'sticker_id',new.sticker_id,'response_id',new.id));
  end if;
  return new;
end;
$$;

revoke all on function public.zuno_notify_story_question_response() from public, anon, authenticated;
drop trigger if exists zuno_story_question_response_notification on public.story_sticker_responses;
create trigger zuno_story_question_response_notification
  after insert on public.story_sticker_responses
  for each row execute function public.zuno_notify_story_question_response();
