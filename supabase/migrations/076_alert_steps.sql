-- ============================================================
-- 076_alert_steps.sql — any number of alert steps, to any address
--
--   alert_settings.plans  replaces the two fixed no-reply steps of 071.
--                         A list of
--                           { id, audience: 'all' | 'new' | 'tag', tag_id,
--                             steps: [{ id, after, to }] }
--                         `after` is minutes since the customer wrote. `to`
--                         is 'assigned', 'manager', 'owner', a member's
--                         user id, or 'email:' and an alert_contacts id.
--                         Only the server writes it, after checking it.
--   alert_contacts        email addresses outside the team. Nothing but a
--                         confirmation request is sent to one until the
--                         person behind it agrees, and they can stop it.
--
-- due_no_reply_alerts() keeps its name, so the timer that is already
-- running (supabase/alert-timer.sql) needs no change.
--
-- Idempotent — safe to re-run.
-- ============================================================

DO $$
BEGIN
  IF to_regclass('public.no_reply_alerts') IS NULL THEN
    RAISE EXCEPTION 'Run migration 071 first';
  END IF;
END $$;

ALTER TABLE alert_settings ADD COLUMN IF NOT EXISTS plans JSONB;

-- What was set before, as steps. 's1' and 's2' match the alerts already sent.
UPDATE alert_settings SET plans = jsonb_build_array(jsonb_build_object(
  'id', 'p1', 'audience', 'all', 'tag_id', NULL,
  'steps',
    jsonb_build_array(jsonb_build_object('id', 's1', 'after', no_reply_minutes, 'to', 'assigned'))
    || CASE WHEN manager_after_minutes IS NULL THEN '[]'::jsonb
       ELSE jsonb_build_array(jsonb_build_object(
         'id', 's2', 'after', no_reply_minutes + manager_after_minutes, 'to', 'manager'))
       END))
WHERE plans IS NULL;
ALTER TABLE alert_settings ALTER COLUMN plans SET DEFAULT '[]'::jsonb;
ALTER TABLE alert_settings ALTER COLUMN plans SET NOT NULL;

CREATE TABLE IF NOT EXISTS alert_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  email TEXT NOT NULL CHECK (email = lower(email) AND length(email) <= 254),
  -- In the links they get by email, to agree and to stop.
  token TEXT NOT NULL UNIQUE DEFAULT
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'stopped')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (account_id, email)
);
ALTER TABLE alert_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON alert_contacts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON alert_contacts TO service_role;

-- ------------------------------------------------------------
-- Which steps have been sent
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.due_no_reply_alerts(TIMESTAMPTZ);

ALTER TABLE no_reply_alerts ADD COLUMN IF NOT EXISTS step_id TEXT;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'no_reply_alerts'
                AND column_name = 'step') THEN
    UPDATE no_reply_alerts SET step_id = 's' || step WHERE step_id IS NULL;
    -- Takes the primary key with it.
    ALTER TABLE no_reply_alerts DROP COLUMN step CASCADE;
    ALTER TABLE no_reply_alerts DROP COLUMN IF EXISTS user_id;
    ALTER TABLE no_reply_alerts ADD PRIMARY KEY (conversation_id, waiting_since, step_id);
  END IF;
END $$;

