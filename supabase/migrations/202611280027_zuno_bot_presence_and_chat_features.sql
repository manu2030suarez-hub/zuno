-- Configurable simulated online presence and bot-chat delivery/read/location metadata.
alter table public.zuno_bots
  add column if not exists online_frequency integer not null default 70
  check (online_frequency between 0 and 100);

create or replace function public.admin_set_bot_online_frequency(
  p_bot_id uuid,
  p_online_frequency integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.zuno_is_admin() then
    raise exception 'Admin access required';
  end if;
  if p_online_frequency is null or p_online_frequency < 0 or p_online_frequency > 100 then
    raise exception 'La frecuencia debe estar entre 0 y 100.';
  end if;
  update public.zuno_bots
  set online_frequency = p_online_frequency, updated_at = now()
  where id = p_bot_id;
  if not found then raise exception 'No se encontró el bot'; end if;
end;
$$;
revoke all on function public.admin_set_bot_online_frequency(uuid,integer) from public, anon, authenticated;
grant execute on function public.admin_set_bot_online_frequency(uuid,integer) to authenticated;

alter table public.zuno_bot_messages
  add column if not exists delivered_at timestamptz,
  add column if not exists read_at timestamptz,
  add column if not exists location_latitude double precision,
  add column if not exists location_longitude double precision,
  add column if not exists location_label text;

alter table public.zuno_bot_messages
  add column if not exists hidden_at timestamptz;

create or replace function public.hide_zuno_bot_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Debés iniciar sesión.'; end if;
  update public.zuno_bot_messages m
  set hidden_at = now()
  where m.id = p_message_id
    and exists (
      select 1 from public.zuno_bot_conversations c
      where c.id = m.conversation_id and c.user_id = auth.uid()
    );
  if not found then raise exception 'No se encontró el mensaje o no tenés acceso.'; end if;
end;
$$;
revoke all on function public.hide_zuno_bot_message(uuid) from public, anon;
grant execute on function public.hide_zuno_bot_message(uuid) to authenticated;
