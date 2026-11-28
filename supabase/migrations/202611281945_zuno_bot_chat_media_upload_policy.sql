-- Permitir que el propietario de una conversación con un bot suba adjuntos
-- privados a su propia carpeta. La lectura continúa controlada por la política
-- de SELECT ya existente; no se habilita acceso público al bucket.
drop policy if exists "Bot chat owners can upload bot chat media" on storage.objects;
create policy "Bot chat owners can upload bot chat media"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'zuno-chat-media'
  and exists (
    select 1
    from public.zuno_bot_conversations c
    where c.id::text = split_part(name, '/', 1)
      and c.user_id = auth.uid()
      and split_part(name, '/', 2) = auth.uid()::text
      and name like c.id::text || '/' || auth.uid()::text || '/%'
  )
);
