-- 070_ai_addon
--
-- Selling the CRM: AI features are a yearly add-on, locked until the
-- platform owner unlocks them for a client.
--
--   account_plans.ai_addon      off  = locked
--                               paid = unlocked, billed with the plan
--                               free = unlocked, not billed
--   account_plans.ai_requested  the client asked for it
--   platform_settings.ai_addon_price  per year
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

ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS ai_addon_price NUMERIC(12, 2) CHECK (ai_addon_price >= 0);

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
