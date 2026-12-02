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


-- Apply the same rule to calls, profile taps, favorites and private-album requests.
-- These tables have independent RLS and must not rely only on conversation/profile visibility.

drop policy if exists "Call participants can view sessions" on public.call_sessions;
create policy "Call participants can view sessions"
  on public.call_sessions for select to authenticated
  using (
    auth.uid() in (caller_id, callee_id)
    and not public.zuno_is_blocked_between(caller_id, callee_id)
  );

drop policy if exists "Conversation members can start calls" on public.call_sessions;
create policy "Conversation members can start calls"
  on public.call_sessions for insert to authenticated
  with check (
    auth.uid() = caller_id
    and not public.zuno_is_blocked_between(caller_id, callee_id)
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and auth.uid() in (c.member_one, c.member_two)
        and callee_id in (c.member_one, c.member_two)
        and callee_id <> auth.uid()
    )
  );

drop policy if exists "Call participants can update sessions" on public.call_sessions;
create policy "Call participants can update sessions"
  on public.call_sessions for update to authenticated
  using (
    auth.uid() in (caller_id, callee_id)
    and not public.zuno_is_blocked_between(caller_id, callee_id)
  )
  with check (
    auth.uid() in (caller_id, callee_id)
    and not public.zuno_is_blocked_between(caller_id, callee_id)
  );

drop policy if exists "Call participants can view ICE signals" on public.call_signals;
create policy "Call participants can view ICE signals"
  on public.call_signals for select to authenticated
  using (exists (
    select 1 from public.call_sessions s
    where s.id = call_id
      and auth.uid() in (s.caller_id, s.callee_id)
      and not public.zuno_is_blocked_between(s.caller_id, s.callee_id)
  ));

drop policy if exists "Call participants can send ICE signals" on public.call_signals;
create policy "Call participants can send ICE signals"
  on public.call_signals for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.call_sessions s
      where s.id = call_id
        and auth.uid() in (s.caller_id, s.callee_id)
        and not public.zuno_is_blocked_between(s.caller_id, s.callee_id)
    )
  );

drop policy if exists "Members can view their private album requests" on public.private_album_access_requests;
create policy "Members can view their private album requests"
  on public.private_album_access_requests for select to authenticated
  using (
    auth.uid() in (requester_id, owner_id)
    and not public.zuno_is_blocked_between(requester_id, owner_id)
  );

drop policy if exists "Users can view their own favorites" on public.profile_favorites;
create policy "Users can view their own favorites"
  on public.profile_favorites for select to authenticated
  using (
    auth.uid() = user_id
    and not public.zuno_is_blocked_between(user_id, favorite_user_id)
  );

drop policy if exists "Users can add their own favorites" on public.profile_favorites;
create policy "Users can add their own favorites"
  on public.profile_favorites for insert to authenticated
  with check (
    auth.uid() = user_id
    and not public.zuno_is_blocked_between(user_id, favorite_user_id)
  );

drop policy if exists "Users can view taps they sent" on public.profile_taps;
create policy "Users can view taps they sent"
  on public.profile_taps for select to authenticated
  using (
    auth.uid() = user_id
    and not public.zuno_is_blocked_between(user_id, tapped_user_id)
  );

drop policy if exists "Users can send their own taps" on public.profile_taps;
create policy "Users can send their own taps"
  on public.profile_taps for insert to authenticated
  with check (
    auth.uid() = user_id
    and auth.uid() <> tapped_user_id
    and not public.zuno_is_blocked_between(user_id, tapped_user_id)
  );


-- Hide previously stored activity notifications from accounts in a blocked pair.
drop policy if exists "Users can read their own notifications" on public.notifications;
drop policy if exists "zuno_users_read_own_notifications" on public.notifications;
create policy "zuno_users_read_own_notifications"
  on public.notifications for select to authenticated
  using (
    recipient_id = (select auth.uid())
    and (
      actor_id is null
      or not public.zuno_is_blocked_between((select auth.uid()), actor_id)
    )
  );


-- Extend block privacy to profile-photo metadata and private bucket reads.
drop policy if exists "Users can view profile photo metadata" on public.profile_photos;
create policy "Users can view profile photo metadata"
  on public.profile_photos for select to authenticated
  using (
    user_id = auth.uid()
    or not public.zuno_is_blocked_between(auth.uid(), user_id)
  );

drop policy if exists "Users can view ZUNO profile photos" on storage.objects;
create policy "Users can view ZUNO profile photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'zuno-profile-photos'
    and exists (
      select 1
      from public.profile_photos photo
      where photo.storage_path = name
        and (
          photo.user_id = auth.uid()
          or not public.zuno_is_blocked_between(auth.uid(), photo.user_id)
        )
    )
  );

-- Keep chat media unavailable once either conversation participant blocks the other.
drop policy if exists "Chat members can view chat media" on storage.objects;
create policy "Chat members can view chat media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'zuno-chat-media'
    and (
      exists (
        select 1 from public.chat_media_library lib
        where lib.storage_path = name and lib.user_id = auth.uid()
      )
      or exists (
        select 1
        from public.messages m
        join public.conversations c on c.id = m.conversation_id
        where m.media_path = name
          and m.message_type = 'image'
          and auth.uid() in (c.member_one, c.member_two)
          and not public.zuno_is_blocked_between(c.member_one, c.member_two)
      )
    )
  );

-- Blocked accounts cannot inspect one another's old story-view activity.
drop policy if exists "Viewers and story owners can see story views" on public.story_views;
create policy "Viewers and story owners can see story views"
  on public.story_views for select to authenticated
  using (
    not exists (
      select 1 from public.stories s
      where s.id = story_id
        and public.zuno_is_blocked_between(auth.uid(), s.user_id)
    )
    and (
      viewer_id = auth.uid()
      or exists (
        select 1 from public.stories s
        where s.id = story_id and s.user_id = auth.uid()
      )
    )
  );

-- Hide active streams and live comments/reactions from blocked pairs.
drop policy if exists "Authenticated users can view active ZUNO lives" on public.zuno_live_streams;
create policy "Authenticated users can view active ZUNO lives"
  on public.zuno_live_streams for select to authenticated
  using (
    host_id = auth.uid()
    or (status = 'live' and not public.zuno_is_blocked_between(auth.uid(), host_id))
  );

drop policy if exists "Authenticated users can read live interactions" on public.zuno_live_interactions;
create policy "Authenticated users can read live interactions"
  on public.zuno_live_interactions for select to authenticated
  using (
    not public.zuno_is_blocked_between(auth.uid(), author_id)
    and exists (
      select 1 from public.zuno_live_streams s
      where s.id = stream_id
        and (s.status = 'live' or (s.host_id = auth.uid() and s.is_saved = true))
        and not public.zuno_is_blocked_between(auth.uid(), s.host_id)
    )
  );

drop policy if exists "Users can add their own live interactions" on public.zuno_live_interactions;
create policy "Users can add their own live interactions"
  on public.zuno_live_interactions for insert to authenticated
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from public.zuno_live_streams s
      where s.id = stream_id
        and s.status = 'live'
        and not public.zuno_is_blocked_between(auth.uid(), s.host_id)
    )
  );
