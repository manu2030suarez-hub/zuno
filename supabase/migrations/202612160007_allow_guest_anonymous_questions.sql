-- Permitir que visitantes sin cuenta envíen preguntas anónimas.
-- La ubicación sigue siendo opcional y nunca condiciona el envío.

begin;

alter table public.zuno_question_senders
  alter column sender_id drop not null;

create table if not exists public.zuno_guest_question_submissions (
  token_hash text not null,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.zuno_questions(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (token_hash, question_id)
);

alter table public.zuno_guest_question_submissions enable row level security;
revoke all on public.zuno_guest_question_submissions from public, anon, authenticated;

drop function if exists public.zuno_submit_question(text,text,boolean,double precision,double precision);

create or replace function public.zuno_submit_question(
  p_recipient_username text,
  p_body text,
  p_is_anonymous boolean default true,
  p_sender_latitude double precision default null,
  p_sender_longitude double precision default null,
  p_guest_token text default null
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
  v_token_hash text;
begin
  if char_length(v_body) < 1 or char_length(v_body) > 500 then
    raise exception 'La pregunta debe tener entre 1 y 500 caracteres.';
  end if;

  if (v_lat is null) <> (v_lon is null) then
    raise exception 'La ubicación está incompleta.';
  end if;
  if v_lat is not null and (v_lat not between -90 and 90 or v_lon not between -180 and 180) then
    raise exception 'Las coordenadas no son válidas.';
  end if;

  if v_sender is null then
    if coalesce(p_is_anonymous, true) is false then
      raise exception 'Para enviar con tu identidad necesitás iniciar sesión. Podés enviar la pregunta de forma anónima.';
    end if;
    if length(trim(coalesce(p_guest_token, ''))) < 32 or length(trim(p_guest_token)) > 128 then
      raise exception 'No se pudo validar el envío anónimo. Actualizá la página e intentá nuevamente.';
    end if;
    v_token_hash := md5(trim(p_guest_token));
    perform pg_advisory_xact_lock(hashtext(v_token_hash));

    select count(*) into v_count
      from public.zuno_guest_question_submissions
     where token_hash = v_token_hash
       and created_at > now() - interval '10 minutes';
    if v_count >= 3 then
      raise exception 'Alcanzaste el límite de preguntas anónimas. Probá nuevamente más tarde.';
    end if;

    select count(*) into v_count
      from public.zuno_guest_question_submissions
     where token_hash = v_token_hash
       and created_at > now() - interval '24 hours';
    if v_count >= 10 then
      raise exception 'Alcanzaste el límite diario de preguntas anónimas.';
    end if;
  else
    select count(*) into v_count
      from public.zuno_question_senders s
      join public.zuno_questions q on q.id = s.question_id
     where s.sender_id = v_sender
       and q.created_at > now() - interval '10 minutes';
    if v_count >= 5 then
      raise exception 'Alcanzaste el límite de preguntas. Probá nuevamente más tarde.';
    end if;

    select count(*) into v_count
      from public.zuno_question_senders s
      join public.zuno_questions q on q.id = s.question_id
     where s.sender_id = v_sender
       and q.created_at > now() - interval '24 hours';
    if v_count >= 30 then
      raise exception 'Alcanzaste el límite diario de preguntas.';
    end if;
  end if;

  select id into v_recipient
    from public.profiles
   where lower(username) = lower(trim(coalesce(p_recipient_username, '')))
     and anonymous_questions_enabled = true
   limit 1;

  if v_recipient is null then
    raise exception 'Este perfil no está recibiendo preguntas o no existe.';
  end if;
  if v_sender is not null and v_recipient = v_sender then
    raise exception 'No podés enviarte preguntas a tu propio perfil.';
  end if;
  if v_sender is not null and public.zuno_is_blocked_between(v_sender, v_recipient) then
    raise exception 'No podés enviar preguntas a este perfil.';
  end if;

  insert into public.zuno_questions(
    recipient_id, body, is_anonymous,
    sender_latitude, sender_longitude, sender_location_shared_at
  )
  values (
    v_recipient, v_body, coalesce(p_is_anonymous, true),
    v_lat, v_lon, case when v_lat is not null then now() else null end
  )
  returning id into v_question_id;

  if v_sender is not null then
    insert into public.zuno_question_senders(question_id, sender_id)
    values (v_question_id, v_sender);
  else
    insert into public.zuno_guest_question_submissions(token_hash, recipient_id, question_id)
    values (v_token_hash, v_recipient, v_question_id);
  end if;

  if coalesce(p_is_anonymous, true) then
    insert into public.notifications(recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
    values (
      v_recipient, null, 'anonymous_question', v_question_id,
      'Nueva pregunta', 'Alguien te envió una pregunta',
      jsonb_build_object('is_anonymous', true)
    );
  else
    insert into public.notifications(recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
    values (
      v_recipient, v_sender, 'anonymous_question', v_question_id,
      'Nueva pregunta', 'Un miembro de ZUNO te envió una pregunta',
      jsonb_build_object('is_anonymous', false)
    );
  end if;

  return v_question_id;
end;
$$;

revoke all on function public.zuno_submit_question(text,text,boolean,double precision,double precision,text) from public;
grant execute on function public.zuno_submit_question(text,text,boolean,double precision,double precision,text) to anon, authenticated;

commit;
