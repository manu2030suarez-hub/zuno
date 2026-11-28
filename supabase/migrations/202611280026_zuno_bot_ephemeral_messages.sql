-- Ephemeral messages for each user's private conversation with a ZUNO bot.
alter table public.zuno_bot_conversations
  add column if not exists ephemeral_duration_minutes integer not null default 0
  check (ephemeral_duration_minutes in (0,10,60,1440,10080));

alter table public.zuno_bot_messages
  add column if not exists expires_at timestamptz;

create or replace function public.set_bot_conversation_ephemeral_duration(
  p_conversation_id uuid,
  p_duration_minutes integer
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
  if p_duration_minutes not in (0,10,60,1440,10080) then
    raise exception 'La duración seleccionada no es válida.';
  end if;

  update public.zuno_bot_conversations
  set ephemeral_duration_minutes = p_duration_minutes,
      updated_at = now()
  where id = p_conversation_id
    and user_id = auth.uid();

  if not found then
    raise exception 'No tenés acceso a esta conversación.';
  end if;
end;
$$;

revoke all on function public.set_bot_conversation_ephemeral_duration(uuid,integer) from public, anon;
grant execute on function public.set_bot_conversation_ephemeral_duration(uuid,integer) to authenticated;

create or replace function public.apply_zuno_bot_message_expiry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_duration integer;
begin
  select c.ephemeral_duration_minutes
    into v_duration
  from public.zuno_bot_conversations c
  where c.id = new.conversation_id;

  if coalesce(v_duration,0) > 0 and new.expires_at is null then
    new.expires_at := now() + make_interval(mins => v_duration);
  end if;
  return new;
end;
$$;

drop trigger if exists zuno_bot_messages_set_expiry on public.zuno_bot_messages;
create trigger zuno_bot_messages_set_expiry
before insert on public.zuno_bot_messages
for each row execute function public.apply_zuno_bot_message_expiry();

create index if not exists zuno_bot_messages_expires_at_idx
  on public.zuno_bot_messages (expires_at)
  where expires_at is not null;

-- Remove expired bot messages promptly; the browser also hides them immediately.
create extension if not exists pg_cron with schema pg_catalog;
select cron.unschedule(jobid)
from cron.job
where jobname = 'zuno-purge-expired-bot-messages';
select cron.schedule(
  'zuno-purge-expired-bot-messages',
  '* * * * *',
  'delete from public.zuno_bot_messages where expires_at is not null and expires_at <= now();'
);
