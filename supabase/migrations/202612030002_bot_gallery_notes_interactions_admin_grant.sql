-- ZUNO: multiple bot profile photos, contextual note interactions and explicit admin access repair.
begin;

-- Keep this migration self-contained even if the earlier draft migration has not been applied.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('zuno-bot-avatars', 'zuno-bot-avatars', true, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ZUNO admins upload bot avatars" on storage.objects;
create policy "ZUNO admins upload bot avatars" on storage.objects for insert to authenticated
with check (bucket_id = 'zuno-bot-avatars' and public.zuno_is_admin());
drop policy if exists "ZUNO admins update bot avatars" on storage.objects;
create policy "ZUNO admins update bot avatars" on storage.objects for update to authenticated
using (bucket_id = 'zuno-bot-avatars' and public.zuno_is_admin())
with check (bucket_id = 'zuno-bot-avatars' and public.zuno_is_admin());
drop policy if exists "ZUNO admins delete bot avatars" on storage.objects;
create policy "ZUNO admins delete bot avatars" on storage.objects for delete to authenticated
using (bucket_id = 'zuno-bot-avatars' and public.zuno_is_admin());

create table if not exists public.zuno_note_replies (
  note_user_id uuid primary key references public.zuno_notes(user_id) on delete cascade,
  note_created_at timestamptz not null,
  bot_id uuid not null references public.zuno_bots(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 160),
  created_at timestamptz not null default now()
);
alter table public.zuno_note_replies enable row level security;
revoke all on public.zuno_note_replies from public, anon, authenticated;
grant select on public.zuno_note_replies to authenticated;
drop policy if exists "Members can read replies on visible notes" on public.zuno_note_replies;
create policy "Members can read replies on visible notes" on public.zuno_note_replies for select to authenticated
using (
  exists (
    select 1 from public.zuno_notes n
    where n.user_id = note_user_id and n.expires_at > now()
      and (n.user_id = auth.uid() or not public.zuno_is_blocked_between(auth.uid(), n.user_id))
  )
);

alter table public.zuno_bots
  add column if not exists avatar_urls jsonb not null default '[]'::jsonb,
  add column if not exists avatar_paths jsonb not null default '[]'::jsonb;

create or replace function public.admin_set_bot_avatar_gallery(
  p_bot_id uuid,
  p_avatar_urls jsonb,
  p_avatar_paths jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_urls jsonb := coalesce(p_avatar_urls, '[]'::jsonb);
  v_paths jsonb := coalesce(p_avatar_paths, '[]'::jsonb);
  v_result jsonb;
begin
  if not public.zuno_is_admin() then
    raise exception 'Admin access required';
  end if;
  if jsonb_typeof(v_urls) <> 'array' or jsonb_typeof(v_paths) <> 'array'
     or jsonb_array_length(v_urls) <> jsonb_array_length(v_paths)
     or jsonb_array_length(v_urls) > 12 then
    raise exception 'La galería debe contener hasta 12 fotos válidas.';
  end if;
  update public.zuno_bots
  set avatar_urls = v_urls,
      avatar_paths = v_paths,
      avatar_url = nullif(v_urls->>0, ''),
      avatar_path = nullif(v_paths->>0, ''),
      updated_at = now()
  where id = p_bot_id;
  if not found then raise exception 'No se encontró el bot'; end if;
  select to_jsonb(b) into v_result from public.zuno_bots b where b.id = p_bot_id;
  return v_result;
end;
$function$;

revoke all on function public.admin_set_bot_avatar_gallery(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.admin_set_bot_avatar_gallery(uuid,jsonb,jsonb) to authenticated;

alter table public.zuno_note_replies
  add column if not exists reaction text not null default '❤️',
  add column if not exists sent_tap boolean not null default false;

create or replace function public.zuno_create_bot_note_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bot_id uuid;
  v_bot_name text;
  v_can_tap boolean := false;
  v_body text;
  v_reaction text;
  v_tap boolean := false;
  v_note text := pg_catalog.lower(pg_catalog.btrim(coalesce(new.note_text, '')));
begin
  select b.id, b.display_name, coalesce(b.can_send_taps, false)
    into v_bot_id, v_bot_name, v_can_tap
  from public.zuno_bots b
  where b.is_active = true
  order by pg_catalog.random()
  limit 1;

  if v_bot_id is null then
    delete from public.zuno_note_replies where note_user_id = new.user_id;
    return new;
  end if;

  if v_note ~ '(quien|quién|anda|alguien|hay alguien|estan|están|está)' then
    v_body := 'Yo ando por acá 👀';
  elsif v_note ~ '(que hacemos|qué hacemos|plan|sale|salimos|pintó|pinto)' then
    v_body := 'Yo me sumo, ¿qué hacemos? 😄';
  elsif v_note ~ '(hola|buenas|buen dia|buen día)' then
    v_body := 'Holaaa, ¿cómo va? 🙌';
  elsif v_note ~ '(aburr|solo|sola|triste|bajon|bajón)' then
    v_body := 'Acá estoy para hacerte compañía 💛';
  elsif v_note ~ '(musica|música|cancion|canción|tema)' then
    v_body := 'Pasame el tema, quiero escucharlo 🎶';
  elsif v_note ~ '(comer|hambre|pizza|mate|cafe|café)' then
    v_body := 'Uff, me re prendí 😋';
  else
    v_body := 'Jajaja, me dio curiosidad eso 👀';
  end if;

  v_reaction := (array['❤️','😂','👀','🔥','🙌','😍'])[1 + pg_catalog.floor(pg_catalog.random() * 6)::integer];
  v_tap := v_can_tap and pg_catalog.random() < 0.25;

  insert into public.zuno_note_replies(note_user_id, note_created_at, bot_id, body, reaction, sent_tap, created_at)
  values (new.user_id, new.created_at, v_bot_id, v_body, v_reaction, v_tap, now())
  on conflict (note_user_id) do update
  set note_created_at = excluded.note_created_at,
      bot_id = excluded.bot_id,
      body = excluded.body,
      reaction = excluded.reaction,
      sent_tap = excluded.sent_tap,
      created_at = excluded.created_at;

  -- Bot taps are real activity notifications and use the existing tap channel,
  -- so they also reach devices through the notifications webhook.
  if v_tap and not exists (
    select 1 from public.notifications n
    where n.recipient_id = new.user_id
      and n.notification_type = 'tap'
      and n.metadata->>'bot_note_created_at' = new.created_at::text
      and n.metadata->>'bot_id' = v_bot_id::text
  ) then
    insert into public.notifications(recipient_id, actor_id, notification_type, entity_id, title, body, metadata)
    values (
      new.user_id, null, 'tap', null,
      coalesce(v_bot_name, 'Un bot de ZUNO') || ' te mandó un tap 🔥',
      'Reaccionó a tu nota',
      jsonb_build_object('is_bot', true, 'bot_id', v_bot_id, 'bot_note_created_at', new.created_at)
    );
  end if;

  return new;
end;
$function$;

drop trigger if exists zuno_note_bot_reply_after_publish on public.zuno_notes;
create trigger zuno_note_bot_reply_after_publish
after insert or update of note_text, created_at on public.zuno_notes
for each row execute function public.zuno_create_bot_note_reply();

-- The account that was granted access uses this exact public username.
insert into public.admin_users(user_id, is_primary)
select p.id, false
from public.profiles p
where lower(btrim(regexp_replace(coalesce(p.username, ''), '^@', ''))) = 'zuno_c5e80709'
on conflict (user_id) do nothing;

-- Reassert the primary admin rule and make the grant resilient to username formatting.
create or replace function public.zuno_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null and (
    exists (select 1 from public.admin_users a where a.user_id = auth.uid())
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and lower(btrim(regexp_replace(coalesce(p.username, ''), '^@', ''))) = 'manu.german'
    )
  );
$function$;
revoke all on function public.zuno_is_admin() from public, anon;
grant execute on function public.zuno_is_admin() to authenticated;

commit;
