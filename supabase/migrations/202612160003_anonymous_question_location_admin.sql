-- Ubicación opcional de preguntas anónimas, visible únicamente para administración.
begin;

alter table public.zuno_questions
  add column if not exists sender_latitude double precision,
  add column if not exists sender_longitude double precision,
  add column if not exists sender_location_shared_at timestamptz;

alter table public.zuno_questions
  drop constraint if exists zuno_questions_sender_coordinates_check;
alter table public.zuno_questions
  add constraint zuno_questions_sender_coordinates_check check (
    (sender_latitude is null and sender_longitude is null)
    or (
      sender_latitude between -90 and 90
      and sender_longitude between -180 and 180
    )
  );

drop function if exists public.zuno_submit_question(text,text,boolean);
create or replace function public.zuno_submit_question(
  p_recipient_username text,
  p_body text,
  p_is_anonymous boolean default true,
  p_sender_latitude double precision default null,
  p_sender_longitude double precision default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sender uuid := auth.uid();
  v_recipient uuid;
  v_question_id uuid;
  v_body text := trim(coalesce(p_body, ''));
  v_count integer;
  v_lat double precision := p_sender_latitude;
  v_lon double precision := p_sender_longitude;
begin
  if v_sender is null then raise exception 'Debés iniciar sesión para enviar una pregunta.'; end if;
  if char_length(v_body) < 1 or char_length(v_body) > 500 then raise exception 'La pregunta debe tener entre 1 y 500 caracteres.'; end if;
  if (v_lat is null) <> (v_lon is null) then raise exception 'La ubicación está incompleta.'; end if;
  if v_lat is not null and (v_lat not between -90 and 90 or v_lon not between -180 and 180) then
    raise exception 'Las coordenadas no son válidas.';
  end if;

  select id into v_recipient from public.profiles
   where lower(username) = lower(trim(coalesce(p_recipient_username, '')))
     and anonymous_questions_enabled = true limit 1;
  if v_recipient is null then raise exception 'Este perfil no está recibiendo preguntas o no existe.'; end if;
  if v_recipient = v_sender then raise exception 'No podés enviarte preguntas a tu propio perfil.'; end if;
  if public.zuno_is_blocked_between(v_sender, v_recipient) then raise exception 'No podés enviar preguntas a este perfil.'; end if;

  select count(*) into v_count from public.zuno_question_senders s
    join public.zuno_questions q on q.id = s.question_id
    where s.sender_id = v_sender and q.created_at > now() - interval '10 minutes';
  if v_count >= 5 then raise exception 'Alcanzaste el límite de preguntas. Probá nuevamente más tarde.'; end if;
  select count(*) into v_count from public.zuno_question_senders s
    join public.zuno_questions q on q.id = s.question_id
    where s.sender_id = v_sender and q.created_at > now() - interval '24 hours';
  if v_count >= 30 then raise exception 'Alcanzaste el límite diario de preguntas.'; end if;

  insert into public.zuno_questions(
    recipient_id, body, is_anonymous, sender_latitude, sender_longitude, sender_location_shared_at
  ) values (
    v_recipient, v_body, coalesce(p_is_anonymous, true), v_lat, v_lon,
    case when v_lat is not null then now() else null end
  ) returning id into v_question_id;

  insert into public.zuno_question_senders(question_id, sender_id) values (v_question_id, v_sender);
  return v_question_id;
end;
$$;

revoke all on function public.zuno_submit_question(text,text,boolean,double precision,double precision) from public, anon;
grant execute on function public.zuno_submit_question(text,text,boolean,double precision,double precision) to authenticated;

create or replace function public.admin_list_question_locations()
returns table(
  question_id uuid,
  question_body text,
  is_anonymous boolean,
  created_at timestamptz,
  recipient_username text,
  sender_username text,
  sender_latitude double precision,
  sender_longitude double precision,
  location_shared_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.zuno_is_admin() then
    raise exception 'No autorizado.';
  end if;
  return query
    select q.id, q.body, q.is_anonymous, q.created_at,
           recipient.username, sender.username,
           q.sender_latitude, q.sender_longitude, q.sender_location_shared_at
      from public.zuno_questions q
      left join public.profiles recipient on recipient.id = q.recipient_id
      left join public.zuno_question_senders s on s.question_id = q.id
      left join public.profiles sender on sender.id = s.sender_id
     where q.sender_latitude is not null and q.sender_longitude is not null
     order by q.created_at desc
     limit 500;
end;
$$;

revoke all on function public.admin_list_question_locations() from public, anon;
grant execute on function public.admin_list_question_locations() to authenticated;

commit;
