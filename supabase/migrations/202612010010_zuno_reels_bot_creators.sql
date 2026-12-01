-- Allow the administrator to publish Reels under a fictional ZUNO bot identity.
-- user_id remains the authenticated publisher/owner for storage and moderation.
-- creator_bot_id controls the public creator identity shown in the Reels feed.

alter table public.zuno_reels
  add column if not exists creator_bot_id uuid references public.zuno_bots(id) on delete cascade;

alter table public.zuno_reels
  add column if not exists remix_of_reel_id uuid references public.zuno_reels(id) on delete set null;

-- Draft soundtrack files share the private Reels bucket.
update storage.buckets
set allowed_mime_types = array[
  'video/mp4','video/webm','video/quicktime',
  'image/jpeg','image/png','image/webp',
  'audio/mpeg','audio/mp4','audio/m4a','audio/x-m4a','audio/aac','audio/ogg','audio/wav','audio/x-wav','audio/webm','audio/flac','audio/aiff','audio/3gpp'
]
where id = 'zuno-reels';

alter table public.zuno_reels
  add column if not exists trim_start_seconds numeric(7,2) not null default 0,
  add column if not exists trim_end_seconds numeric(7,2),
  add column if not exists cover_at_seconds numeric(7,2) not null default 0,
  add column if not exists overlay_text text not null default '',
  add column if not exists soundtrack_path text,
  add column if not exists soundtrack_name text;

alter table public.zuno_reels
  drop constraint if exists zuno_reels_editor_settings_check,
  add constraint zuno_reels_editor_settings_check check (
    trim_start_seconds >= 0
    and (trim_end_seconds is null or trim_end_seconds > trim_start_seconds)
    and cover_at_seconds >= 0
    and char_length(overlay_text) <= 100
    and (soundtrack_path is null or soundtrack_path like user_id::text || '/%')
  );

create index if not exists zuno_reels_remix_source_idx
  on public.zuno_reels (remix_of_reel_id, published_at desc)
  where remix_of_reel_id is not null;

create index if not exists zuno_reels_bot_creator_idx
  on public.zuno_reels (creator_bot_id, published_at desc)
  where creator_bot_id is not null;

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
    or exists (
      select 1 from public.zuno_reels source
      where source.id = remix_of_reel_id
        and source.status = 'published'
        and source.visibility = 'public'
        and source.allow_remix = true
    )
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
    or (public.zuno_is_admin() and exists (
      select 1 from public.zuno_bots b
      where b.id = creator_bot_id and b.is_active = true
    ))
  )
  and (
    remix_of_reel_id is null
    or exists (
      select 1 from public.zuno_reels source
      where source.id = remix_of_reel_id
        and source.status = 'published'
        and source.visibility = 'public'
        and source.allow_remix = true
    )
  )
);

-- Reels are limited to three minutes in both the UI and database.
alter table public.zuno_reels
  drop constraint if exists zuno_reels_duration_limit;
alter table public.zuno_reels
  add constraint zuno_reels_duration_limit
  check (duration_seconds > 0 and duration_seconds <= 180);

drop policy if exists "Members can view reels allowed by visibility" on public.zuno_reels;
create policy "Members can view reels allowed by visibility"
on public.zuno_reels for select to authenticated
using (
  (
    status = 'published'
    and (creator_bot_id is null or exists (
      select 1 from public.zuno_bots b
      where b.id = creator_bot_id and b.is_active = true
    ))
    and (
      visibility = 'public'
      or user_id = auth.uid()
      or (
        visibility = 'connections'
        and creator_bot_id is null
        and exists (
          select 1 from public.connection_requests cr
          where cr.status = 'accepted'
            and ((cr.sender_id = auth.uid() and cr.receiver_id = zuno_reels.user_id)
              or (cr.receiver_id = auth.uid() and cr.sender_id = zuno_reels.user_id))
        )
      )
    )
  )
  or user_id = auth.uid()
);

