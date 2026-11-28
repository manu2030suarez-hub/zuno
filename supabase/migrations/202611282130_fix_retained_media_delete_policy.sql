-- Fix retained-media DELETE policy without exposing retained_chat_messages to clients.
begin;

create or replace function public.zuno_is_retained_chat_media(p_media_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.retained_chat_messages r
    where r.media_path = p_media_path
      and r.retention_until > now()
  );
$$;

revoke all on function public.zuno_is_retained_chat_media(text) from public, anon;
grant execute on function public.zuno_is_retained_chat_media(text) to authenticated;

drop policy if exists "zuno_prevent_delete_retained_chat_media" on storage.objects;
create policy "zuno_prevent_delete_retained_chat_media"
on storage.objects as restrictive
for delete to authenticated
using (
  bucket_id <> 'zuno-chat-media'
  or not public.zuno_is_retained_chat_media(storage.objects.name)
);

commit;
