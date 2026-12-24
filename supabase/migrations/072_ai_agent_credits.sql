-- 072_ai_agent_credits
--
-- The AI agent and the AI pack are two products with separate credits.
--
--   AI agent (answers, suggested replies, bots, tests): comes with every
--   plan. platform_settings.ai_included_credits a month, plus one-time
--   extra credits in the sizes of platform_settings.agent_topups.
--     account_plans.ai_agent   included = the platform owner's AI key,
--                                         uses credits
--                              own_key  = the client's own AI key,
--                                         nothing is counted
--     account_plans.agent_extra_credits     extra credits left
--     account_plans.agent_topup_requested   size they asked for, or NULL
--
--   AI pack (AI rules and alerts): the columns from 070, plus
--     account_plans.ai_addon = 'trial'   the new default: free credits to
--                              try it, given once, then locked until they
--                              have a pack. The credits left are in
--                              ai_extra_credits, so buying a pack keeps
--                              them. platform_settings.ai_trial_credits is
--                              what a new client starts with.
--
--   ai_credit_usage.balance    'agent' or 'pack', counted separately. The
--                              credit functions take the same value.
--
-- my_workspace_has_ai() now means "has the AI pack, or trial credits
-- left", so the AI agent's own tables no longer use it. They keep the
-- workspace_open policies from 066.
--
-- The first run keeps existing workspaces that had AI for free on their
-- own key, moves locked ones to the trial, and fills in starting prices
-- where none are set.
--
-- Needs 070. Idempotent — safe to re-run, also after re-running 070.
-- ============================================================

ALTER TABLE account_plans DROP CONSTRAINT IF EXISTS account_plans_ai_addon_check;
ALTER TABLE account_plans ADD CONSTRAINT account_plans_ai_addon_check
  CHECK (ai_addon IN ('trial', 'off', 'paid', 'free'));
