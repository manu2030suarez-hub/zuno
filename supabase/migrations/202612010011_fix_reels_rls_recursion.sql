-- Fix recursive RLS evaluation when inserting/updating Reels.
-- The previous policies queried public.zuno_reels from a policy on the same table
-- to validate remix_of_reel_id, which can trigger infinite RLS recursion.

create or replace function public.zuno_reel_is_remixable(p_reel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.zuno_reels r
    where r.id = p_reel_id
      and r.status = 'published'
      and r.visibility = 'public'
      and r.allow_remix = true
  );
$$;

revoke all on function public.zuno_reel_is_remixable(uuid) from public, anon;
grant execute on function public.zuno_reel_is_remixable(uuid) to authenticated;

drop policy if exists "Members can create their own reels" on public.zuno_reels;
create policy "Members can create their own reels"
on public.zuno_reels for insert to authenticated
with check (
  user_id = auth.uid()
  and video_path like auth.uid()::text || '/%'
  and (
    creator_bot_id is null
    or (
      public.zuno_is_admin()
      and exists (
        select 1 from public.zuno_bots b
        where b.id = creator_bot_id and b.is_active = true
      )
    )
  )
  and (
    remix_of_reel_id is null
    or public.zuno_reel_is_remixable(remix_of_reel_id)
  )
);

drop policy if exists "Members can update their own reels" on public.zuno_reels;
create policy "Members can update their own reels"
on public.zuno_reels for update to authenticated
using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and video_path like auth.uid()::text || '/%'
  and (
    creator_bot_id is null
    or (
      public.zuno_is_admin()
      and exists (
        select 1 from public.zuno_bots b
        where b.id = creator_bot_id and b.is_active = true
      )
    )
  )
  and (
    remix_of_reel_id is null
    or public.zuno_reel_is_remixable(remix_of_reel_id)
  )
);
