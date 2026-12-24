-- 070_ai_addon
--
-- Selling the CRM: AI features are a yearly add-on, locked until the
-- platform owner unlocks them for a client.
--
--   account_plans.ai_addon      off  = locked
--                               paid = unlocked, billed with the plan
--                               free = unlocked, not billed
--   account_plans.ai_requested  the client asked for it, or for
--                               another pack (ai_requested_pack_id)
--   account_plans.ai_topup_requested  they asked for extra credits
--   account_plans.ai_pack_id    which AI pack they have. Their AI then
--                               runs on the platform owner's AI key and
--                               uses up credits. NULL = their own key,
--                               no credits counted.
--   ai_packs                    what the owner sells: credits a month
--                               and a price a year
--   platform_settings.ai_topup_*  the one-time extra credits on offer
--   account_plans.ai_extra_credits  extra credits left; used once the
--                               month's own credits are gone, never expire
--   ai_credit_usage             credits used per calendar month (UTC)
--
--   use_ai_credits()            takes credits before each AI call and
--                               says no when there aren't enough
--   give_back_ai_credits()      when the AI failed or wrote no reply
--
--   my_workspace_has_ai()       for policies: the workspace is open and
--                               AI is unlocked. hasAiAddon() in
--                               lib/platform/plan.ts is the same check
--                               for server code that bypasses RLS.
--
-- Workspaces that exist when this first runs keep AI for free. Locking
-- hides a client's AI setup and knowledge, it deletes nothing.
--
-- Needs 066. Idempotent — safe to re-run.
-- ============================================================

-- Added as 'free' so existing rows keep AI; new ones start locked.
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS ai_addon TEXT NOT NULL DEFAULT 'free'
    CHECK (ai_addon IN ('off', 'paid', 'free'));
ALTER TABLE account_plans ALTER COLUMN ai_addon SET DEFAULT 'off';
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS ai_requested BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS ai_packs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  monthly_credits INTEGER NOT NULL CHECK (monthly_credits BETWEEN 1 AND 10000000),
  yearly_price NUMERIC(12, 2) NOT NULL CHECK (yearly_price >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS ai_pack_id UUID REFERENCES ai_packs(id) ON DELETE RESTRICT;
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS ai_extra_credits INTEGER NOT NULL DEFAULT 0
    CHECK (ai_extra_credits >= 0);

ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS ai_requested_pack_id UUID REFERENCES ai_packs(id) ON DELETE SET NULL;
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS ai_topup_requested BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS ai_topup_credits INTEGER CHECK (ai_topup_credits > 0);
ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS ai_topup_price NUMERIC(12, 2) CHECK (ai_topup_price >= 0);

-- Starting packs, all editable on the Clients page. Only on the first
-- run, so a re-run never brings back a pack the owner removed.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ai_packs)
     AND NOT EXISTS (SELECT 1 FROM platform_settings WHERE ai_topup_credits IS NOT NULL) THEN
    INSERT INTO ai_packs (name, monthly_credits, yearly_price) VALUES
      ('Small', 2200, 1188),
      ('Medium', 5000, 2388),
      ('Large', 15000, 5388);
    INSERT INTO platform_settings (id, ai_topup_credits, ai_topup_price)
    VALUES (TRUE, 1000, 99)
    ON CONFLICT (id) DO UPDATE
      SET ai_topup_credits = EXCLUDED.ai_topup_credits, ai_topup_price = EXCLUDED.ai_topup_price;
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS ai_credit_usage (
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  month DATE NOT NULL,
  used INTEGER NOT NULL DEFAULT 0 CHECK (used >= 0),
  PRIMARY KEY (account_id, month)
);

ALTER TABLE ai_packs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_credit_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ai_packs, ai_credit_usage FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_packs, ai_credit_usage TO service_role;

-- A client on a pack has AI settings but no key of their own.
ALTER TABLE ai_configs ALTER COLUMN api_key DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.use_ai_credits(p_account_id UUID, p_credits INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_month DATE := date_trunc('month', NOW() AT TIME ZONE 'UTC')::DATE;
  v_pack UUID;
  v_extra INTEGER;
  v_monthly INTEGER;
  v_used INTEGER;
  v_from_extra INTEGER;
BEGIN
  IF p_credits IS NULL OR p_credits < 1 THEN
    RAISE EXCEPTION 'p_credits must be at least 1';
  END IF;

  -- The lock makes simultaneous calls take turns.
  SELECT ai_pack_id, ai_extra_credits INTO v_pack, v_extra
    FROM account_plans WHERE account_id = p_account_id FOR UPDATE;
  IF v_pack IS NULL THEN
    RETURN TRUE;
  END IF;

  SELECT monthly_credits INTO v_monthly FROM ai_packs WHERE id = v_pack;
  SELECT used INTO v_used FROM ai_credit_usage
   WHERE account_id = p_account_id AND month = v_month;
  v_used := COALESCE(v_used, 0);

  v_from_extra := GREATEST(0, p_credits - GREATEST(0, v_monthly - v_used));
  IF v_from_extra > v_extra THEN
    RETURN FALSE;
  END IF;

  INSERT INTO ai_credit_usage (account_id, month, used)
  VALUES (p_account_id, v_month, p_credits - v_from_extra)
  ON CONFLICT (account_id, month) DO UPDATE SET used = ai_credit_usage.used + EXCLUDED.used;
  IF v_from_extra > 0 THEN
    UPDATE account_plans SET ai_extra_credits = ai_extra_credits - v_from_extra
     WHERE account_id = p_account_id;
  END IF;
  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.use_ai_credits(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.use_ai_credits(UUID, INTEGER) TO service_role;

-- Goes back to this month's credits, wherever it was taken from.
CREATE OR REPLACE FUNCTION public.give_back_ai_credits(p_account_id UUID, p_credits INTEGER)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE ai_credit_usage SET used = GREATEST(0, used - p_credits)
   WHERE account_id = p_account_id
     AND month = date_trunc('month', NOW() AT TIME ZONE 'UTC')::DATE;
$$;
REVOKE ALL ON FUNCTION public.give_back_ai_credits(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.give_back_ai_credits(UUID, INTEGER) TO service_role;

-- Adds to what is left, so credits used at the same moment aren't lost.
CREATE OR REPLACE FUNCTION public.add_ai_credits(p_account_id UUID, p_credits INTEGER)
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE account_plans SET ai_extra_credits = ai_extra_credits + p_credits
   WHERE account_id = p_account_id
  RETURNING ai_extra_credits;
$$;
REVOKE ALL ON FUNCTION public.add_ai_credits(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_ai_credits(UUID, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.my_workspace_has_ai()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.my_workspace_open() AND COALESCE((
    SELECT p.ai_addon <> 'off'
      FROM profiles me
      JOIN account_plans p ON p.account_id = me.account_id
     WHERE me.user_id = auth.uid()
  ), FALSE);
$$;
REVOKE ALL ON FUNCTION public.my_workspace_has_ai() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_workspace_has_ai() TO authenticated, service_role;

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'ai_configs', 'ai_knowledge_documents', 'ai_knowledge_chunks'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS ai_addon ON public.%I', v_table);
    EXECUTE format(
      'CREATE POLICY ai_addon ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
         USING ((SELECT public.my_workspace_has_ai()))', v_table);
  END LOOP;
END;
$$;
