-- OPTIONAL: run the TP/SL tracker every minute from inside Supabase (free tier).
-- Vercel Hobby cron only supports daily schedules, so pg_cron + pg_net is the
-- zero-cost way to get true 1-minute polling.
--
-- 1) Dashboard -> Database -> Extensions: enable `pg_cron` and `pg_net`.
-- 2) Store the secret in Vault (replace the value with your CRON_SECRET):
--      select vault.create_secret('YOUR_CRON_SECRET', 'cron_secret');
-- 3) Replace YOUR_DOMAIN and run:

select cron.schedule(
  'sf-track-signals',
  '* * * * *',
  $$
  select net.http_get(
    url     := 'https://YOUR_DOMAIN/api/cron/track-signals',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    timeout_milliseconds := 20000
  );
  $$
);

-- Remove later with: select cron.unschedule('sf-track-signals');
