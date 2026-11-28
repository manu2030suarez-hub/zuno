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
set search_path = ''
as $$
begin
  if not public.zuno_is_admin() then
    raise exception 'Admin access required';
  end if;

  if p_response_difficulty not in ('ahi_esta','rapida','normal','lenta') then
    raise exception 'La dificultad de respuesta indicada no es válida';
  end if;

  update public.zuno_bots
  set response_difficulty = p_response_difficulty, updated_at = now()
  where id = p_bot_id;

  if not found then
    raise exception 'No se encontró el bot';
  end if;
end;
$$;

revoke all on function public.admin_set_bot_response_difficulty(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_set_bot_response_difficulty(uuid,text) to authenticated;
