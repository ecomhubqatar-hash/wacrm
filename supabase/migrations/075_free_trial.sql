-- 075_free_trial
--
-- New clients start with a free trial, and can pay monthly or yearly.
--
--   account_plans.status = 'trial'     open until trial_ends_at, then closed
--                                      at once, with no grace days. The AI
--                                      agent and the AI pack stay locked.
--   account_plans.trial_ends_at        when the trial ends
--   account_plans.billing_period       how their last payment was made
--   account_plans.requested_period     how they asked to pay, until they pay
--
--   platform_settings.trial_days       length of the trial for new clients.
--                                      0 = none: they start as 'pending' and
--                                      wait to be opened, as before.
--   platform_settings.monthly_price    the plan per month when paid monthly,
--                                      NULL = not set. Extra numbers and AI
--                                      packs cost a twelfth of their yearly
--                                      price a month.
--
-- Existing clients keep the status they have.
--
-- Needs 072. Idempotent — safe to re-run. Run it again after re-running 066
-- or 072, which hold earlier versions of the functions below, and run 077
-- after it.
-- ============================================================

ALTER TABLE account_plans DROP CONSTRAINT IF EXISTS account_plans_status_check;
ALTER TABLE account_plans ADD CONSTRAINT account_plans_status_check
  CHECK (status IN ('trial', 'pending', 'active', 'locked'));
ALTER TABLE account_plans
  ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS billing_period TEXT NOT NULL DEFAULT 'yearly'
    CHECK (billing_period IN ('monthly', 'yearly')),
  ADD COLUMN IF NOT EXISTS requested_period TEXT
    CHECK (requested_period IN ('monthly', 'yearly'));

ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS monthly_price NUMERIC(12, 2) CHECK (monthly_price >= 0),
  ADD COLUMN IF NOT EXISTS trial_days INTEGER NOT NULL DEFAULT 3
    CHECK (trial_days BETWEEN 0 AND 90);

CREATE OR REPLACE FUNCTION public.create_account_plan()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days INTEGER := COALESCE((SELECT trial_days FROM platform_settings), 0);
BEGIN
  INSERT INTO account_plans (account_id, status, trial_ends_at)
  VALUES (
    NEW.id,
    CASE WHEN v_days > 0 THEN 'trial' ELSE 'pending' END,
    CASE WHEN v_days > 0 THEN NOW() + make_interval(days => v_days) END
  )
  ON CONFLICT (account_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.create_account_plan() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_workspace_open()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT CASE p.status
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

CREATE OR REPLACE FUNCTION public.my_workspace_has_ai()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.my_workspace_open() AND COALESCE((
    SELECT p.status <> 'trial'
       AND (p.ai_addon IN ('paid', 'free')
            OR (p.ai_addon = 'trial' AND p.ai_extra_credits > 0))
      FROM profiles me
      JOIN account_plans p ON p.account_id = me.account_id
     WHERE me.user_id = auth.uid()
  ), FALSE);
$$;
REVOKE ALL ON FUNCTION public.my_workspace_has_ai() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_workspace_has_ai() TO authenticated, service_role;

-- Same as 066, and remembers whether they pay monthly or yearly.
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
       SET status = 'active', paid_until = v_paid_until,
           billing_period = CASE WHEN p_months < 12 THEN 'monthly' ELSE 'yearly' END,
           requested_period = NULL, updated_by = p_recorded_by
     WHERE account_id = p_account_id;
  END IF;
  RETURN v_paid_until;
END;
$$;
REVOKE ALL ON FUNCTION public.record_client_payment(UUID, NUMERIC, INTEGER, TEXT, TEXT, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_client_payment(UUID, NUMERIC, INTEGER, TEXT, TEXT, UUID)
  TO service_role;
