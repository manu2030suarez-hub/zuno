-- ZUNO · Gestión segura de miembros administradores
begin;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_users add column if not exists is_primary boolean not null default false;
alter table public.admin_users enable row level security;
revoke all on public.admin_users from public, anon, authenticated;

-- La cuenta principal se identifica por su username y queda protegida incluso
-- si otro administrador intenta revocar su acceso desde el panel.
insert into public.admin_users(user_id, is_primary)
select p.id, true
from public.profiles p
where lower(btrim(p.username)) = 'manu.german'
on conflict (user_id) do update set is_primary = true;

create or replace function public.zuno_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.admin_users a where a.user_id = auth.uid()
  );
$function$;
revoke all on function public.zuno_is_admin() from public, anon;
grant execute on function public.zuno_is_admin() to authenticated;

create or replace function public.admin_list_access_members()
returns table(user_id uuid, username text, display_name text, created_at timestamptz, is_primary boolean)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.zuno_is_admin() then
    raise exception 'No autorizado.';
  end if;
  return query
  select a.user_id, p.username::text, p.display_name::text, a.created_at, a.is_primary
  from public.admin_users a
  left join public.profiles p on p.id = a.user_id
  order by a.is_primary desc, a.created_at asc;
end;
$function$;

create or replace function public.admin_grant_access(p_username text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin uuid := auth.uid();
  v_target uuid;
  v_matches integer;
  v_query text := regexp_replace(btrim(coalesce(p_username,'')), '^@', '');
begin
  if v_admin is null or not public.zuno_is_admin() then
    raise exception 'No autorizado.';
  end if;
  if nullif(v_query, '') is null then
    raise exception 'Escribí el nombre de usuario.';
  end if;

  select count(*) into v_matches
  from public.profiles p
  where lower(p.username) = lower(v_query)
     or lower(p.display_name) = lower(v_query);
  if v_matches = 0 then raise exception 'No se encontró ese usuario.'; end if;
  if v_matches > 1 then raise exception 'Hay varios usuarios con ese nombre. Usá el @usuario exacto.'; end if;

  select p.id into v_target
  from public.profiles p
  where lower(p.username) = lower(btrim(p_username))
     or lower(p.display_name) = lower(btrim(p_username))
  limit 1;

  insert into public.admin_users(user_id, is_primary)
  values (v_target, lower(v_query) = 'manu.german')
  on conflict (user_id) do nothing;

  insert into public.admin_moderation_audit(admin_user_id, target_user_id, action, details)
  values (v_admin, v_target, 'admin_access_granted', jsonb_build_object('username_query', v_query));
  return v_target;
end;
$function$;

create or replace function public.admin_revoke_access(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin uuid := auth.uid();
  v_target_username text;
  v_primary boolean;
begin
  if v_admin is null or not public.zuno_is_admin() then
    raise exception 'No autorizado.';
  end if;

  select a.is_primary, p.username
    into v_primary, v_target_username
  from public.admin_users a
  left join public.profiles p on p.id = a.user_id
  where a.user_id = p_user_id;

  if not found then raise exception 'Ese usuario no tiene acceso administrativo.'; end if;
  if coalesce(v_primary,false) or lower(coalesce(v_target_username,'')) = 'manu.german' then
    raise exception 'El acceso del administrador principal Manu.German es permanente y no se puede revocar.';
  end if;

  delete from public.admin_users where user_id = p_user_id;
  insert into public.admin_moderation_audit(admin_user_id, target_user_id, action, details)
  values (v_admin, p_user_id, 'admin_access_revoked', '{}'::jsonb);
end;
$function$;

revoke all on function public.admin_list_access_members() from public, anon;
revoke all on function public.admin_grant_access(text) from public, anon;
revoke all on function public.admin_revoke_access(uuid) from public, anon;
grant execute on function public.admin_list_access_members() to authenticated;
grant execute on function public.admin_grant_access(text) to authenticated;
grant execute on function public.admin_revoke_access(uuid) to authenticated;

commit;
