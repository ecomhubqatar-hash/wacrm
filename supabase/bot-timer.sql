-- Bot timer (Supabase)
--
-- Wakes bots that are waiting ("Time delay", "Wait till"), starts bots
-- for things that just happened, and runs automation wait steps. Runs in
-- the database every minute and calls the app only when something is due,
-- plus once every ten minutes for clean-up.
--
-- Run it once in the Supabase SQL editor after migration 068, with your
-- own address in place of https://YOUR-APP. Not a migration, because the
-- address differs per installation. Safe to run again.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.run_bot_timer() RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app CONSTANT TEXT := 'https://YOUR-APP';
  v_headers JSONB;
  v_cleanup BOOLEAN := extract(minute FROM now())::int % 10 = 0;
BEGIN
  SELECT jsonb_build_object('x-cron-secret', token) INTO v_headers FROM bot_timer_token;

  IF v_cleanup
     OR EXISTS (SELECT 1 FROM flow_events WHERE processed_at IS NULL)
     OR EXISTS (SELECT 1 FROM flow_runs WHERE status = 'active' AND resume_at <= now()) THEN
    PERFORM net.http_get(url := v_app || '/api/flows/cron', headers := v_headers, timeout_milliseconds := 30000);
  END IF;

  IF v_cleanup
     OR EXISTS (SELECT 1 FROM automation_pending_executions WHERE status = 'pending' AND run_at <= now()) THEN
    PERFORM net.http_get(url := v_app || '/api/automations/cron', headers := v_headers, timeout_milliseconds := 30000);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.run_bot_timer() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('bot-timer', '* * * * *', 'SELECT public.run_bot_timer()');
