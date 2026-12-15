-- ZUNO admin activity: registrations, successful logins and APK download clicks.
begin;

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
    'incoming_call', 'anonymous_question', 'anonymous_question_answer',
    'new_registration', 'new_login', 'apk_download_click'
  ));

create or replace function public.zuno_notify_admin_new_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_label text;
  v_platform text;
begin
  v_label := coalesce(nullif(btrim(new.display_name), ''), nullif(btrim(new.username), ''), 'Un usuario');
  select coalesce(raw_user_meta_data->>'zuno_platform', 'web')
    into v_platform
    from auth.users
    where id = new.id;
  v_platform := coalesce(v_platform, 'web');
  if v_platform not in ('web', 'android_app') then v_platform := 'web'; end if;

  insert into public.notifications (
    recipient_id, actor_id, notification_type, title, body, metadata
  )
  select
    a.user_id,
    new.id,
    'new_registration',
    'Nuevo registro en ZUNO',
    v_label || ' se registró desde ' || case when v_platform = 'android_app' then 'la aplicación Android' else 'la web' end || '.',
    jsonb_build_object(
      'username', new.username,
      'display_name', new.display_name,
      'platform', v_platform,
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
  for each row execute function public.zuno_notify_admin_new_registration();

create or replace function public.zuno_log_admin_login(p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_label text;
  v_platform text := case when p_platform = 'android_app' then 'android_app' else 'web' end;
  v_username text;
begin
  if v_user_id is null then
    raise exception 'Se requiere una sesión iniciada.';
  end if;

  select coalesce(nullif(btrim(display_name), ''), nullif(btrim(username), ''), 'Un usuario'), username
    into v_label, v_username
    from public.profiles
    where id = v_user_id;

  insert into public.notifications (
    recipient_id, actor_id, notification_type, title, body, metadata
  )
  select
    a.user_id,
    v_user_id,
    'new_login',
    'Nuevo inicio de sesión',
    v_label || ' inició sesión desde ' || case when v_platform = 'android_app' then 'la aplicación Android.' else 'la web.' end,
    jsonb_build_object('username', v_username, 'platform', v_platform, 'logged_in_at', now())
  from public.admin_users a
  where a.user_id <> v_user_id;
end;
$function$;

revoke all on function public.zuno_log_admin_login(text) from public, anon;
grant execute on function public.zuno_log_admin_login(text) to authenticated;

create or replace function public.zuno_log_admin_apk_download_click(p_session_id text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_platform text := case when p_platform = 'android_app' then 'android_app' else 'web' end;
  v_label text := 'Un visitante';
  v_username text;
begin
  if p_session_id is null or length(p_session_id) < 12 or length(p_session_id) > 80 then
    raise exception 'Identificador de sesión no válido.';
  end if;

  if v_user_id is not null then
    select coalesce(nullif(btrim(display_name), ''), nullif(btrim(username), ''), 'Un usuario'), username
      into v_label, v_username
      from public.profiles
      where id = v_user_id;
  end if;

  if exists (
    select 1 from public.notifications n
    where n.notification_type = 'apk_download_click'
      and n.metadata->>'session_id' = p_session_id
      and n.created_at > now() - interval '30 minutes'
  ) then
    return;
  end if;

  insert into public.notifications (
    recipient_id, actor_id, notification_type, title, body, metadata
  )
  select
    a.user_id,
    v_user_id,
    'apk_download_click',
    'Clic en descarga de la APK',
    v_label || ' hizo clic en Descargar ZUNO desde ' || case when v_platform = 'android_app' then 'Android.' else 'la web.' end,
    jsonb_build_object(
      'username', v_username,
      'platform', v_platform,
      'session_id', p_session_id,
      'clicked_at', now()
    )
  from public.admin_users a
  where a.user_id is distinct from v_user_id;
end;
$function$;

revoke all on function public.zuno_log_admin_apk_download_click(text, text) from public;
grant execute on function public.zuno_log_admin_apk_download_click(text, text) to anon, authenticated;

commit;
