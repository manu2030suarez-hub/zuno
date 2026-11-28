-- Configurable response pacing, independent from conversational intelligence.
alter table public.zuno_bots
  add column if not exists response_difficulty text not null default 'normal'
  check (response_difficulty in ('ahi_esta','rapida','normal','lenta'));

alter table public.zuno_bot_reply_jobs
  add column if not exists typing_started_at timestamptz;

create or replace function public.admin_set_bot_response_difficulty(
  p_bot_id uuid,
  p_response_difficulty text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles
    where id = auth.uid()
      and lower(coalesce(username,'')) = 'manu.german'
  ) then
    raise exception 'No autorizado para modificar bots.';
  end if;

  if p_response_difficulty not in ('ahi_esta','rapida','normal','lenta') then
    raise exception 'Dificultad de respuesta no válida.';
  end if;

  update public.zuno_bots
  set response_difficulty = p_response_difficulty
  where id = p_bot_id;

  if not found then
    raise exception 'No se encontró el bot indicado.';
  end if;
end;
$$;

revoke all on function public.admin_set_bot_response_difficulty(uuid,text) from public;
grant execute on function public.admin_set_bot_response_difficulty(uuid,text) to authenticated;
