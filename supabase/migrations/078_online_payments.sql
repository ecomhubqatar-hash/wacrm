-- 078_online_payments
--
-- Paying the plan by card, through SkipCash.
--
--   online_payments   one row each time someone starts a card payment. What
--                     to pay is fixed here before the client leaves for the
--                     payment page, so what comes back can be checked
--                     against it. A row that is never paid stays unpaid.
--   test              made with SkipCash's test keys. Test cards are public,
--                     so a test payment is only marked as paid and never
--                     opens a workspace.
--
-- Money received is recorded in account_payments, like every other payment.
--
-- Needs 075. Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS online_payments (
  -- Also the reference SkipCash gets (TransactionId).
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  months INTEGER NOT NULL CHECK (months BETWEEN 1 AND 36),
  test BOOLEAN NOT NULL,
  -- SkipCash's own id, known once the payment page exists.
  gateway_id TEXT UNIQUE,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_online_payments_open
  ON online_payments (account_id, created_at DESC) WHERE paid_at IS NULL;

ALTER TABLE online_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON online_payments TO service_role;

-- Marks a payment as paid and opens the client, once: SkipCash's message
-- and the client coming back often arrive at the same moment. FALSE when it
-- was already done. A client the platform owner closed by hand stays closed;
-- their payment is still recorded.
CREATE OR REPLACE FUNCTION public.complete_online_payment(p_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment online_payments;
  v_closed BOOLEAN;
BEGIN
  SELECT * INTO v_payment FROM online_payments WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_payment.gateway_id IS NULL THEN
    RAISE EXCEPTION 'No such payment' USING ERRCODE = 'P0002';
  END IF;
  IF v_payment.paid_at IS NOT NULL THEN
    RETURN FALSE;
  END IF;
  UPDATE online_payments SET paid_at = NOW() WHERE id = p_id;
  IF v_payment.test THEN
    RETURN TRUE;
  END IF;

  IF v_payment.account_id IS NULL THEN
    -- The workspace was deleted meanwhile. The money still has to show up.
    INSERT INTO account_payments (amount, currency, months, method, reference)
    VALUES (v_payment.amount, 'QAR', v_payment.months, 'online',
            'skipcash:' || v_payment.gateway_id);
    RETURN TRUE;
  END IF;

  SELECT status = 'locked' INTO v_closed
    FROM account_plans WHERE account_id = v_payment.account_id FOR UPDATE;
  PERFORM record_client_payment(
    v_payment.account_id, v_payment.amount, v_payment.months, 'online',
    'skipcash:' || v_payment.gateway_id, v_payment.created_by);
  IF v_closed THEN
    UPDATE account_plans SET status = 'locked' WHERE account_id = v_payment.account_id;
  END IF;
  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.complete_online_payment(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_online_payment(UUID) TO service_role;
