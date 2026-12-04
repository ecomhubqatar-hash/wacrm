-- ============================================================
-- 061_multiple_whatsapp_numbers
--
-- Lets one workspace (account) connect several WhatsApp numbers.
--
--   1. whatsapp_config loses UNIQUE(account_id) (added in 017). Each
--      phone_number_id is still unique across the whole install (013),
--      so an inbound webhook still resolves to exactly one row.
--   2. whatsapp_config.is_default marks the number used for anything
--      that is not tied to a conversation (broadcasts, templates,
--      new conversations started from the CRM, the public API). Exactly
--      one default per account, enforced by a partial unique index.
--      Existing rows become the default of their account.
--   3. whatsapp_config.label is an optional name shown in the UI
--      ("Store", "Support", ...).
--   4. conversations.whatsapp_config_id records which number the
--      customer last wrote to, so replies go out from that same number.
--      NULL means "use the account default" (all pre-existing rows).
--      ON DELETE SET NULL: removing a number falls back to the default.
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS label TEXT;

ALTER TABLE whatsapp_config
  DROP CONSTRAINT IF EXISTS whatsapp_config_account_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_config_one_default_per_account
  ON whatsapp_config (account_id)
  WHERE is_default;

COMMENT ON COLUMN whatsapp_config.is_default IS
  'The account''s default WhatsApp number: used for broadcasts, templates and any send not tied to a conversation. Exactly one per account.';
COMMENT ON COLUMN whatsapp_config.label IS
  'Optional display name for this number in the CRM.';

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS whatsapp_config_id UUID
    REFERENCES whatsapp_config(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_whatsapp_config
  ON conversations (whatsapp_config_id);

COMMENT ON COLUMN conversations.whatsapp_config_id IS
  'The WhatsApp number this conversation last received a customer message on; replies are sent from it. NULL = account default.';

-- Removing the default number promotes another number of the same
-- account (oldest first), so an account with numbers always has a
-- default.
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
        ORDER BY created_at ASC
        LIMIT 1
     );
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS whatsapp_config_promote_default ON whatsapp_config;
CREATE TRIGGER whatsapp_config_promote_default
  AFTER DELETE ON whatsapp_config
  FOR EACH ROW EXECUTE FUNCTION whatsapp_config_promote_default();
