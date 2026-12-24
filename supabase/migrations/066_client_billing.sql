-- 066_client_billing
--
-- Selling the CRM: prices, who has paid, and locking clients who haven't.
--
--   account_plans.status      pending = signed up, not opened yet
--                             active  = open while paid_until allows it
--                             locked  = closed by the platform owner
--   account_plans.paid_until  last paid day. NULL = no end date (free or
--                             opened by hand). A client stays open for 7
--                             days after it, then locks by itself. The
--                             same 7 is GRACE_DAYS in lib/platform/plan.ts.
--
--   Locking hides the workspace's data, it deletes nothing: incoming
--   messages are still stored and reappear once the client is opened.
--   It is a RESTRICTIVE policy, so it can only take access away.
--
--   Every workspace that exists when this first runs becomes active with
--   no end date. Workspaces created afterwards start as pending. People
--   who join by invitation use their team's workspace and never wait.
--
--   platform_settings         yearly prices and how clients pay (one row).
--   account_payments          every payment recorded.
--
--   whatsapp_config.connection_type  'api' (API only) or 'business_app'
--                             (also used in the WhatsApp Business phone
--                             app). The main number must be 'api'.
--
-- Idempotent — safe to re-run.
-- ============================================================

-- Added as 'active' so existing rows are open; the default changes to
-- 'pending' below, after existing workspaces have their rows.
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('pending', 'active', 'locked'));
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS paid_until DATE;
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS requested_extra_numbers INTEGER NOT NULL DEFAULT 0
    CHECK (requested_extra_numbers BETWEEN 0 AND 1000);

INSERT INTO account_plans (account_id, status)
SELECT id, 'active' FROM accounts
ON CONFLICT (account_id) DO NOTHING;

ALTER TABLE account_plans ALTER COLUMN status SET DEFAULT 'pending';

CREATE OR REPLACE FUNCTION public.create_account_plan()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO account_plans (account_id) VALUES (NEW.id)
  ON CONFLICT (account_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.create_account_plan() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS create_account_plan ON accounts;
CREATE TRIGGER create_account_plan
  AFTER INSERT ON accounts
  FOR EACH ROW EXECUTE FUNCTION public.create_account_plan();

-- ------------------------------------------------------------
-- Prices and payments
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  currency TEXT NOT NULL DEFAULT 'QAR' CHECK (currency ~ '^[A-Z]{3}$'),
  yearly_price NUMERIC(12, 2) CHECK (yearly_price >= 0),
  extra_number_price NUMERIC(12, 2) CHECK (extra_number_price >= 0),
  contact_whatsapp TEXT CHECK (contact_whatsapp ~ '^[0-9]{6,15}$'),
  payment_instructions TEXT CHECK (length(payment_instructions) <= 1000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO platform_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS account_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Kept when the workspace is deleted: it is a record of money received.
  account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL,
  -- 12 per year. 0 = extra numbers added mid-year, end date unchanged.
  months INTEGER NOT NULL CHECK (months BETWEEN 0 AND 36),
  method TEXT NOT NULL CHECK (method IN ('cash', 'bank_transfer', 'other', 'online')),
  -- The gateway's own payment id, so a repeated callback can't count twice.
  reference TEXT UNIQUE,
  paid_until DATE,
  recorded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_account_payments_account
  ON account_payments (account_id, created_at DESC);

ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_settings, account_payments FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_settings, account_payments TO service_role;

-- Records a payment and opens the client, in one step. A client who pays
-- within the grace days continues from the old date; one who comes back
-- later starts from today. A payment for 0 months is only written down.
CREATE OR REPLACE FUNCTION public.record_client_payment(
  p_account_id UUID,
  p_amount NUMERIC,
  p_months INTEGER,
  p_method TEXT,
  p_reference TEXT,
  p_recorded_by UUID
) RETURNS DATE
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_paid_until DATE;
  v_from DATE;
BEGIN
  INSERT INTO account_plans (account_id) VALUES (p_account_id)
  ON CONFLICT (account_id) DO NOTHING;

  SELECT paid_until INTO v_paid_until
    FROM account_plans WHERE account_id = p_account_id FOR UPDATE;

  IF p_months > 0 THEN
    v_from := CASE
      WHEN v_paid_until + 7 >= CURRENT_DATE THEN v_paid_until
      ELSE CURRENT_DATE
    END;
    v_paid_until := (v_from + make_interval(months => p_months))::DATE;
  END IF;

  INSERT INTO account_payments
    (account_id, amount, currency, months, method, reference, paid_until, recorded_by)
  SELECT p_account_id, p_amount, s.currency, p_months, p_method, p_reference,
         v_paid_until, p_recorded_by
    FROM platform_settings s;

  IF p_months > 0 THEN
    UPDATE account_plans
       SET status = 'active', paid_until = v_paid_until, updated_by = p_recorded_by
     WHERE account_id = p_account_id;
  END IF;
  RETURN v_paid_until;
END;
$$;
REVOKE ALL ON FUNCTION public.record_client_payment(UUID, NUMERIC, INTEGER, TEXT, TEXT, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_client_payment(UUID, NUMERIC, INTEGER, TEXT, TEXT, UUID)
  TO service_role;

-- ------------------------------------------------------------
-- Locking
-- ------------------------------------------------------------
-- Takes no argument so that policies can call it as (SELECT ...), which
-- Postgres runs once per query instead of once per row.
CREATE OR REPLACE FUNCTION public.my_workspace_open()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT p.status = 'active'
           AND (p.paid_until IS NULL OR p.paid_until + 7 >= CURRENT_DATE)
      FROM profiles me
      JOIN account_plans p ON p.account_id = me.account_id
     WHERE me.user_id = auth.uid()
  ), TRUE);
$$;
REVOKE ALL ON FUNCTION public.my_workspace_open() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_workspace_open() TO authenticated, service_role;

-- Tables that hang off these (messages, recipients, steps, ...) read
-- their parent inside their own policy, so they lock with it.
DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'contacts', 'conversations', 'contact_notes', 'tags', 'custom_fields',
    'pipelines', 'deals', 'broadcasts', 'automations', 'automation_logs',
    'flows', 'flow_runs', 'message_templates', 'quick_replies',
    'whatsapp_config', 'social_channels', 'api_keys', 'webhook_endpoints',
    'ai_configs', 'ai_knowledge_documents', 'ai_knowledge_chunks'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS workspace_open ON public.%I', v_table);
    EXECUTE format(
      'CREATE POLICY workspace_open ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
         USING ((SELECT public.my_workspace_open()))', v_table);
  END LOOP;
END;
$$;

-- ------------------------------------------------------------
-- Main number must be API
-- ------------------------------------------------------------
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS connection_type TEXT NOT NULL DEFAULT 'api'
    CHECK (connection_type IN ('api', 'business_app'));

-- Same as 061, but an API number is preferred as the new main number.
CREATE OR REPLACE FUNCTION whatsapp_config_promote_default()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.is_default THEN
    UPDATE whatsapp_config
       SET is_default = TRUE
     WHERE id = (
       SELECT id FROM whatsapp_config
        WHERE account_id = OLD.account_id
        ORDER BY (connection_type = 'api') DESC, created_at ASC
        LIMIT 1
     );
  END IF;
  RETURN OLD;
END;
$$;
