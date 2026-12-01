-- ZUNO Reels: media, interactions and personalized recommendation foundation.
-- Apply in Supabase SQL Editor after reviewing the storage limits of the active plan.

create table if not exists public.zuno_reels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_path text not null unique,
  cover_path text,
  caption text not null default '' check (char_length(caption) <= 2200),
  hashtags text[] not null default '{}',
  duration_seconds numeric(7,2) not null check (duration_seconds > 0 and duration_seconds <= 1200),
  visibility text not null default 'public' check (visibility in ('public','connections','private')),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  allow_comments boolean not null default true,
  allow_remix boolean not null default true,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint zuno_reels_video_owner_path check (video_path like user_id::text || '/%'),
  constraint zuno_reels_cover_owner_path check (cover_path is null or cover_path like user_id::text || '/%')
);

create index if not exists zuno_reels_feed_idx
  on public.zuno_reels (status, visibility, published_at desc);
create index if not exists zuno_reels_creator_idx
  on public.zuno_reels (user_id, published_at desc);
create index if not exists zuno_reels_hashtags_idx
  on public.zuno_reels using gin (hashtags);

create table if not exists public.zuno_reel_events (
  id uuid primary key default gen_random_uuid(),
  reel_id uuid not null references public.zuno_reels(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in (
    'impression','watch','like','comment','share','save',
    'skip','not_interested','profile_visit','follow_creator'
  )),
  watch_ms integer not null default 0 check (watch_ms >= 0),
  completion_ratio numeric(5,4) not null default 0 check (completion_ratio >= 0 and completion_ratio <= 1),
  created_at timestamptz not null default now()
);
create index if not exists zuno_reel_events_viewer_recent_idx
  on public.zuno_reel_events (viewer_id, created_at desc);
create index if not exists zuno_reel_events_reel_type_idx
  on public.zuno_reel_events (reel_id, event_type, created_at desc);

create table if not exists public.zuno_reel_likes (
  reel_id uuid not null references public.zuno_reels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reel_id, user_id)
);
create index if not exists zuno_reel_likes_user_idx on public.zuno_reel_likes(user_id, created_at desc);

create table if not exists public.zuno_reel_comments (
  id uuid primary key default gen_random_uuid(),
  reel_id uuid not null references public.zuno_reels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists zuno_reel_comments_reel_idx on public.zuno_reel_comments(reel_id, created_at desc);

create table if not exists public.zuno_reel_saves (
  reel_id uuid not null references public.zuno_reels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reel_id, user_id)
);

alter table public.zuno_reels enable row level security;
alter table public.zuno_reel_events enable row level security;
alter table public.zuno_reel_likes enable row level security;
alter table public.zuno_reel_comments enable row level security;
alter table public.zuno_reel_saves enable row level security;

revoke all on public.zuno_reels, public.zuno_reel_events, public.zuno_reel_likes,
  public.zuno_reel_comments, public.zuno_reel_saves from anon, authenticated;
grant select, insert, update, delete on public.zuno_reels to authenticated;
grant select, insert on public.zuno_reel_events to authenticated;
grant select, insert, delete on public.zuno_reel_likes to authenticated;
grant select, insert, update, delete on public.zuno_reel_comments to authenticated;
grant select, insert, delete on public.zuno_reel_saves to authenticated;

drop policy if exists "Members can view reels allowed by visibility" on public.zuno_reels;
create policy "Members can view reels allowed by visibility"
on public.zuno_reels for select to authenticated
using (
  (status = 'published' and (
    visibility = 'public'
    or user_id = auth.uid()
    or (visibility = 'connections' and exists (
      select 1 from public.connection_requests cr
      where cr.status = 'accepted'
        and ((cr.sender_id = auth.uid() and cr.receiver_id = zuno_reels.user_id)
          or (cr.receiver_id = auth.uid() and cr.sender_id = zuno_reels.user_id))
    ))
  ))
  or user_id = auth.uid()
);

drop policy if exists "Members can create their own reels" on public.zuno_reels;
create policy "Members can create their own reels"
on public.zuno_reels for insert to authenticated
with check (user_id = auth.uid() and video_path like auth.uid()::text || '/%');

drop policy if exists "Members can update their own reels" on public.zuno_reels;
create policy "Members can update their own reels"
on public.zuno_reels for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Members can delete their own reels" on public.zuno_reels;
create policy "Members can delete their own reels"
on public.zuno_reels for delete to authenticated
using (user_id = auth.uid());

