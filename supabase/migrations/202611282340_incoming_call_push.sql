-- Deliver incoming WebRTC calls through FCM.
-- Notification types are intentionally extensible in ZUNO. Do not recreate
-- a restrictive CHECK constraint: other features use additional types.
alter table public.notifications
  drop constraint if exists notifications_notification_type_check;

create or replace function public.zuno_push_incoming_call()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_name text;
begin
  if new.status <> 'ringing' then
    return new;
  end if;

  select coalesce(nullif(display_name,''), nullif(username,''), 'Alguien')
    into v_caller_name
    from public.profiles
   where id = new.caller_id;

  insert into public.notifications
    (recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
  values
    (new.callee_id, new.caller_id, 'incoming_call', new.id,
     case when new.call_type = 'video' then 'Videollamada entrante' else 'Llamada entrante' end,
     coalesce(v_caller_name,'Alguien') ||
       case when new.call_type = 'video' then ' te está haciendo una videollamada.' else ' te está llamando.' end,
     jsonb_build_object(
       'call_type', new.call_type,
       'caller_name', coalesce(v_caller_name,'Alguien'),
       'conversation_id', new.conversation_id
     ));

  return new;
end;
$$;

revoke all on function public.zuno_push_incoming_call() from public, anon, authenticated;

drop trigger if exists zuno_push_incoming_call_insert on public.call_sessions;
create trigger zuno_push_incoming_call_insert
  after insert on public.call_sessions
  for each row
  execute function public.zuno_push_incoming_call();
