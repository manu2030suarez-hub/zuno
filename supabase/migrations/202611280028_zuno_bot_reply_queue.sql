-- Durable queue for bot replies. The scheduled Edge Function worker processes jobs
-- even when the sender has closed ZUNO.
create table if not exists public.zuno_bot_reply_jobs (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.zuno_bot_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  bot_id uuid not null references public.zuno_bots(id) on delete cascade,
  trigger_message_id uuid not null references public.zuno_bot_messages(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (trigger_message_id)
);

create index if not exists zuno_bot_reply_jobs_due_idx
  on public.zuno_bot_reply_jobs(status, run_after, created_at);

alter table public.zuno_bot_reply_jobs enable row level security;
drop policy if exists "Users can read their own bot reply jobs" on public.zuno_bot_reply_jobs;
create policy "Users can read their own bot reply jobs"
  on public.zuno_bot_reply_jobs for select
  to authenticated
  using (user_id = auth.uid());
grant select on public.zuno_bot_reply_jobs to authenticated;

create or replace function public.claim_zuno_bot_reply_job()
returns setof public.zuno_bot_reply_jobs
language sql
security definer
set search_path = ''
as $$
  with candidate as (
    select j.id
    from public.zuno_bot_reply_jobs j
    where (
      (j.status = 'pending' and j.run_after <= now())
      or (j.status = 'processing' and j.locked_at < now() - interval '3 minutes')
    )
      and j.attempts < 8
    order by j.run_after, j.created_at
    for update skip locked
    limit 1
  )
  update public.zuno_bot_reply_jobs j
  set status = 'processing',
      locked_at = now(),
      attempts = j.attempts + 1
  from candidate c
  where j.id = c.id
  returning j.*;
$$;

revoke all on function public.claim_zuno_bot_reply_job() from public, anon, authenticated;
grant execute on function public.claim_zuno_bot_reply_job() to service_role;


-- Every user message automatically enters the durable queue.
create or replace function public.enqueue_zuno_bot_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sender_type <> 'user' then
    return new;
  end if;

  insert into public.zuno_bot_reply_jobs (
    conversation_id, user_id, bot_id, trigger_message_id, status, run_after
  )
  select
    c.id,
    c.user_id,
    c.bot_id,
    new.id,
    'pending',
    now() + make_interval(secs => 5 + floor(random() * 26)::integer)
  from public.zuno_bot_conversations c
  where c.id = new.conversation_id
    and c.deleted_at is null
  on conflict (trigger_message_id) do nothing;

  return new;
end;
$$;

drop trigger if exists zuno_bot_message_enqueue_reply on public.zuno_bot_messages;
create trigger zuno_bot_message_enqueue_reply
after insert on public.zuno_bot_messages
for each row
execute function public.enqueue_zuno_bot_reply();