ALTER TABLE account_plans ALTER COLUMN ai_addon SET DEFAULT 'trial';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'account_plans'
       AND column_name = 'ai_agent'
  ) THEN
    ALTER TABLE account_plans
      ADD COLUMN ai_agent TEXT NOT NULL DEFAULT 'included'
        CHECK (ai_agent IN ('included', 'own_key'));
    UPDATE account_plans SET ai_agent = 'own_key'
     WHERE ai_addon = 'free' AND ai_pack_id IS NULL;
    UPDATE account_plans SET ai_addon = 'trial', ai_extra_credits = 300
     WHERE ai_addon = 'off' AND ai_pack_id IS NULL;

    ALTER TABLE platform_settings
      ADD COLUMN ai_included_credits INTEGER NOT NULL DEFAULT 300
        CHECK (ai_included_credits BETWEEN 1 AND 10000000),
      ADD COLUMN ai_trial_credits INTEGER NOT NULL DEFAULT 300
        CHECK (ai_trial_credits BETWEEN 0 AND 10000000),
      ADD COLUMN agent_topups JSONB NOT NULL DEFAULT '[
        {"credits": 300, "price": 5},
        {"credits": 700, "price": 10},
        {"credits": 1500, "price": 20},
        {"credits": 2000, "price": 25}
      ]' CHECK (jsonb_typeof(agent_topups) = 'array');
    INSERT INTO platform_settings (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;
    UPDATE platform_settings
       SET yearly_price = COALESCE(yearly_price, 2388),
           extra_number_price = COALESCE(extra_number_price, 588);
  END IF;
END;
$$;

ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS agent_extra_credits INTEGER NOT NULL DEFAULT 0
    CHECK (agent_extra_credits >= 0);
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS agent_topup_requested INTEGER CHECK (agent_topup_requested > 0);

ALTER TABLE ai_credit_usage
  ADD COLUMN IF NOT EXISTS balance TEXT NOT NULL DEFAULT 'pack'
    CHECK (balance IN ('agent', 'pack'));
ALTER TABLE ai_credit_usage DROP CONSTRAINT IF EXISTS ai_credit_usage_pkey;
ALTER TABLE ai_credit_usage ADD PRIMARY KEY (account_id, month, balance);

CREATE OR REPLACE FUNCTION public.give_ai_trial_credits()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.ai_addon = 'trial' THEN
    NEW.ai_extra_credits := COALESCE((SELECT ai_trial_credits FROM platform_settings), 300);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.give_ai_trial_credits() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS give_ai_trial_credits ON account_plans;
CREATE TRIGGER give_ai_trial_credits
  BEFORE INSERT ON account_plans
  FOR EACH ROW EXECUTE FUNCTION public.give_ai_trial_credits();

DROP FUNCTION IF EXISTS public.use_ai_credits(UUID, INTEGER);
DROP FUNCTION IF EXISTS public.give_back_ai_credits(UUID, INTEGER);
DROP FUNCTION IF EXISTS public.add_ai_credits(UUID, INTEGER);

CREATE OR REPLACE FUNCTION public.use_ai_credits(
  p_account_id UUID, p_credits INTEGER, p_balance TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_month DATE := date_trunc('month', NOW() AT TIME ZONE 'UTC')::DATE;
  v_plan account_plans%ROWTYPE;
  v_extra INTEGER;
  v_monthly INTEGER;
  v_used INTEGER;
  v_from_extra INTEGER;
BEGIN
  IF p_credits IS NULL OR p_credits < 1 THEN
    RAISE EXCEPTION 'p_credits must be at least 1';
  END IF;
  IF p_balance IS NULL OR p_balance NOT IN ('agent', 'pack') THEN
    RAISE EXCEPTION 'p_balance must be agent or pack';
  END IF;

  -- The lock makes simultaneous calls take turns.
  SELECT * INTO v_plan FROM account_plans WHERE account_id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF p_balance = 'agent' THEN
    IF v_plan.ai_agent = 'own_key' THEN
      RETURN TRUE;
    END IF;
    v_extra := v_plan.agent_extra_credits;
    SELECT ai_included_credits INTO v_monthly FROM platform_settings;
  ELSE
    IF v_plan.ai_addon = 'off' THEN
      RETURN FALSE;
    END IF;
    -- A trial has no monthly credits, only the ones given at the start.
    IF v_plan.ai_addon <> 'trial' THEN
      IF v_plan.ai_pack_id IS NULL THEN
        RETURN TRUE;
      END IF;
      SELECT monthly_credits INTO v_monthly FROM ai_packs WHERE id = v_plan.ai_pack_id;
    END IF;
    v_extra := v_plan.ai_extra_credits;
  END IF;

  SELECT used INTO v_used FROM ai_credit_usage
   WHERE account_id = p_account_id AND month = v_month AND balance = p_balance;
  v_from_extra := GREATEST(
    0, p_credits - GREATEST(0, COALESCE(v_monthly, 0) - COALESCE(v_used, 0)));
  IF v_from_extra > v_extra THEN
    RETURN FALSE;
  END IF;

  INSERT INTO ai_credit_usage (account_id, month, balance, used)
  VALUES (p_account_id, v_month, p_balance, p_credits - v_from_extra)
  ON CONFLICT (account_id, month, balance)
    DO UPDATE SET used = ai_credit_usage.used + EXCLUDED.used;
  IF v_from_extra > 0 THEN
    IF p_balance = 'agent' THEN
      UPDATE account_plans SET agent_extra_credits = agent_extra_credits - v_from_extra
       WHERE account_id = p_account_id;
    ELSE
      UPDATE account_plans SET ai_extra_credits = ai_extra_credits - v_from_extra
       WHERE account_id = p_account_id;
    END IF;
  END IF;
  RETURN TRUE;
END;
$$;

-- Goes back to this month's credits, wherever it was taken from. A trial
-- has none, so there it goes back to the trial credits.
CREATE OR REPLACE FUNCTION public.give_back_ai_credits(
  p_account_id UUID, p_credits INTEGER, p_balance TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_balance = 'pack' THEN
    UPDATE account_plans SET ai_extra_credits = ai_extra_credits + p_credits
     WHERE account_id = p_account_id AND ai_addon = 'trial';
    IF FOUND THEN
      RETURN;
    END IF;
  END IF;
  UPDATE ai_credit_usage SET used = GREATEST(0, used - p_credits)
   WHERE account_id = p_account_id
     AND month = date_trunc('month', NOW() AT TIME ZONE 'UTC')::DATE
     AND balance = p_balance;
END;
$$;

-- Adds to what is left, so credits used at the same moment aren't lost.
CREATE OR REPLACE FUNCTION public.add_ai_credits(
  p_account_id UUID, p_credits INTEGER, p_balance TEXT
)
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE account_plans
     SET agent_extra_credits =
           agent_extra_credits + CASE WHEN p_balance = 'agent' THEN p_credits ELSE 0 END,
         ai_extra_credits =
           ai_extra_credits + CASE WHEN p_balance = 'pack' THEN p_credits ELSE 0 END
   WHERE account_id = p_account_id
  RETURNING CASE WHEN p_balance = 'agent' THEN agent_extra_credits ELSE ai_extra_credits END;
$$;

REVOKE ALL ON FUNCTION
  public.use_ai_credits(UUID, INTEGER, TEXT),
  public.give_back_ai_credits(UUID, INTEGER, TEXT),
  public.add_ai_credits(UUID, INTEGER, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.use_ai_credits(UUID, INTEGER, TEXT),
  public.give_back_ai_credits(UUID, INTEGER, TEXT),
  public.add_ai_credits(UUID, INTEGER, TEXT)
  TO service_role;

CREATE OR REPLACE FUNCTION public.my_workspace_has_ai()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.my_workspace_open() AND COALESCE((
    SELECT p.ai_addon IN ('paid', 'free')
        OR (p.ai_addon = 'trial' AND p.ai_extra_credits > 0)
      FROM profiles me
      JOIN account_plans p ON p.account_id = me.account_id
     WHERE me.user_id = auth.uid()
  ), FALSE);
$$;
REVOKE ALL ON FUNCTION public.my_workspace_has_ai() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_workspace_has_ai() TO authenticated, service_role;

DROP POLICY IF EXISTS ai_addon ON public.ai_configs;
DROP POLICY IF EXISTS ai_addon ON public.ai_knowledge_documents;
DROP POLICY IF EXISTS ai_addon ON public.ai_knowledge_chunks;
