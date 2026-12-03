-- Bot profile images are public profile assets, uploaded only by verified administrators.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'zuno-bot-avatars',
  'zuno-bot-avatars',
  true,
  5242880,
  array['image/jpeg','image/png','image/webp','image/gif']
)
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ZUNO admins upload bot avatars" on storage.objects;
create policy "ZUNO admins upload bot avatars"
on storage.objects for insert to authenticated
with check (bucket_id = 'zuno-bot-avatars' and public.zuno_is_admin());

drop policy if exists "ZUNO admins update bot avatars" on storage.objects;
create policy "ZUNO admins update bot avatars"
on storage.objects for update to authenticated
using (bucket_id = 'zuno-bot-avatars' and public.zuno_is_admin())
with check (bucket_id = 'zuno-bot-avatars' and public.zuno_is_admin());

drop policy if exists "ZUNO admins delete bot avatars" on storage.objects;
create policy "ZUNO admins delete bot avatars"
on storage.objects for delete to authenticated
using (bucket_id = 'zuno-bot-avatars' and public.zuno_is_admin());

-- One visible bot reply for each current public note. The trigger runs on the
-- server so clients cannot forge a bot identity or insert bot replies.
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
create policy "Members can read replies on visible notes"
on public.zuno_note_replies for select to authenticated
using (
  exists (
    select 1
    from public.zuno_notes n
    where n.user_id = note_user_id
      and n.expires_at > now()
      and (
        n.user_id = auth.uid()
        or not public.zuno_is_blocked_between(auth.uid(), n.user_id)
      )
  )
);

create or replace function public.zuno_create_bot_note_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bot_id uuid;
  v_body text;
begin
  select b.id into v_bot_id
  from public.zuno_bots b
  where b.is_active = true and b.can_initiate = true
  order by pg_catalog.random()
  limit 1;

  if v_bot_id is null then
    delete from public.zuno_note_replies where note_user_id = new.user_id;
    return new;
  end if;

  v_body := (array[
    'Yo, de la nada 😄',
    'Yo ando por acá 👀',
    'Jajaja, me sumo 🙌',
    'Acá estoy 😄'
  ])[1 + pg_catalog.floor(pg_catalog.random() * 4)::integer];

  insert into public.zuno_note_replies(note_user_id, note_created_at, bot_id, body, created_at)
  values (new.user_id, new.created_at, v_bot_id, v_body, now())
  on conflict (note_user_id) do update
  set note_created_at = excluded.note_created_at,
      bot_id = excluded.bot_id,
      body = excluded.body,
      created_at = excluded.created_at;

  return new;
end;
$function$;

drop trigger if exists zuno_note_bot_reply_after_publish on public.zuno_notes;
create trigger zuno_note_bot_reply_after_publish
after insert or update of note_text, created_at on public.zuno_notes
for each row execute function public.zuno_create_bot_note_reply();