drop policy if exists "Members can record their own reel events" on public.zuno_reel_events;
create policy "Members can record their own reel events"
on public.zuno_reel_events for insert to authenticated
with check (
  viewer_id = auth.uid()
  and exists (select 1 from public.zuno_reels r
    where r.id = reel_id and r.status = 'published'
      and not public.zuno_is_blocked_between(auth.uid(), r.user_id))
);
drop policy if exists "Members can read their own reel events" on public.zuno_reel_events;
create policy "Members can read their own reel events"
on public.zuno_reel_events for select to authenticated
using (viewer_id = auth.uid());

drop policy if exists "Members can view reel likes" on public.zuno_reel_likes;
create policy "Members can view reel likes"
on public.zuno_reel_likes for select to authenticated
using (exists (select 1 from public.zuno_reels r where r.id = reel_id
  and r.status = 'published' and not public.zuno_is_blocked_between(auth.uid(), r.user_id)
  and (r.visibility = 'public' or r.user_id = auth.uid() or (r.visibility = 'connections' and exists (
    select 1 from public.connection_requests cr where cr.status = 'accepted'
      and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
        or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
  )))));
drop policy if exists "Members can like reels as themselves" on public.zuno_reel_likes;
create policy "Members can like reels as themselves"
on public.zuno_reel_likes for insert to authenticated
with check (user_id = auth.uid() and exists (select 1 from public.zuno_reels r
  where r.id = reel_id and r.status = 'published'
    and not public.zuno_is_blocked_between(auth.uid(), r.user_id)
    and (r.visibility = 'public' or r.user_id = auth.uid() or (r.visibility = 'connections' and exists (
      select 1 from public.connection_requests cr where cr.status = 'accepted'
        and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
          or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
    )))));
drop policy if exists "Members can remove their own reel likes" on public.zuno_reel_likes;
create policy "Members can remove their own reel likes"
on public.zuno_reel_likes for delete to authenticated
using (user_id = auth.uid());

drop policy if exists "Members can view comments on visible reels" on public.zuno_reel_comments;
create policy "Members can view comments on visible reels"
on public.zuno_reel_comments for select to authenticated
using (exists (select 1 from public.zuno_reels r where r.id = reel_id and r.status = 'published'
  and not public.zuno_is_blocked_between(auth.uid(), r.user_id)
    and (r.visibility = 'public' or r.user_id = auth.uid() or (r.visibility = 'connections' and exists (
      select 1 from public.connection_requests cr where cr.status = 'accepted'
        and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
          or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
    )))));
drop policy if exists "Members can comment as themselves" on public.zuno_reel_comments;
create policy "Members can comment as themselves"
on public.zuno_reel_comments for insert to authenticated
with check (user_id = auth.uid() and exists (select 1 from public.zuno_reels r
  where r.id = reel_id and r.status = 'published' and r.allow_comments
    and not public.zuno_is_blocked_between(auth.uid(), r.user_id)
    and (r.visibility = 'public' or r.user_id = auth.uid() or (r.visibility = 'connections' and exists (
      select 1 from public.connection_requests cr where cr.status = 'accepted'
        and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
          or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
    )))));
drop policy if exists "Members can edit their own reel comments" on public.zuno_reel_comments;
create policy "Members can edit their own reel comments"
on public.zuno_reel_comments for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Members can delete their own reel comments" on public.zuno_reel_comments;
create policy "Members can delete their own reel comments"
on public.zuno_reel_comments for delete to authenticated
using (user_id = auth.uid());

drop policy if exists "Members can view their own reel saves" on public.zuno_reel_saves;
create policy "Members can view their own reel saves"
on public.zuno_reel_saves for select to authenticated
using (user_id = auth.uid());
drop policy if exists "Members can save visible reels" on public.zuno_reel_saves;
create policy "Members can save visible reels"
on public.zuno_reel_saves for insert to authenticated
with check (user_id = auth.uid() and exists (select 1 from public.zuno_reels r
  where r.id = reel_id and r.status = 'published'
    and not public.zuno_is_blocked_between(auth.uid(), r.user_id)));
drop policy if exists "Members can unsave their reels" on public.zuno_reel_saves;
create policy "Members can unsave their reels"
on public.zuno_reel_saves for delete to authenticated
using (user_id = auth.uid());

