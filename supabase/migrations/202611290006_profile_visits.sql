-- ZUNO: private profile visit tracking and visit notifications.
create table if not exists public.profile_visits (
  id uuid primary key default gen_random_uuid(),
  profile_owner_id uuid not null references public.profiles(id) on delete cascade,
  visitor_id uuid not null references public.profiles(id) on delete cascade,
  visited_at timestamptz not null default now(),
  constraint profile_visits_not_self check (profile_owner_id <> visitor_id)
);

create index if not exists profile_visits_owner_time_idx
  on public.profile_visits (profile_owner_id, visited_at desc);
create index if not exists profile_visits_owner_visitor_idx
  on public.profile_visits (profile_owner_id, visitor_id);

alter table public.profile_visits enable row level security;
revoke all on public.profile_visits from anon, authenticated;

create or replace function public.zuno_record_profile_visit(p_profile_owner_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visitor_id uuid := auth.uid();
  v_visited_at timestamptz := now();
begin
  if v_visitor_id is null or p_profile_owner_id is null
     or p_profile_owner_id = v_visitor_id then
    return false;
  end if;

  if not exists (select 1 from public.profiles where id = p_profile_owner_id) then
    return false;
  end if;

  if public.zuno_is_blocked_between(p_profile_owner_id, v_visitor_id) then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtext(v_visitor_id::text), hashtext(p_profile_owner_id::text));

  if exists (
    select 1 from public.profile_visits
     where profile_owner_id = p_profile_owner_id
       and visitor_id = v_visitor_id
       and visited_at > v_visited_at - interval '24 hours'
  ) then
    return false;
  end if;

  insert into public.profile_visits (profile_owner_id, visitor_id, visited_at)
  values (p_profile_owner_id, v_visitor_id, v_visited_at);

  insert into public.notifications
    (recipient_id, actor_id, notification_type, title, body, metadata)
  values
    (p_profile_owner_id, v_visitor_id, 'profile_visit',
     'Nueva visita a tu perfil', 'Visitó tu perfil',
     jsonb_build_object('visited_at', v_visited_at));

  return true;
end;
$$;

revoke all on function public.zuno_record_profile_visit(uuid) from public, anon;
grant execute on function public.zuno_record_profile_visit(uuid) to authenticated;

create or replace function public.zuno_get_my_profile_visit_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_total bigint := 0;
  v_unique bigint := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select count(*), count(distinct visitor_id)
    into v_total, v_unique
    from public.profile_visits
   where profile_owner_id = v_user_id;

  return jsonb_build_object(
    'total_visits', v_total,
    'unique_visitors', v_unique
  );
end;
$$;

revoke all on function public.zuno_get_my_profile_visit_stats() from public, anon;
grant execute on function public.zuno_get_my_profile_visit_stats() to authenticated;
