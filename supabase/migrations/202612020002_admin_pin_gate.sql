-- Server-side PIN gate for the primary ZUNO administrator.
create table if not exists public.zuno_admin_pin_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  failed_attempts integer not null default 0,
  window_started_at timestamptz not null default now(),
  locked_until timestamptz
);
alter table public.zuno_admin_pin_attempts enable row level security;
revoke all on public.zuno_admin_pin_attempts from anon, authenticated;

create or replace function public.zuno_admin_pin_attempt(p_user_id uuid, p_success boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.zuno_admin_pin_attempts%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Not allowed';
  end if;
  insert into public.zuno_admin_pin_attempts(user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;
  select * into v_row from public.zuno_admin_pin_attempts where user_id = p_user_id for update;
  if v_row.locked_until is not null and v_row.locked_until > now() then
    return jsonb_build_object('allowed', false, 'locked_until', v_row.locked_until);
  end if;
  if p_success then
    update public.zuno_admin_pin_attempts
       set failed_attempts = 0, window_started_at = now(), locked_until = null
     where user_id = p_user_id;
    return jsonb_build_object('allowed', true);
  end if;
  if v_row.window_started_at < now() - interval '15 minutes' then
    v_row.failed_attempts := 0;
    v_row.window_started_at := now();
  end if;
  v_row.failed_attempts := v_row.failed_attempts + 1;
  update public.zuno_admin_pin_attempts
     set failed_attempts = v_row.failed_attempts,
         window_started_at = v_row.window_started_at,
         locked_until = case when v_row.failed_attempts >= 5 then now() + interval '30 minutes' else null end
   where user_id = p_user_id;
  return jsonb_build_object(
    'allowed', false,
    'remaining_attempts', greatest(0, 5 - v_row.failed_attempts),
    'locked_until', case when v_row.failed_attempts >= 5 then now() + interval '30 minutes' else null end
  );
end;
$$;
revoke all on function public.zuno_admin_pin_attempt(uuid, boolean) from public, anon, authenticated;
grant execute on function public.zuno_admin_pin_attempt(uuid, boolean) to service_role;