-- Bot identity affinity is calculated separately from the admin account that uploaded it.
create or replace function public.zuno_reel_feed(p_limit integer default 30)
returns table (reel_id uuid, ranking_score numeric, ranking_reason text)
language sql
volatile
security definer
set search_path = ''
as $$
  with viewer as (
    select auth.uid() as user_id, coalesce(p.interests, '{}'::text[]) as interests
    from public.profiles p where p.id = auth.uid()
  ),
  viewer_events as (
    select e.*, r.user_id as human_creator_id, r.creator_bot_id
    from public.zuno_reel_events e
    join public.zuno_reels r on r.id = e.reel_id
    cross join viewer v
    where e.viewer_id = v.user_id
      and e.created_at > now() - interval '90 days'
  ),
  creator_reel_signals as (
    select case when ve.creator_bot_id is not null then 'bot:' || ve.creator_bot_id::text else 'user:' || ve.human_creator_id::text end as creator_key,
      ve.reel_id,
      coalesce(max(ve.completion_ratio) filter (where ve.event_type = 'watch'), 0) as max_completion,
      bool_or(ve.event_type = 'like') as liked,
      bool_or(ve.event_type = 'comment') as commented,
      bool_or(ve.event_type = 'share') as shared,
      bool_or(ve.event_type = 'save') as saved,
      bool_or(ve.event_type = 'profile_visit') as visited_profile,
      bool_or(ve.event_type = 'follow_creator') as followed,
      bool_or(ve.event_type = 'skip') as skipped,
      bool_or(ve.event_type = 'not_interested') as rejected
    from viewer_events ve
    group by case when ve.creator_bot_id is not null then 'bot:' || ve.creator_bot_id::text else 'user:' || ve.human_creator_id::text end, ve.reel_id
  ),
  creator_affinity as (
    select creator_key,
      sum(
        case when max_completion >= 0.85 then 1.8
             when max_completion >= 0.50 then 0.8
             when max_completion > 0 then 0.25 else 0 end
        + case when liked then 1.5 else 0 end
        + case when commented then 2.0 else 0 end
        + case when shared then 2.2 else 0 end
        + case when saved then 1.8 else 0 end
        + case when visited_profile then 1.0 else 0 end
        + case when followed then 4.0 else 0 end
        - case when skipped then 1.0 else 0 end
        - case when rejected then 2.5 else 0 end
      ) as affinity_score
    from creator_reel_signals
    group by creator_key
  ),
  eligible as (
    select r.*,
      coalesce(ca.affinity_score, 0) as creator_affinity,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.event_type = 'impression'), 0) as impressions,
      coalesce((select count(*) from public.zuno_reel_likes l where l.reel_id = r.id), 0) as likes,
      coalesce((select count(*) from public.zuno_reel_comments c where c.reel_id = r.id), 0) as comments,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.event_type = 'share'), 0) as shares,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.event_type = 'save'), 0) as saves,
      coalesce((select avg(e.completion_ratio) from public.zuno_reel_events e
        where e.reel_id = r.id and e.event_type = 'watch'), 0) as avg_completion,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.viewer_id = v.user_id
          and e.event_type in ('watch','like','comment','share','save','profile_visit')), 0) as my_positive_actions,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.viewer_id = v.user_id
          and e.event_type = 'skip' and e.created_at > now() - interval '14 days'), 0) as my_skips,
      (r.creator_bot_id is null and exists (
        select 1 from public.connection_requests cr
        where cr.status = 'accepted'
          and ((cr.sender_id = v.user_id and cr.receiver_id = r.user_id)
            or (cr.receiver_id = v.user_id and cr.sender_id = r.user_id))
      )) as is_connection,
      exists (select 1 from unnest(r.hashtags) h
        where lower(h) = any(select lower(i) from unnest(v.interests) i)) as topic_match,
      (select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.viewer_id = v.user_id
          and e.event_type = 'not_interested') as rejected_by_me
    from public.zuno_reels r
    cross join viewer v
    left join creator_affinity ca
      on ca.creator_key = case when r.creator_bot_id is not null then 'bot:' || r.creator_bot_id::text else 'user:' || r.user_id::text end
    where r.status = 'published'
      and r.duration_seconds <= 180
      and (r.creator_bot_id is not null or r.user_id <> v.user_id)
      and (r.creator_bot_id is not null or not public.zuno_is_blocked_between(v.user_id, r.user_id))
      and (r.visibility = 'public' or (r.creator_bot_id is null and r.visibility = 'connections' and exists (
        select 1 from public.connection_requests cr
        where cr.status = 'accepted'
          and ((cr.sender_id = v.user_id and cr.receiver_id = r.user_id)
            or (cr.receiver_id = v.user_id and cr.sender_id = r.user_id))
      )))
      and (r.creator_bot_id is null or exists (
        select 1 from public.zuno_bots b where b.id = r.creator_bot_id and b.is_active = true
      ))
  ),
  scored as (
    select e.id,
      (
        least(3.0, ln(1 + e.likes) * 0.55)
        + least(2.5, ln(1 + e.shares) * 0.9)
        + least(1.5, ln(1 + e.saves) * 0.45)
        + least(1.0, ln(1 + e.comments) * 0.25)
        + (e.avg_completion * 3.0)
        + case when e.is_connection then 2.0 else 0 end
        + case when e.topic_match then 2.2 else 0 end
        + least(4.5, greatest(-12.0, e.creator_affinity))
        + least(2.0, e.my_positive_actions * 0.7)
        + greatest(0, 1.8 - extract(epoch from (now() - e.published_at)) / 86400.0 * 0.12)
        + case when e.impressions < 30 then 0.8 else 0 end
        - (e.my_skips * 1.5)
        - (e.rejected_by_me * 100)
        + (random() * 0.35)
      )::numeric as score,
      case
        when e.creator_affinity >= 1.5 then 'Porque te interesó este creador'
        when e.topic_match then 'Porque coincide con tus intereses'
        when e.is_connection then 'De alguien con quien estás conectado'
        when e.my_positive_actions > 0 then 'Basado en tus interacciones'
        when e.impressions < 30 then 'Para descubrir nuevos creadores'
        else 'Recomendado para explorar'
      end as reason
    from eligible e
  )
  select s.id, s.score, s.reason
  from scored s
  where s.score > -50
  order by s.score desc
  limit greatest(1, least(coalesce(p_limit, 30), 60));
