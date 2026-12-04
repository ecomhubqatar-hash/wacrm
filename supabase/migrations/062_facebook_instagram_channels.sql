-- ============================================================
-- 062_facebook_instagram_channels
--
-- Brings Facebook Messenger and Instagram Direct messages into the
-- same inbox as WhatsApp.
--
--   1. social_channels: one row per connected Facebook Page or
--      Instagram professional account. Holds the (encrypted) Page
--      access token used to reply, and the verify token Meta's
--      webhook setup asks for. An Instagram row points at the Page it
--      is linked to (Instagram messaging goes through the Page token).
--   2. contacts gain fb_psid / ig_user_id / ig_username. A Messenger or
--      Instagram customer has no phone number, so `phone` stays ''
--      (the same convention migration 040 uses for BSUID-only
--      contacts) and these ids become the lookup keys. Unique per
--      account, partial, so WhatsApp-only rows stay out of the index.
--   3. conversations.channel says where a thread lives: 'whatsapp'
--      (every existing row), 'messenger' or 'instagram'. Replies go out
--      on the same channel. conversations.social_channel_id records the
--      Page / Instagram account the customer wrote to.
--
-- Idempotent and additive only — safe to re-run, no existing row
-- changes meaning.
-- ============================================================

CREATE TABLE IF NOT EXISTS social_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('messenger', 'instagram')),
  -- Facebook Page id (messenger) or Instagram professional account id
  -- (instagram). This is the id Meta puts in webhook `entry[].id`.
  external_id TEXT NOT NULL,
  -- The Facebook Page this channel sends through. Same as external_id
  -- for messenger; the linked Page for instagram.
  page_id TEXT NOT NULL,
  name TEXT,
  username TEXT,
  -- Page access token, encrypted with ENCRYPTION_KEY (same format as
  -- whatsapp_config.access_token).
  access_token TEXT NOT NULL,
  -- Encrypted verify token for Meta's webhook "Verify and save" step.
  verify_token TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- A Page / Instagram account belongs to one workspace, so an inbound
-- webhook resolves to exactly one row.
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_channels_platform_external
  ON social_channels (platform, external_id);

CREATE INDEX IF NOT EXISTS idx_social_channels_account
  ON social_channels (account_id);

ALTER TABLE social_channels ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS social_channels_select ON social_channels;
DROP POLICY IF EXISTS social_channels_insert ON social_channels;
DROP POLICY IF EXISTS social_channels_update ON social_channels;
DROP POLICY IF EXISTS social_channels_delete ON social_channels;
CREATE POLICY social_channels_select ON social_channels FOR SELECT USING (is_account_member(account_id));
CREATE POLICY social_channels_insert ON social_channels FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY social_channels_update ON social_channels FOR UPDATE USING (is_account_member(account_id, 'admin'));
CREATE POLICY social_channels_delete ON social_channels FOR DELETE USING (is_account_member(account_id, 'admin'));

COMMENT ON TABLE social_channels IS
  'Connected Facebook Pages (Messenger) and Instagram accounts whose messages appear in the inbox.';

-- ---- contacts ---------------------------------------------------
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS fb_psid TEXT,
  ADD COLUMN IF NOT EXISTS ig_user_id TEXT,
  ADD COLUMN IF NOT EXISTS ig_username TEXT;

COMMENT ON COLUMN contacts.fb_psid IS
  'Messenger page-scoped user id (PSID). Lookup key for Messenger customers.';
COMMENT ON COLUMN contacts.ig_user_id IS
  'Instagram-scoped user id (IGSID). Lookup key for Instagram customers.';
COMMENT ON COLUMN contacts.ig_username IS
  'Instagram username without @. Display only.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_account_fb_psid
  ON contacts (account_id, fb_psid)
  WHERE fb_psid IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_account_ig_user_id
  ON contacts (account_id, ig_user_id)
  WHERE ig_user_id IS NOT NULL;

-- ---- conversations ----------------------------------------------
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp';

ALTER TABLE conversations
  DROP CONSTRAINT IF EXISTS conversations_channel_check;
ALTER TABLE conversations
  ADD CONSTRAINT conversations_channel_check
  CHECK (channel IN ('whatsapp', 'messenger', 'instagram'));

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS social_channel_id UUID
    REFERENCES social_channels(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_social_channel
  ON conversations (social_channel_id);

COMMENT ON COLUMN conversations.channel IS
  'Where this thread lives: whatsapp, messenger or instagram. Replies are sent on the same channel.';
COMMENT ON COLUMN conversations.social_channel_id IS
  'The Facebook Page / Instagram account (social_channels row) the customer wrote to. NULL for WhatsApp.';

-- ---- redeem_invitation ------------------------------------------
-- Same function as migration 047, plus social_channels in the list of
-- tables that count as "this account has data", so accepting an
-- invitation never deletes a workspace with a connected Page.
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
