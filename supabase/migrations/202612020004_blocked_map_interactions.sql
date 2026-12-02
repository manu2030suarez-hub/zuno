-- Ensure a block also applies to map meetup requests and encounter history.
-- Existing discovery, map markers, stories, notes, visits and chats already filter blocked pairs.

create or replace function public.can_create_map_meetup_request(p_receiver_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() is not null
    and p_receiver_id is not null
    and p_receiver_id <> auth.uid()
    and not public.zuno_is_blocked_between(auth.uid(), p_receiver_id)
    and exists (
      select 1
      from public.user_map_locations sender_location
      where sender_location.user_id = auth.uid()
        and sender_location.map_visible = true
        and sender_location.latitude is not null
        and sender_location.longitude is not null
        and sender_location.updated_at > now() - interval '24 hours'
    )
    and exists (
      select 1
      from public.user_map_locations receiver_location
      where receiver_location.user_id = p_receiver_id
        and receiver_location.map_visible = true
        and receiver_location.latitude is not null
        and receiver_location.longitude is not null
        and receiver_location.updated_at > now() - interval '24 hours'
    );
$$;

revoke all on function public.can_create_map_meetup_request(uuid) from public, anon;
grant execute on function public.can_create_map_meetup_request(uuid) to authenticated;

-- Defense in depth: reject blocked pairs even if an insert path or policy changes later.
create or replace function public.zuno_reject_blocked_map_meetup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.zuno_is_blocked_between(new.sender_id, new.receiver_id) then
    raise exception 'No podés enviar ni gestionar solicitudes de encuentro con una cuenta bloqueada.';
  end if;
  return new;
end;
$$;

revoke all on function public.zuno_reject_blocked_map_meetup() from public, anon, authenticated;

drop policy if exists "Users can invite visible map members" on public.map_meetup_requests;
create policy "Users can invite visible map members"
  on public.map_meetup_requests for insert to authenticated
  with check (
    auth.uid() = sender_id
    and sender_id <> receiver_id
    and not public.zuno_is_blocked_between(sender_id, receiver_id)
  );

drop trigger if exists zuno_reject_blocked_map_meetup on public.map_meetup_requests;
create trigger zuno_reject_blocked_map_meetup
before insert or update of sender_id, receiver_id, status
on public.map_meetup_requests
for each row execute function public.zuno_reject_blocked_map_meetup();

-- Hide existing requests as soon as either participant blocks the other.
drop policy if exists "Participants can read map meetup requests" on public.map_meetup_requests;
create policy "Participants can read map meetup requests"
  on public.map_meetup_requests for select to authenticated
  using (
    auth.uid() in (sender_id, receiver_id)
    and not public.zuno_is_blocked_between(sender_id, receiver_id)
  );

drop policy if exists "Participants can respond to map meetup requests" on public.map_meetup_requests;
create policy "Participants can respond to map meetup requests"
  on public.map_meetup_requests for update to authenticated
  using (
    (
      (auth.uid() = receiver_id and status = 'pending')
      or (auth.uid() = sender_id and status = 'pending')
      or (auth.uid() in (sender_id, receiver_id) and status = 'accepted')
    )
    and not public.zuno_is_blocked_between(sender_id, receiver_id)
  )
  with check (
    (
      (auth.uid() = receiver_id and status in ('accepted','rejected','ignored'))
      or (auth.uid() in (sender_id, receiver_id) and status = 'cancelled')
    )
    and not public.zuno_is_blocked_between(sender_id, receiver_id)
  );

-- Previously recorded map encounters remain stored, but are no longer visible
-- to either participant after a block.
drop policy if exists "Participants can read their map encounters" on public.map_encounters;
create policy "Participants can read their map encounters"
  on public.map_encounters for select to authenticated
  using (
    auth.uid() in (user_one, user_two)
    and not public.zuno_is_blocked_between(user_one, user_two)
  );
