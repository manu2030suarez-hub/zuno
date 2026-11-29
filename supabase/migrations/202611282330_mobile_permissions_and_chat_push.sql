-- Restore push notifications for direct messages and send one push per completed bot reply.
-- Keep message notifications allowed alongside the working tap notifications.
alter table public.notifications
  drop constraint if exists notifications_notification_type_check;

alter table public.notifications
  add constraint notifications_notification_type_check
  check (notification_type in ('favorite','tap','album_access_request','message'));

-- The app explicitly opted into receiving private chat push notifications.

create or replace function public.zuno_notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recipient uuid;
  v_body text;
begin
  select case
    when c.member_one = new.sender_id then c.member_two
    else c.member_one
  end
  into v_recipient
  from public.conversations c
  where c.id = new.conversation_id
    and new.sender_id in (c.member_one, c.member_two);

  if v_recipient is not null then
    v_body := case coalesce(new.message_type, 'text')
      when 'audio' then 'Te envió un audio'
      when 'image' then 'Te envió una foto'
      when 'video' then 'Te envió un video'
      else 'Te envió un mensaje'
    end;
    perform public.zuno_create_activity_notification(
      v_recipient, new.sender_id, 'message', new.id,
      'Nuevo mensaje', v_body
    );
  end if;
  return new;
end;
$$;

revoke all on function public.zuno_notify_new_message() from public, anon, authenticated;

drop trigger if exists zuno_notify_message_insert on public.messages;
create trigger zuno_notify_message_insert
  after insert on public.messages
  for each row execute function public.zuno_notify_new_message();

-- Keep bot replies private: the lock-screen preview never contains the chat text.
-- zuno-bot-reply inserts one notification after all parts of a reply have been saved.