$$;

revoke all on function public.zuno_reel_feed(integer) from public, anon;
grant execute on function public.zuno_reel_feed(integer) to authenticated;


-- Bot Reels belong to the bot identity for interaction permissions too.
-- Do not accidentally apply the administrator uploader's block relationships.
drop policy if exists "Members can record their own reel events" on public.zuno_reel_events;
create policy "Members can record their own reel events"
on public.zuno_reel_events for insert to authenticated
with check (
  viewer_id = auth.uid()
  and exists (
    select 1 from public.zuno_reels r
    where r.id = reel_id
      and r.status = 'published'
      and (
        r.visibility = 'public'
        or r.user_id = auth.uid()
        or (
          r.visibility = 'connections'
          and r.creator_bot_id is null
          and exists (
            select 1 from public.connection_requests cr
            where cr.status = 'accepted'
              and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
                or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
          )
        )
      )
      and (
        (r.creator_bot_id is not null and exists (
          select 1 from public.zuno_bots b
          where b.id = r.creator_bot_id and b.is_active = true
        ))
        or (
          r.creator_bot_id is null
          and not public.zuno_is_blocked_between(auth.uid(), r.user_id)
        )
      )
  )
);

drop policy if exists "Members can view reel likes" on public.zuno_reel_likes;
create policy "Members can view reel likes"
on public.zuno_reel_likes for select to authenticated
using (exists (
  select 1 from public.zuno_reels r
  where r.id = reel_id and r.status = 'published'
    and (r.creator_bot_id is not null
      or not public.zuno_is_blocked_between(auth.uid(), r.user_id))
    and (r.visibility = 'public' or r.user_id = auth.uid()
      or (r.creator_bot_id is null and r.visibility = 'connections' and exists (
        select 1 from public.connection_requests cr
        where cr.status = 'accepted'
          and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
            or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
      )))
));

