-- 065_client_number_limits
--
-- Selling the CRM: how many WhatsApp numbers each client may connect,
-- and who may change that.
--
--   platform_admins  The people who run this install (not a workspace
--                    role). They see the Clients page and can change any
--                    client's limits. Service-role only: no policies, so
--                    nobody can read or grant it from the browser.
--                    Seeded once with the owner of the oldest workspace,
--                    which on a self-hosted install is whoever set it up.
--
--   account_plans    One row per client whose limits differ from the
--                    default. Limit = included + paid extra + free extra.
--                    No row = 1 number. Members can read their own row;
--                    only the server can write it.
--
-- The limit is enforced by a trigger because workspace admins may insert
-- into whatsapp_config directly under RLS (017), which would bypass a
-- check that lived only in the API route.
--
-- Lowering a limit never disconnects a number: it only blocks new ones.
-- Workspaces that already have more than one number keep them, counted
-- as included.
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS platform_admins (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE platform_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_admins FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_admins TO service_role;

INSERT INTO platform_admins (user_id)
SELECT owner_user_id FROM accounts
WHERE NOT EXISTS (SELECT 1 FROM platform_admins)
ORDER BY created_at ASC, id ASC
LIMIT 1
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS account_plans (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  included_numbers INTEGER NOT NULL DEFAULT 1
    CHECK (included_numbers BETWEEN 0 AND 1000),
  paid_extra_numbers INTEGER NOT NULL DEFAULT 0
    CHECK (paid_extra_numbers BETWEEN 0 AND 1000),
  free_extra_numbers INTEGER NOT NULL DEFAULT 0
    CHECK (free_extra_numbers BETWEEN 0 AND 1000),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE account_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON account_plans FROM anon, authenticated;
GRANT SELECT ON account_plans TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON account_plans TO service_role;

DROP POLICY IF EXISTS account_plans_select ON account_plans;
CREATE POLICY account_plans_select ON account_plans
  FOR SELECT USING (is_account_member(account_id));

DROP TRIGGER IF EXISTS set_updated_at ON account_plans;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON account_plans
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

INSERT INTO account_plans (account_id, included_numbers)
SELECT account_id, COUNT(*) FROM whatsapp_config
GROUP BY account_id
HAVING COUNT(*) > 1
ON CONFLICT (account_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.enforce_whatsapp_number_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INTEGER;
  v_used INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.account_id = OLD.account_id THEN
    RETURN NEW;
  END IF;

  -- Two numbers added at the same moment must not both see a free slot.
  PERFORM pg_advisory_xact_lock(hashtext('whatsapp_number_limit'), hashtext(NEW.account_id::text));

  SELECT included_numbers + paid_extra_numbers + free_extra_numbers
    INTO v_limit
    FROM account_plans
   WHERE account_id = NEW.account_id;
  v_limit := COALESCE(v_limit, 1);

  SELECT COUNT(*) INTO v_used
    FROM whatsapp_config
   WHERE account_id = NEW.account_id;

  IF v_used >= v_limit THEN
    RAISE EXCEPTION 'whatsapp_number_limit_reached'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_whatsapp_number_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_whatsapp_number_limit ON whatsapp_config;
CREATE TRIGGER enforce_whatsapp_number_limit
  BEFORE INSERT OR UPDATE OF account_id ON whatsapp_config
  FOR EACH ROW EXECUTE FUNCTION public.enforce_whatsapp_number_limit();

COMMENT ON TABLE platform_admins IS
  'People who run this install and may manage every client. Service-role only.';
COMMENT ON TABLE account_plans IS
  'WhatsApp number limit per client: included + paid extra + free extra. No row = 1.';
