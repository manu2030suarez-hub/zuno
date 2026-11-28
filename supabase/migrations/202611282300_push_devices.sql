-- ZUNO: secure per-user registration of Android/iOS FCM device tokens.
create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null,
  platform text not null check (platform in ('android', 'ios')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_devices_user_token_unique unique (user_id, token)
);

create index if not exists push_devices_user_idx
  on public.push_devices (user_id, updated_at desc);

alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;
grant select, insert, update, delete on public.push_devices to authenticated;

drop policy if exists "Users read their own push devices" on public.push_devices;
create policy "Users read their own push devices"
  on public.push_devices for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users register their own push devices" on public.push_devices;
create policy "Users register their own push devices"
  on public.push_devices for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users update their own push devices" on public.push_devices;
create policy "Users update their own push devices"
  on public.push_devices for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users remove their own push devices" on public.push_devices;
create policy "Users remove their own push devices"
  on public.push_devices for delete to authenticated
  using (auth.uid() = user_id);
