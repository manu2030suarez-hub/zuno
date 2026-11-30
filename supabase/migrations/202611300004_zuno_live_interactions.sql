-- ZUNO Live: real-time viewer comments and reactions.
create table if not exists public.zuno_live_interactions (
  id uuid primary key default gen_random_uuid(),
  stream_id uuid not null references public.zuno_live_streams(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  interaction_type text not null check (interaction_type in ('comment','heart')),
  body text not null default '',
  created_at timestamptz not null default now(),
  constraint zuno_live_interaction_body_length check (char_length(body) <= 500),
  constraint zuno_live_comment_body_required check (interaction_type <> 'comment' or char_length(trim(body)) > 0)
);

create index if not exists zuno_live_interactions_stream_created_idx
  on public.zuno_live_interactions(stream_id, created_at desc);

alter table public.zuno_live_interactions enable row level security;
drop policy if exists "Authenticated users can read live interactions" on public.zuno_live_interactions;
create policy "Authenticated users can read live interactions"
  on public.zuno_live_interactions for select to authenticated using (
    exists (select 1 from public.zuno_live_streams s where s.id = stream_id and s.status = 'live')
  );
drop policy if exists "Users can add their own live interactions" on public.zuno_live_interactions;
create policy "Users can add their own live interactions"
  on public.zuno_live_interactions for insert to authenticated with check (
    author_id = auth.uid()
    and exists (select 1 from public.zuno_live_streams s where s.id = stream_id and s.status = 'live')
  );
grant select, insert on public.zuno_live_interactions to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'zuno_live_interactions'
  ) then
    alter publication supabase_realtime add table public.zuno_live_interactions;
  end if;
end
$$;
