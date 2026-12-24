-- 071_ai_rules
--
-- No-reply alerts, and rules the AI checks new messages against. Part of
-- the AI add-on (migration 070).
--
--   alert_settings   per workspace: who the manager is, how long a customer
--                    may wait, working hours, how many chats the AI may
--                    read in a day
--   ai_rules         "when this happens, do this". `when_text` is plain
--                    language. status: paused | suggest | auto
--   ai_rule_events   what the AI noticed, and what was done about it
--   no_reply_alerts  which waits have been alerted, so nobody is told twice
--   alert_usage      emails sent, chats read, and AI help used while setting
--                    up rules, per workspace and day
--   alert_timer      token for the timer in supabase/alert-timer.sql, and
--                    when that timer last ran
--
-- Members can read the first three. Every write goes through the server,
-- which checks that people and tags belong to the workspace.
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS alert_settings (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  -- NULL = the workspace owner.
  manager_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  no_reply_on BOOLEAN NOT NULL DEFAULT FALSE,
  -- When it was switched on. Messages from before that never alert.
  no_reply_since TIMESTAMPTZ,
  no_reply_minutes INTEGER NOT NULL DEFAULT 15 CHECK (no_reply_minutes BETWEEN 1 AND 1440),
  -- Extra minutes before the manager is told too. NULL = never.
  manager_after_minutes INTEGER DEFAULT 10 CHECK (manager_after_minutes BETWEEN 1 AND 1440),
  hours_only BOOLEAN NOT NULL DEFAULT FALSE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Qatar',
  -- 0 = Sunday.
  work_days SMALLINT[] NOT NULL DEFAULT '{0,1,2,3,4}',
  -- Minutes after midnight. An end before the start runs past midnight.
  work_start SMALLINT NOT NULL DEFAULT 540 CHECK (work_start BETWEEN 0 AND 1439),
  work_end SMALLINT NOT NULL DEFAULT 1080 CHECK (work_end BETWEEN 0 AND 1439),
  daily_read_limit INTEGER NOT NULL DEFAULT 200 CHECK (daily_read_limit BETWEEN 1 AND 5000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  when_text TEXT NOT NULL CHECK (length(when_text) BETWEEN 1 AND 500),
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'suggest' CHECK (status IN ('paused', 'suggest', 'auto')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_rules_account ON ai_rules (account_id, created_at);

CREATE TABLE IF NOT EXISTS ai_rule_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  rule_id UUID REFERENCES ai_rules(id) ON DELETE SET NULL,
  -- Copied, so the history still reads right after a rule is changed.
  rule_name TEXT NOT NULL,
  actions JSONB NOT NULL,
  reason TEXT NOT NULL,
  summary TEXT NOT NULL,
  -- failed: at least one action could not be done.
  status TEXT NOT NULL CHECK (status IN ('suggested', 'done', 'failed', 'dismissed')),
  decided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_rule_events_account
  ON ai_rule_events (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_rule_events_conversation
  ON ai_rule_events (conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS no_reply_alerts (
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  waiting_since TIMESTAMPTZ NOT NULL,
  -- 1 = the person on the chat, 2 = the manager.
  step SMALLINT NOT NULL CHECK (step IN (1, 2)),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, waiting_since, step)
);

CREATE TABLE IF NOT EXISTS alert_usage (
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  emails INTEGER NOT NULL DEFAULT 0,
  reads INTEGER NOT NULL DEFAULT 0,
  setups INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, day)
);

CREATE TABLE IF NOT EXISTS alert_timer (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  token TEXT NOT NULL DEFAULT
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  last_ran_at TIMESTAMPTZ
);
INSERT INTO alert_timer (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------
-- Access
-- ------------------------------------------------------------
ALTER TABLE alert_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_rule_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE no_reply_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_timer ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON alert_settings, ai_rules, ai_rule_events, no_reply_alerts, alert_usage, alert_timer
  FROM anon, authenticated;
GRANT SELECT ON alert_settings, ai_rules, ai_rule_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON alert_settings, ai_rules, ai_rule_events, no_reply_alerts, alert_usage, alert_timer
  TO service_role;

DROP POLICY IF EXISTS alert_settings_select ON alert_settings;
CREATE POLICY alert_settings_select ON alert_settings FOR SELECT TO authenticated
  USING (is_account_member(account_id) AND (SELECT my_workspace_has_ai()));

DROP POLICY IF EXISTS ai_rules_select ON ai_rules;
CREATE POLICY ai_rules_select ON ai_rules FOR SELECT TO authenticated
  USING (is_account_member(account_id) AND (SELECT my_workspace_has_ai()));

-- Through conversations, so someone who may not see a channel's chats
-- doesn't read about them here either (migration 064).
DROP POLICY IF EXISTS ai_rule_events_select ON ai_rule_events;
CREATE POLICY ai_rule_events_select ON ai_rule_events FOR SELECT TO authenticated
  USING (
    is_account_member(account_id)
    AND (SELECT my_workspace_has_ai())
    AND EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_id)
  );

-- ------------------------------------------------------------
-- Notifications and usage log: allow the new kinds
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'no_reply', 'ai_rule', 'ai_trial_ended'));
-- Checks that finish together must not announce the end of a trial twice.
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_ai_trial_ended
  ON notifications (account_id)
  WHERE type = 'ai_trial_ended' AND read_at IS NULL;

-- rules: reading a customer's chat. rule_setup: writing or trying a rule,
-- which has its own small daily limit instead of using up a client's reads.
ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'rules', 'rule_setup'));

