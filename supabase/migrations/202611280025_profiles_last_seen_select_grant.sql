-- Allow authenticated users to read only the activity timestamp.
-- Row-level security and show_online privacy checks remain in place.
grant select (last_seen_at) on table public.profiles to authenticated;
