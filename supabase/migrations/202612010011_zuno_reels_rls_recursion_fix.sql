-- Fix recursive RLS evaluation when inserting or updating a Reel remix.
-- The policy must not query zuno_reels directly while protecting zuno_reels.
create or replace function public.zuno_reel_remix_source_allowed(p_reel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.zuno_reels source
    where source.id = p_reel_id
      and source.status = 'published'
      and source.visibility = 'public'
      and source.allow_remix = true
  );
$$;

revoke all on function public.zuno_reel_remix_source_allowed(uuid) from public, anon;
grant execute on function public.zuno_reel_remix_source_allowed(uuid) to authenticated;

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
    or public.zuno_reel_remix_source_allowed(remix_of_reel_id)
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
    or public.zuno_reel_remix_source_allowed(remix_of_reel_id)
  )
);
