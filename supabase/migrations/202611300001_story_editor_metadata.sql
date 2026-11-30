-- Keep the human-readable story caption separate from editor metadata.
-- The existing caption column is limited to 240 characters; stickers, drawings,
-- and music references belong in JSONB so publishing cannot exceed that limit.
alter table public.stories
  add column if not exists metadata jsonb not null default '{}'::jsonb;

comment on column public.stories.metadata is
  'ZUNO story editor metadata: stickers, drawings, and optional music attribution.';
