-- ZUNO public notes: one short note per account, visible to all signed-in members for 24 hours.
create table if not exists public.zuno_notes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  note_text text not null check (char_length(note_text) between 1 and 60),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);
create index if not exists zuno_notes_expiry_idx on public.zuno_notes(expires_at desc);
alter table public.zuno_notes enable row level security;
revoke all on public.zuno_notes from anon, authenticated;
grant select, insert, update, delete on public.zuno_notes to authenticated;

drop policy if exists "Members can read active public notes" on public.zuno_notes;
create policy "Members can read active public notes"
on public.zuno_notes for select to authenticated
using (auth.uid() = user_id or (expires_at > now() and not public.zuno_is_blocked_between(auth.uid(), user_id)));

drop policy if exists "Members can create their own public note" on public.zuno_notes;
create policy "Members can create their own public note"
on public.zuno_notes for insert to authenticated
with check (auth.uid() = user_id and char_length(note_text) between 1 and 60
  and expires_at > now() and expires_at <= now() + interval '24 hours 5 minutes');

drop policy if exists "Members can update their own public note" on public.zuno_notes;
create policy "Members can update their own public note"
on public.zuno_notes for update to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id and char_length(note_text) between 1 and 60
  and expires_at > now() and expires_at <= now() + interval '24 hours 5 minutes');

drop policy if exists "Members can delete their own public note" on public.zuno_notes;
create policy "Members can delete their own public note"
on public.zuno_notes for delete to authenticated
using (auth.uid() = user_id);

alter table public.zuno_notes replica identity full;
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='zuno_notes') then
    alter publication supabase_realtime add table public.zuno_notes;
  end if;
end $$;
