-- Publicar respuestas de ZUNO Anónimo en el perfil y conservar privacidad por pregunta.
alter table public.zuno_questions
  add column if not exists is_public boolean not null default false;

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
      'is_public', q.is_public,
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

create or replace function public.zuno_set_question_public(
  p_question_id uuid,
  p_is_public boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Debés iniciar sesión.';
  end if;

  update public.zuno_questions
     set is_public = coalesce(p_is_public, false)
   where id = p_question_id
     and recipient_id = auth.uid()
     and status = 'answered';

  if not found then
    raise exception 'La respuesta no está disponible.';
  end if;
end;
$$;

create or replace function public.zuno_get_public_answers(p_username text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'profile', (
      select jsonb_build_object(
        'username', p.username,
        'display_name', p.display_name,
        'avatar_url', p.avatar_url
      )
      from public.profiles p
      where lower(p.username) = lower(trim(coalesce(p_username, '')))
      limit 1
    ),
    'answers', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', q.id,
          'body', q.body,
          'answer', q.answer,
          'is_anonymous', q.is_anonymous,
          'created_at', q.created_at,
          'answered_at', q.answered_at,
          'sender', case
            when q.is_anonymous then null
            else jsonb_build_object(
              'username', sender_profile.username,
              'display_name', sender_profile.display_name,
              'avatar_url', sender_profile.avatar_url
            )
          end
        ) order by q.answered_at desc
      )
      from public.zuno_questions q
      left join public.zuno_question_senders s on s.question_id = q.id
      left join public.profiles sender_profile on sender_profile.id = s.sender_id
      join public.profiles recipient on recipient.id = q.recipient_id
      where lower(recipient.username) = lower(trim(coalesce(p_username, '')))
        and q.status = 'answered'
        and q.is_public = true
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.zuno_set_question_public(uuid,boolean) from public;
revoke all on function public.zuno_get_public_answers(text) from public;
grant execute on function public.zuno_set_question_public(uuid,boolean) to authenticated;
grant execute on function public.zuno_get_public_answers(text) to authenticated;
