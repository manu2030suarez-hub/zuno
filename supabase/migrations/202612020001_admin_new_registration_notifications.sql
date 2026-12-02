-- Notify every authorized ZUNO administrator when a new profile is created.
begin;

-- Keep the existing notification types and add the registration event.
do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%notification_type%'
  loop
    execute format('alter table public.notifications drop constraint %I', v_constraint.conname);
  end loop;
end;
$$;

alter table public.notifications
  add constraint notifications_notification_type_check
  check (notification_type in (
    'favorite', 'tap', 'message', 'bot_message',
    'album_access_request', 'album_access_decision',
    'map_meetup_request', 'map_encounter', 'profile_visit',
    'report_response', 'admin_announcement', 'story_mention',
    'story_question_response', 'live_invite', 'live_guest_request',
    'incoming_call', 'new_registration'
  ));

create or replace function public.zuno_notify_admin_new_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_label text;
begin
  v_label := coalesce(
    nullif(btrim(new.display_name), ''),
    nullif(btrim(new.username), ''),
    'Una persona'
  );

  insert into public.notifications (
    recipient_id,
    actor_id,
    notification_type,
    title,
    body,
    metadata
  )
  select
    a.user_id,
    new.id,
    'new_registration',
    'Nuevo registro en ZUNO',
    v_label || ' se registró en ZUNO',
    jsonb_build_object(
      'username', new.username,
      'display_name', new.display_name,
      'registered_at', now()
    )
  from public.admin_users a
  where a.user_id <> new.id;

  return new;
end;
$function$;

revoke all on function public.zuno_notify_admin_new_registration() from public, anon, authenticated;

drop trigger if exists zuno_notify_admin_new_registration on public.profiles;
create trigger zuno_notify_admin_new_registration
  after insert on public.profiles
  for each row
  execute function public.zuno_notify_admin_new_registration();

commit;
