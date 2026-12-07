-- ZUNO Anónimo: preguntas registradas con identidad opcional.
-- La identidad del remitente se guarda separada para que nunca pueda leerse
-- directamente desde la bandeja del destinatario.

alter table public.profiles
  add column if not exists anonymous_questions_enabled boolean not null default true;

create table if not exists public.zuno_questions (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 500),
  is_anonymous boolean not null default true,
  answer text,
  status text not null default 'pending' check (status in ('pending','answered')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  constraint zuno_questions_answer_state check (
    (status = 'pending' and answer is null and answered_at is null)
    or (status = 'answered' and answer is not null and answered_at is not null)
  )
);

create table if not exists public.zuno_question_senders (
  question_id uuid primary key references public.zuno_questions(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade
);

create index if not exists zuno_questions_recipient_created_idx
  on public.zuno_questions(recipient_id, created_at desc);
create index if not exists zuno_question_senders_sender_idx
  on public.zuno_question_senders(sender_id);

alter table public.zuno_questions enable row level security;
alter table public.zuno_question_senders enable row level security;

drop policy if exists "Recipients can read their ZUNO questions" on public.zuno_questions;
create policy "Recipients can read their ZUNO questions"
  on public.zuno_questions for select to authenticated
  using (recipient_id = (select auth.uid()));

-- Deliberately no client SELECT policy on zuno_question_senders.
-- The sender mapping is only exposed by a controlled RPC for non-anonymous questions.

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
begin
  if v_sender is null then
    raise exception 'Debés iniciar sesión para enviar una pregunta.';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 500 then
    raise exception 'La pregunta debe tener entre 1 y 500 caracteres.';
  end if;
  select id into v_recipient
    from public.profiles
   where lower(username) = lower(trim(coalesce(p_recipient_username, '')))
     and anonymous_questions_enabled = true
   limit 1;
  if v_recipient is null then
    raise exception 'Este perfil no está recibiendo preguntas o no existe.';
  end if;
  if v_recipient = v_sender then
    raise exception 'No podés enviarte preguntas a tu propio perfil.';
  end if;
  if public.zuno_is_blocked_between(v_sender, v_recipient) then
    raise exception 'No podés enviar preguntas a este perfil.';
  end if;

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

  insert into public.zuno_questions(recipient_id, body, is_anonymous)
  values (v_recipient, v_body, coalesce(p_is_anonymous, true))
  returning id into v_question_id;

  insert into public.zuno_question_senders(question_id, sender_id)
  values (v_question_id, v_sender);

  return v_question_id;
end;
$$;

create or replace function public.zuno_get_question_inbox()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', q.id,
      'body', q.body,
      'is_anonymous', q.is_anonymous,
      'answer', q.answer,
      'status', q.status,
      'created_at', q.created_at,
      'answered_at', q.answered_at,
      'sender', case
        when q.is_anonymous then null
        else jsonb_build_object(
          'id', p.id,
          'username', p.username,
          'display_name', p.display_name,
          'avatar_url', p.avatar_url
        )
      end
    ) order by q.created_at desc
  ), '[]'::jsonb)
  from public.zuno_questions q
  left join public.zuno_question_senders s on s.question_id = q.id
  left join public.profiles p on p.id = s.sender_id
  where q.recipient_id = auth.uid();
$$;

create or replace function public.zuno_answer_question(
  p_question_id uuid,
  p_answer text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_answer text := trim(coalesce(p_answer, ''));
begin
  if auth.uid() is null then
    raise exception 'Debés iniciar sesión.';
  end if;
  if char_length(v_answer) < 1 or char_length(v_answer) > 1000 then
    raise exception 'La respuesta debe tener entre 1 y 1000 caracteres.';
  end if;
  update public.zuno_questions
     set answer = v_answer, status = 'answered', answered_at = now()
   where id = p_question_id
     and recipient_id = auth.uid()
     and status = 'pending';
  if not found then
    raise exception 'La pregunta ya no está disponible.';
  end if;
end;
$$;

create or replace function public.zuno_delete_question(p_question_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Debés iniciar sesión.';
  end if;
  delete from public.zuno_questions
   where id = p_question_id and recipient_id = auth.uid();
  if not found then
    raise exception 'La pregunta ya no está disponible.';
  end if;
end;
$$;

revoke all on function public.zuno_submit_question(text,text,boolean) from public;
revoke all on function public.zuno_get_question_inbox() from public;
revoke all on function public.zuno_answer_question(uuid,text) from public;
revoke all on function public.zuno_delete_question(uuid) from public;
grant execute on function public.zuno_submit_question(text,text,boolean) to authenticated;
grant execute on function public.zuno_get_question_inbox() to authenticated;
grant execute on function public.zuno_answer_question(uuid,text) to authenticated;
grant execute on function public.zuno_delete_question(uuid) to authenticated;
