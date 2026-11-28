-- ZUNO background bot reply worker scheduler.
-- Before running:
-- 1) Replace the two placeholders below.
-- 2) Use the exact same worker secret in Supabase Edge Function Secrets
--    with the name BOT_REPLY_WORKER_SECRET.
-- 3) Run this script only once. Re-running vault.create_secret with the same
--    unique names will fail; cron.schedule itself safely replaces the named job.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select vault.create_secret(
  'https://tlmrzzcbbogddqkjfjzc.supabase.co',
  'zuno_bot_worker_url'
);

select vault.create_secret(
  'REPLACE_WITH_YOUR_SUPABASE_PUBLISHABLE_KEY',
  'zuno_bot_worker_apikey'
);

select vault.create_secret(
  'REPLACE_WITH_THE_SAME_BOT_REPLY_WORKER_SECRET',
  'zuno_bot_worker_secret'
);

select cron.schedule(
  'zuno-bot-reply-worker',
  '* * * * *',
  $zuno_worker$
    select net.http_post(
      url := (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'zuno_bot_worker_url'
      ) || '/functions/v1/zuno-bot-reply-worker',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'zuno_bot_worker_apikey'
        ),
        'Authorization', 'Bearer ' || (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'zuno_bot_worker_secret'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    ) as request_id;
  $zuno_worker$
);
