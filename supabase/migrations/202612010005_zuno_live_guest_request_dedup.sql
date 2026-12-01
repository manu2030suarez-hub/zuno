-- Prevent duplicate pending join requests from the same account for one Live.
-- Keep the newest request and close older duplicates before adding the unique index.
with ranked as (
  select id,
         row_number() over (
           partition by stream_id, guest_id
           order by created_at desc, id desc
         ) as request_rank
  from public.zuno_live_guest_invites
  where status = 'requested'
)
update public.zuno_live_guest_invites as invites
set status = 'cancelled',
    responded_at = coalesce(invites.responded_at, now())
from ranked
where invites.id = ranked.id
  and ranked.request_rank > 1;

create unique index if not exists zuno_live_guest_invites_one_pending_per_guest
  on public.zuno_live_guest_invites (stream_id, guest_id)
  where status = 'requested';
