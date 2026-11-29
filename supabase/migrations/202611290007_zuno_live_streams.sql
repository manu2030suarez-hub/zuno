-- ZUNO: directory of currently active live streams.
create table if not exists public.zuno_live_streams (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default '',
  status text not null default 'live' check (status in ('live','ended')),
  provider text,
  room_name text,
  playback_url text,
  thumbnail_url text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  constraint zuno_live_streams_title_length check (char_length(title) <= 100)
);

create index if not exists zuno_live_streams_status_started_idx
  on public.zuno_live_streams (status, started_at desc);
create index if not exists zuno_live_streams_host_status_idx
  on public.zuno_live_streams (host_id, status);

alter table public.zuno_live_streams enable row level security;

drop policy if exists "Authenticated users can view active ZUNO lives" on public.zuno_live_streams;
create policy "Authenticated users can view active ZUNO lives"
  on public.zuno_live_streams for select to authenticated
  using (status = 'live' or host_id = auth.uid());

drop policy if exists "Hosts can create their own ZUNO lives" on public.zuno_live_streams;
create policy "Hosts can create their own ZUNO lives"
  on public.zuno_live_streams for insert to authenticated
  with check (host_id = auth.uid() and status = 'live');

drop policy if exists "Hosts can update their own ZUNO lives" on public.zuno_live_streams;
create policy "Hosts can update their own ZUNO lives"
  on public.zuno_live_streams for update to authenticated
  using (host_id = auth.uid())
  with check (host_id = auth.uid());

grant select, insert, update on public.zuno_live_streams to authenticated;

-- Enable Realtime so the Lives directory updates as streams start or end.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'zuno_live_streams'
  ) then
    alter publication supabase_realtime add table public.zuno_live_streams;
  end if;
end
$$;
