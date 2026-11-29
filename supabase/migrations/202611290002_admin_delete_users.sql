-- ZUNO · Eliminación definitiva y auditada de cuentas desde administración
begin;

create or replace function public.admin_delete_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin uuid := auth.uid();
  v_username text;
  v_primary boolean := false;
begin
  if v_admin is null or not public.zuno_is_admin() then
    raise exception 'No autorizado.';
  end if;
  if p_user_id is null then
    raise exception 'No se indicó la cuenta que querés eliminar.';
  end if;
  if p_user_id = v_admin then
    raise exception 'No podés eliminar tu propia cuenta desde administración.';
  end if;

  select lower(coalesce(p.username,'')), coalesce(a.is_primary,false)
    into v_username, v_primary
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join public.admin_users a on a.user_id = u.id
  where u.id = p_user_id;

  if not found then
    raise exception 'No se encontró esa cuenta.';
  end if;
  if v_primary or v_username = 'manu.german' then
    raise exception 'La cuenta del administrador principal está protegida y no se puede eliminar.';
  end if;

  insert into public.admin_moderation_audit(admin_user_id, target_user_id, action, details)
  values (v_admin, p_user_id, 'user_account_deleted',
    jsonb_build_object('username', v_username, 'deleted_at', now()));

  -- El borrado en auth.users activa las reglas ON DELETE configuradas
  -- en las tablas relacionadas y revoca inmediatamente las sesiones.
  delete from auth.users where id = p_user_id;
  if not found then
    raise exception 'No se pudo eliminar la cuenta.';
  end if;
end;
$function$;

revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

commit;
