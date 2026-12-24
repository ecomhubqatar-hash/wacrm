-- 077_client_terms
--
-- A new client accepts the terms and conditions (/terms) before the CRM
-- opens for them.
--
--   account_plans.terms_required   FALSE for every workspace that exists when
--                                  this runs, so nobody already using the CRM
--                                  is asked or closed. TRUE for new ones.
--   account_plans.terms_version    the version they accepted last. NULL = none:
--                                  the workspace stays closed.
--   terms_acceptances              every acceptance: who, when, which version.
--                                  Kept when the workspace is deleted, and
--                                  can't be changed by anyone in the app.
--
-- People who join a workspace by invitation are not asked: whoever runs the
-- workspace accepts for it.
--
-- Needs 075. Idempotent — safe to re-run. Run it again after re-running 066
-- or 075, which hold earlier versions of my_workspace_open().
-- ============================================================

-- Existing rows get FALSE from the first statement. On a re-run the column
-- is already there, so rows added since keep TRUE.
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS terms_required BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS terms_version TEXT,
  ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS terms_accepted_by TEXT;
ALTER TABLE account_plans ALTER COLUMN terms_required SET DEFAULT TRUE;

-- No foreign keys: the record outlives the workspace and the login.
CREATE TABLE IF NOT EXISTS terms_acceptances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL,
  account_name TEXT NOT NULL,
  user_id UUID NOT NULL,
  user_name TEXT,
  user_email TEXT,
  version TEXT NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_terms_acceptances_account
  ON terms_acceptances (account_id, accepted_at DESC);

ALTER TABLE terms_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON terms_acceptances FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON terms_acceptances TO service_role;

CREATE OR REPLACE FUNCTION public.accept_terms(
  p_account_id UUID,
  p_user_id UUID,
  p_version TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_email TEXT;
BEGIN
  SELECT NULLIF(full_name, ''), email INTO v_name, v_email
    FROM profiles WHERE user_id = p_user_id AND account_id = p_account_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this workspace' USING ERRCODE = '42501';
  END IF;

  INSERT INTO account_plans (account_id) VALUES (p_account_id)
  ON CONFLICT (account_id) DO NOTHING;
  -- A second click on the same version changes nothing.
  UPDATE account_plans
     SET terms_version = p_version,
         terms_accepted_at = NOW(),
         terms_accepted_by = COALESCE(v_name, v_email)
   WHERE account_id = p_account_id AND terms_version IS DISTINCT FROM p_version;
  IF NOT FOUND THEN RETURN; END IF;

  INSERT INTO terms_acceptances
    (account_id, account_name, user_id, user_name, user_email, version)
  SELECT a.id, a.name, p_user_id, v_name, v_email, p_version
    FROM accounts a WHERE a.id = p_account_id;
END;
$$;
REVOKE ALL ON FUNCTION public.accept_terms(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_terms(UUID, UUID, TEXT) TO service_role;

-- Same as 075, and closed until the terms have been accepted once. A newer
-- version is asked for in the app, without closing a working CRM.
CREATE OR REPLACE FUNCTION public.my_workspace_open()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT (NOT p.terms_required OR p.terms_version IS NOT NULL)
       AND CASE p.status
             WHEN 'active' THEN p.paid_until IS NULL OR p.paid_until + 7 >= CURRENT_DATE
             WHEN 'trial' THEN COALESCE(p.trial_ends_at > NOW(), FALSE)
             ELSE FALSE
           END
      FROM profiles me
      JOIN account_plans p ON p.account_id = me.account_id
     WHERE me.user_id = auth.uid()
  ), TRUE);
$$;
REVOKE ALL ON FUNCTION public.my_workspace_open() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_workspace_open() TO authenticated, service_role;
