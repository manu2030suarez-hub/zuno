-- Notificaciones de preguntas ZUNO Anónimo: respetar el anonimato en web y push Android.
-- Los inserts en public.notifications reutilizan el webhook FCM existente.

create or replace function public.zuno_submit_question(
  p_recipient_username text,
  p_body text,
  p_is_anonymous boolean default true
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
  v_sender_name text;
begin
  if v_sender is null then raise exception 'Debés iniciar sesión para enviar una pregunta.'; end if;
  if char_length(v_body) < 1 or char_length(v_body) > 500 then raise exception 'La pregunta debe tener entre 1 y 500 caracteres.'; end if;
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

  insert into public.zuno_questions(recipient_id, body, is_anonymous)
  values (v_recipient, v_body, coalesce(p_is_anonymous, true))
  returning id into v_question_id;
  insert into public.zuno_question_senders(question_id, sender_id) values (v_question_id, v_sender);

  if coalesce(p_is_anonymous, true) then
    insert into public.notifications(recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
    values (v_recipient, null, 'anonymous_question', v_question_id, 'Nueva pregunta',
            'Alguien te envió una pregunta', jsonb_build_object('is_anonymous', true));
  else
    select coalesce(nullif(display_name, ''), nullif(username, ''), 'Un miembro de ZUNO')
      into v_sender_name from public.profiles where id = v_sender;
    insert into public.notifications(recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
    values (v_recipient, v_sender, 'anonymous_question', v_question_id, 'Nueva pregunta',
            coalesce(v_sender_name, 'Un miembro de ZUNO') || ' te envió una pregunta',
            jsonb_build_object('is_anonymous', false));
  end if;
  return v_question_id;
end;
$$;

create or replace function public.zuno_answer_question(p_question_id uuid, p_answer text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_answer text := trim(coalesce(p_answer, ''));
  v_question public.zuno_questions%rowtype;
  v_sender uuid;
  v_recipient_username text;
begin
  if auth.uid() is null then raise exception 'Debés iniciar sesión.'; end if;
  if char_length(v_answer) < 1 or char_length(v_answer) > 1000 then raise exception 'La respuesta debe tener entre 1 y 1000 caracteres.'; end if;

  update public.zuno_questions
     set answer = v_answer, status = 'answered', answered_at = now()
   where id = p_question_id and recipient_id = auth.uid() and status = 'pending'
   returning * into v_question;
  if not found then raise exception 'La pregunta ya no está disponible.'; end if;

  select sender_id into v_sender from public.zuno_question_senders where question_id = v_question.id;
  select username into v_recipient_username from public.profiles where id = v_question.recipient_id;
  if v_sender is not null then
    insert into public.notifications(recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
    values (v_sender, v_question.recipient_id, 'anonymous_question_answer', v_question.id,
            'Respondieron tu pregunta', 'Tu pregunta recibió una respuesta',
            jsonb_build_object('recipient_username', v_recipient_username, 'is_anonymous', v_question.is_anonymous));
  end if;
end;
$$;

revoke all on function public.zuno_submit_question(text,text,boolean) from public;
revoke all on function public.zuno_answer_question(uuid,text) from public;
grant execute on function public.zuno_submit_question(text,text,boolean) to authenticated;
grant execute on function public.zuno_answer_question(uuid,text) to authenticated;