drop policy if exists "Members can like reels as themselves" on public.zuno_reel_likes;
create policy "Members can like reels as themselves"
on public.zuno_reel_likes for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.zuno_reels r
    where r.id = reel_id and r.status = 'published'
      and (r.creator_bot_id is not null
        or not public.zuno_is_blocked_between(auth.uid(), r.user_id))
      and (r.visibility = 'public' or r.user_id = auth.uid()
        or (r.creator_bot_id is null and r.visibility = 'connections' and exists (
          select 1 from public.connection_requests cr
          where cr.status = 'accepted'
            and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
              or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
        )))
  )
);

drop policy if exists "Members can view comments on visible reels" on public.zuno_reel_comments;
create policy "Members can view comments on visible reels"
on public.zuno_reel_comments for select to authenticated
using (exists (
  select 1 from public.zuno_reels r
  where r.id = reel_id and r.status = 'published'
    and (r.creator_bot_id is not null
      or not public.zuno_is_blocked_between(auth.uid(), r.user_id))
    and (r.visibility = 'public' or r.user_id = auth.uid()
      or (r.creator_bot_id is null and r.visibility = 'connections' and exists (
        select 1 from public.connection_requests cr
        where cr.status = 'accepted'
          and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
            or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
      )))
));

drop policy if exists "Members can comment as themselves" on public.zuno_reel_comments;
create policy "Members can comment as themselves"
on public.zuno_reel_comments for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.zuno_reels r
    where r.id = reel_id and r.status = 'published' and r.allow_comments
      and (r.creator_bot_id is not null
        or not public.zuno_is_blocked_between(auth.uid(), r.user_id))
      and (r.visibility = 'public' or r.user_id = auth.uid()
        or (r.creator_bot_id is null and r.visibility = 'connections' and exists (
          select 1 from public.connection_requests cr
          where cr.status = 'accepted'
            and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
              or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
        )))
  )
);

drop policy if exists "Members can save visible reels" on public.zuno_reel_saves;
create policy "Members can save visible reels"
on public.zuno_reel_saves for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.zuno_reels r
    where r.id = reel_id and r.status = 'published'
      and (r.creator_bot_id is not null
        or not public.zuno_is_blocked_between(auth.uid(), r.user_id))
      and (r.visibility = 'public' or r.user_id = auth.uid()
        or (r.creator_bot_id is null and r.visibility = 'connections' and exists (
          select 1 from public.connection_requests cr
          where cr.status = 'accepted'
            and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
              or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
        )))
  )
);

drop policy if exists "Members can view media for visible reels" on storage.objects;
create policy "Members can view media for visible reels"
on storage.objects for select to authenticated
using (
  (
    bucket_id = 'zuno-reels'
    and exists (
      select 1 from public.zuno_reels r
      where (r.video_path = name or r.cover_path = name)
        and r.status = 'published'
        and (r.creator_bot_id is not null
          or not public.zuno_is_blocked_between(auth.uid(), r.user_id))
        and (r.visibility = 'public' or r.user_id = auth.uid()
          or (r.creator_bot_id is null and r.visibility = 'connections' and exists (
            select 1 from public.connection_requests cr
            where cr.status = 'accepted'
              and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
                or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
          )))
    )
  )
  or (bucket_id = 'zuno-reels' and (storage.foldername(name))[1] = auth.uid()::text)
);