-- Every step that is due by the clock and not sent yet. The app then takes
-- working hours into account, which can only make an alert later.
-- A chat follows one plan: a tag's before new leads', and that before
-- everybody's. last_reply_at counts team members and AI answers, not bot
-- menus; without one, nobody has ever answered this customer.
CREATE FUNCTION public.due_no_reply_alerts(p_now TIMESTAMPTZ DEFAULT now())
RETURNS TABLE (
  conversation_id UUID,
  account_id UUID,
  contact_id UUID,
  contact_name TEXT,
  assigned_agent_id UUID,
  waiting_since TIMESTAMPTZ,
  step_id TEXT,
  after_minutes INTEGER,
  recipient TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id, c.account_id, c.contact_id,
         COALESCE(NULLIF(trim(ct.name), ''), ct.phone),
         c.assigned_agent_id, w.since, st->>'id', (st->>'after')::INTEGER, st->>'to'
  FROM alert_settings s
  JOIN conversations c ON c.account_id = s.account_id
  JOIN contacts ct ON ct.id = c.contact_id
  CROSS JOIN LATERAL (
    SELECT min(m.created_at) AS since
    FROM messages m
    WHERE m.conversation_id = c.id
      AND m.sender_type = 'customer'
      AND m.created_at > GREATEST(c.last_reply_at, c.last_closed_at, s.no_reply_since)
  ) w
  CROSS JOIN LATERAL (
    SELECT p
    FROM jsonb_array_elements(s.plans) WITH ORDINALITY AS list(p, position)
    WHERE CASE p->>'audience'
      WHEN 'all' THEN TRUE
      WHEN 'new' THEN c.last_reply_at IS NULL
      WHEN 'tag' THEN EXISTS (
        SELECT 1 FROM contact_tags tg
        WHERE tg.contact_id = c.contact_id AND tg.tag_id::TEXT = p->>'tag_id')
      ELSE FALSE
    END
    ORDER BY array_position(ARRAY['tag', 'new', 'all'], p->>'audience'), position
    LIMIT 1
  ) plan
  CROSS JOIN LATERAL jsonb_array_elements(plan.p->'steps') AS st
  WHERE s.no_reply_on
    AND s.no_reply_since IS NOT NULL
    AND c.status <> 'closed'
    AND c.last_inbound_at > s.no_reply_since
    AND c.last_inbound_at > p_now - INTERVAL '7 days'
    AND (c.last_reply_at IS NULL OR c.last_inbound_at > c.last_reply_at)
    AND w.since <= p_now - make_interval(mins => (st->>'after')::INTEGER)
    AND NOT EXISTS (
      SELECT 1 FROM no_reply_alerts a
      WHERE a.conversation_id = c.id AND a.waiting_since = w.since AND a.step_id = st->>'id')
  ORDER BY w.since
  LIMIT 500;
$$;

-- ------------------------------------------------------------
-- Limits
-- ------------------------------------------------------------

-- 60 a day was meant for two steps. The cap for everybody together stays,
-- because the same mailbox sends the login codes.
CREATE OR REPLACE FUNCTION public.claim_alert_email(p_account UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day DATE := (now() AT TIME ZONE 'UTC')::DATE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('alert_email', 0));
  IF (SELECT COALESCE(sum(emails), 0) FROM alert_usage WHERE day = v_day) >= 300 THEN
    RETURN FALSE;
  END IF;
  INSERT INTO alert_usage AS u (account_id, day, emails) VALUES (p_account, v_day, 1)
  ON CONFLICT (account_id, day) DO UPDATE SET emails = u.emails + 1 WHERE u.emails < 100;
  RETURN FOUND;
END;
$$;

-- May this workspace ask one more address to confirm today? Few, because
-- these go to people who never asked for them.
ALTER TABLE alert_usage ADD COLUMN IF NOT EXISTS confirmations INTEGER NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION public.claim_alert_confirmation(p_account UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO alert_usage AS u (account_id, day, confirmations)
  VALUES (p_account, (now() AT TIME ZONE 'UTC')::DATE, 1)
  ON CONFLICT (account_id, day) DO UPDATE SET confirmations = u.confirmations + 1
    WHERE u.confirmations < 10;
  -- Counts towards the shared mailbox too.
  RETURN FOUND AND claim_alert_email(p_account);
END;
$$;

DO $$
DECLARE
  v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'due_no_reply_alerts(timestamptz)',
    'claim_alert_email(uuid)',
    'claim_alert_confirmation(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', v_fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', v_fn);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
