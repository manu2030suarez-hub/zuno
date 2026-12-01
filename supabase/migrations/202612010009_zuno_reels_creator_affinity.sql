-- ZUNO Reels: personalize recommendations by creator, even without hashtags.
-- This is an incremental migration; do not rerun the original Reels foundation migration.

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
  creator_reel_signals as (
    -- Collapse repeated watch pings for the same reel so a long session
    -- does not artificially multiply creator affinity.
    select r.user_id as creator_id, r.id as reel_id,
      coalesce(max(e.completion_ratio) filter (where e.event_type = 'watch'), 0) as max_completion,
      bool_or(e.event_type = 'like') as liked,
      bool_or(e.event_type = 'comment') as commented,
      bool_or(e.event_type = 'share') as shared,
      bool_or(e.event_type = 'save') as saved,
      bool_or(e.event_type = 'profile_visit') as visited_profile,
      bool_or(e.event_type = 'follow_creator') as followed,
      bool_or(e.event_type = 'skip') as skipped,
      bool_or(e.event_type = 'not_interested') as rejected
    from public.zuno_reel_events e
    join public.zuno_reels r on r.id = e.reel_id
    cross join viewer v
    where e.viewer_id = v.user_id
      and e.created_at > now() - interval '90 days'
    group by r.user_id, r.id
  ),
  creator_affinity as (
    select creator_id,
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
        - case when rejected then 8.0 else 0 end
      ) as affinity_score
    from creator_reel_signals
    group by creator_id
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
      exists (select 1 from public.connection_requests cr
        where cr.status = 'accepted'
          and ((cr.sender_id = v.user_id and cr.receiver_id = r.user_id)
            or (cr.receiver_id = v.user_id and cr.sender_id = r.user_id))) as is_connection,
      exists (select 1 from unnest(r.hashtags) h
        where lower(h) = any(select lower(i) from unnest(v.interests) i)) as topic_match,
      (select count(*) from public.zuno_reel_events e
        where e.reel_id = r.id and e.viewer_id = v.user_id
          and e.event_type = 'not_interested') as rejected_by_me
    from public.zuno_reels r
    cross join viewer v
    left join creator_affinity ca on ca.creator_id = r.user_id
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