-- Private video storage. Public visibility is enforced through the reel row and this policy.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('zuno-reels', 'zuno-reels', false, 209715200,
  array['video/mp4','video/webm','video/quicktime','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false,
  file_size_limit = 209715200,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Reel owners can upload their media" on storage.objects;
create policy "Reel owners can upload their media"
on storage.objects for insert to authenticated
with check (bucket_id = 'zuno-reels' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Members can view media for visible reels" on storage.objects;
create policy "Members can view media for visible reels"
on storage.objects for select to authenticated
using (
  bucket_id = 'zuno-reels'
  and exists (select 1 from public.zuno_reels r
    where (r.video_path = name or r.cover_path = name)
      and r.status = 'published'
      and not public.zuno_is_blocked_between(auth.uid(), r.user_id)
      and (r.visibility = 'public' or r.user_id = auth.uid()
        or (r.visibility = 'connections' and exists (
          select 1 from public.connection_requests cr
          where cr.status = 'accepted'
            and ((cr.sender_id = auth.uid() and cr.receiver_id = r.user_id)
              or (cr.receiver_id = auth.uid() and cr.sender_id = r.user_id))
        )))
  )
  or (bucket_id = 'zuno-reels' and (storage.foldername(name))[1] = auth.uid()::text)
);

drop policy if exists "Reel owners can update their media" on storage.objects;
create policy "Reel owners can update their media"
on storage.objects for update to authenticated
using (bucket_id = 'zuno-reels' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'zuno-reels' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Reel owners can delete their media" on storage.objects;
create policy "Reel owners can delete their media"
on storage.objects for delete to authenticated
using (bucket_id = 'zuno-reels' and (storage.foldername(name))[1] = auth.uid()::text);

-- Personalized ranking: engagement quality + viewer affinity + topic match + freshness.
-- This is an explainable first version, not a black-box model. It deliberately avoids
-- ranking by follower count and includes a small exploration component for new creators.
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
  eligible as (
    select r.*,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.event_type = 'impression'), 0) as impressions,
      coalesce((select count(*) from public.zuno_reel_likes l where l.reel_id = r.id), 0) as likes,
      coalesce((select count(*) from public.zuno_reel_comments c where c.reel_id = r.id), 0) as comments,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.event_type = 'share'), 0) as shares,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.event_type = 'save'), 0) as saves,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.event_type = 'watch'), 0) as watches,
      coalesce((select avg(e.completion_ratio) from public.zuno_reel_events e
        where e.reel_id = r.id and e.event_type = 'watch'), 0) as avg_completion,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.viewer_id = v.user_id
          and e.event_type in ('watch','like','comment','share','save','profile_visit')), 0) as my_positive_actions,
      coalesce((select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.viewer_id = v.user_id
          and e.event_type = 'skip' and e.created_at > now() - interval '14 days'), 0) as my_skips,
      exists (select 1 from public.connection_requests cr
        where cr.status = 'accepted'
          and ((cr.sender_id = v.user_id and cr.receiver_id = r.user_id)
            or (cr.receiver_id = v.user_id and cr.sender_id = r.user_id))) as is_connection,
      exists (select 1 from unnest(r.hashtags) h
        where lower(h) = any(select lower(i) from unnest(v.interests) i)) as topic_match,
      (select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.viewer_id = v.user_id
          and e.event_type = 'not_interested') as rejected_by_me
    from public.zuno_reels r cross join viewer v
    where r.status = 'published'
      and r.duration_seconds <= 180
      and r.user_id <> v.user_id
      and not public.zuno_is_blocked_between(v.user_id, r.user_id)
      and (r.visibility = 'public' or (r.visibility = 'connections' and exists (
        select 1 from public.connection_requests cr
        where cr.status = 'accepted'
          and ((cr.sender_id = v.user_id and cr.receiver_id = r.user_id)
            or (cr.receiver_id = v.user_id and cr.sender_id = r.user_id))
      )))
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
        + least(2.0, e.my_positive_actions * 0.7)
        + greatest(0, 1.8 - extract(epoch from (now() - e.published_at)) / 86400.0 * 0.12)
        + case when e.impressions < 30 then 0.8 else 0 end
        - (e.my_skips * 1.5)
        - (e.rejected_by_me * 100)
        + (random() * 0.35)
      )::numeric as score,
      case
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