-- ------------------------------------------------------------
-- Who is waiting
-- ------------------------------------------------------------

-- closed_at is cleared when a chat reopens. A closed chat was dealt with,
-- so messages from before it must not count as waiting afterwards.
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS last_closed_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.stamp_conversation_last_closed_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed' THEN
    NEW.last_closed_at := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS conversations_stamp_last_closed_at ON conversations;
CREATE TRIGGER conversations_stamp_last_closed_at
  BEFORE UPDATE OF status ON conversations
  FOR EACH ROW EXECUTE FUNCTION public.stamp_conversation_last_closed_at();

-- Chats whose next alert is due by the clock. The app then takes working
-- hours into account, which can only make an alert later.
-- last_reply_at counts team members and AI answers, not bot menus.
CREATE OR REPLACE FUNCTION public.due_no_reply_alerts(p_now TIMESTAMPTZ DEFAULT now())
RETURNS TABLE (
  conversation_id UUID,
  account_id UUID,
  contact_id UUID,
  contact_name TEXT,
  assigned_agent_id UUID,
  waiting_since TIMESTAMPTZ,
  step SMALLINT,
  first_user_id UUID
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id, c.account_id, c.contact_id,
         COALESCE(NULLIF(trim(ct.name), ''), ct.phone),
         c.assigned_agent_id, w.since, n.step, one.user_id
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
  LEFT JOIN no_reply_alerts one
    ON one.conversation_id = c.id AND one.waiting_since = w.since AND one.step = 1
  LEFT JOIN no_reply_alerts two
    ON two.conversation_id = c.id AND two.waiting_since = w.since AND two.step = 2
  CROSS JOIN LATERAL (
    SELECT (CASE
      WHEN one.step IS NULL THEN 1
      WHEN two.step IS NULL AND s.manager_after_minutes IS NOT NULL THEN 2
    END)::SMALLINT AS step
  ) n
  WHERE s.no_reply_on
    AND s.no_reply_since IS NOT NULL
    AND c.status <> 'closed'
    AND c.last_inbound_at > s.no_reply_since
    AND c.last_inbound_at > p_now - INTERVAL '7 days'
    AND (c.last_reply_at IS NULL OR c.last_inbound_at > c.last_reply_at)
    AND n.step IS NOT NULL
    AND w.since <= p_now - make_interval(mins =>
          s.no_reply_minutes + CASE WHEN n.step = 2 THEN s.manager_after_minutes ELSE 0 END)
  ORDER BY w.since
  LIMIT 500;
$$;

-- ------------------------------------------------------------
-- Limits
-- ------------------------------------------------------------

-- One more alert email today? All workspaces share the mailbox that also
-- sends login codes, and mail providers cap what it may send in a day, so
-- there is a cap per workspace and one for everybody together.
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
  ON CONFLICT (account_id, day) DO UPDATE SET emails = u.emails + 1 WHERE u.emails < 60;
  RETURN FOUND;
END;
$$;

-- May the AI read one more chat today?
CREATE OR REPLACE FUNCTION public.claim_ai_read(p_account UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INTEGER := COALESCE(
    (SELECT daily_read_limit FROM alert_settings WHERE account_id = p_account), 200);
BEGIN
  INSERT INTO alert_usage AS u (account_id, day, reads)
  VALUES (p_account, (now() AT TIME ZONE 'UTC')::DATE, 1)
  ON CONFLICT (account_id, day) DO UPDATE SET reads = u.reads + 1 WHERE u.reads < v_limit;
  RETURN FOUND;
END;
$$;

-- May the AI help write or try one more rule today?
CREATE OR REPLACE FUNCTION public.claim_ai_setup(p_account UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO alert_usage AS u (account_id, day, setups)
  VALUES (p_account, (now() AT TIME ZONE 'UTC')::DATE, 1)
  ON CONFLICT (account_id, day) DO UPDATE SET setups = u.setups + 1 WHERE u.setups < 30;
  RETURN FOUND;
END;
$$;

DO $$
DECLARE
  v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'due_no_reply_alerts(timestamptz)',
    'claim_alert_email(uuid)',
    'claim_ai_read(uuid)',
    'claim_ai_setup(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', v_fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', v_fn);
  END LOOP;
END $$;

-- Joining another workspace deletes the old, empty one. Rules and alert
-- settings now count as something in it, and so does channel access
-- (064). Otherwise the same as in 067.
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcast_lists WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM social_channels WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM channel_members WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_rules WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM alert_settings WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
