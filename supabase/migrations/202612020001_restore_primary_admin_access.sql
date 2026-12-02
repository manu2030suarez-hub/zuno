-- Restore the permanent primary administrator even if the profile username
-- was assigned after the original admin-access migration ran.
begin;

insert into public.admin_users(user_id, is_primary)
select p.id, true
from public.profiles p
where lower(btrim(regexp_replace(coalesce(p.username, ''), '^@', ''))) = 'manu.german'
on conflict (user_id) do update set is_primary = true;

-- Keep the primary account recognizable from its canonical profile username.
-- This also repairs access if the admin_users row was missing at migration time.
create or replace function public.zuno_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null and (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and lower(btrim(regexp_replace(coalesce(p.username, ''), '^@', ''))) = 'manu.german'
    )
  );
$function$;

revoke all on function public.zuno_is_admin() from public, anon;
grant execute on function public.zuno_is_admin() to authenticated;

commit;
