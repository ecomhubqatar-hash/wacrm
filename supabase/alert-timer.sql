-- Alert timer (Supabase)
--
-- Looks every minute whether a customer has waited too long, and calls
-- the app only when someone has to be told.
--
-- Run it once in the Supabase SQL editor after migration 071, with your
-- own address in place of https://YOUR-APP. Not a migration, because the
-- address differs per installation. Safe to run again.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.run_alert_timer() RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app CONSTANT TEXT := 'https://YOUR-APP';
  v_token TEXT;
BEGIN
  UPDATE alert_timer SET last_ran_at = now() RETURNING token INTO v_token;
  IF EXISTS (SELECT 1 FROM due_no_reply_alerts()) THEN
    PERFORM net.http_get(
      url := v_app || '/api/ai-rules/cron',
      headers := jsonb_build_object('x-cron-secret', v_token),
      timeout_milliseconds := 30000);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.run_alert_timer() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('alert-timer', '* * * * *', 'SELECT public.run_alert_timer()');
