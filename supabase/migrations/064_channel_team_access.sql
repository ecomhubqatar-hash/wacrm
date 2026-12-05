-- 064_channel_team_access
--
-- Manage channels: choose which team members see each channel's chats.
--
--   channel_members lists, per WhatsApp number (whatsapp_config) or
--   Facebook Page / Instagram account (social_channels), the members
--   who may see that channel's conversations.
--
--   Rules (enforced in the database, so the inbox, search, contacts
--   page and API all agree):
--     * A channel with nobody listed is visible to everyone in the
--       workspace — exactly how things worked before this migration.
--     * Once at least one member is listed, only those members see its
--       chats. Owners and admins always see everything, and a member
--       always sees a chat that is assigned to them.
--     * WhatsApp chats with no number recorded belong to the default
--       number.
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS channel_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  channel_kind TEXT NOT NULL CHECK (channel_kind IN ('whatsapp', 'social')),
  channel_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_kind, channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_members_account
  ON channel_members (account_id);
CREATE INDEX IF NOT EXISTS idx_channel_members_channel
  ON channel_members (channel_kind, channel_id);

ALTER TABLE channel_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS channel_members_select ON channel_members;
DROP POLICY IF EXISTS channel_members_write ON channel_members;
CREATE POLICY channel_members_select ON channel_members
  FOR SELECT USING (is_account_member(account_id));
CREATE POLICY channel_members_write ON channel_members
  FOR ALL USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

-- Remove a channel's list when the channel itself is removed.
CREATE OR REPLACE FUNCTION public.cleanup_channel_members()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM channel_members
  WHERE channel_id = OLD.id
    AND channel_kind = TG_ARGV[0];
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS whatsapp_config_cleanup_members ON whatsapp_config;
CREATE TRIGGER whatsapp_config_cleanup_members
  AFTER DELETE ON whatsapp_config
  FOR EACH ROW EXECUTE FUNCTION public.cleanup_channel_members('whatsapp');

DROP TRIGGER IF EXISTS social_channels_cleanup_members ON social_channels;
CREATE TRIGGER social_channels_cleanup_members
  AFTER DELETE ON social_channels
  FOR EACH ROW EXECUTE FUNCTION public.cleanup_channel_members('social');

-- Can the signed-in user see a conversation on this channel?
CREATE OR REPLACE FUNCTION public.can_view_conversation_channel(
  p_account_id UUID,
  p_channel TEXT,
  p_whatsapp_config_id UUID,
  p_social_channel_id UUID,
  p_assigned_agent_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kind TEXT;
  v_channel UUID;
BEGIN
  -- Fast path: this workspace hasn't limited any channel.
  IF NOT EXISTS (SELECT 1 FROM channel_members WHERE account_id = p_account_id) THEN
    RETURN TRUE;
  END IF;

  IF auth.uid() IS NULL THEN
    RETURN TRUE; -- service role / server jobs are not limited here
  END IF;

  IF p_assigned_agent_id IS NOT NULL AND p_assigned_agent_id = auth.uid() THEN
    RETURN TRUE;
  END IF;

  IF is_account_member(p_account_id, 'admin') THEN
    RETURN TRUE;
  END IF;

  IF COALESCE(p_channel, 'whatsapp') = 'whatsapp' THEN
    v_kind := 'whatsapp';
    v_channel := p_whatsapp_config_id;
    IF v_channel IS NULL THEN
      SELECT id INTO v_channel
      FROM whatsapp_config
      WHERE account_id = p_account_id AND is_default
      LIMIT 1;
    END IF;
  ELSE
    v_kind := 'social';
    v_channel := p_social_channel_id;
  END IF;

  IF v_channel IS NULL THEN
    RETURN TRUE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM channel_members
    WHERE channel_kind = v_kind AND channel_id = v_channel
  ) THEN
    RETURN TRUE; -- nobody listed = everyone
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM channel_members
    WHERE channel_kind = v_kind
      AND channel_id = v_channel
      AND user_id = auth.uid()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_view_conversation_channel(UUID, TEXT, UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_conversation_channel(UUID, TEXT, UUID, UUID, UUID) TO authenticated;

-- RESTRICTIVE: combined with AND on top of the existing membership
-- policy, so it can only ever hide rows, never reveal extra ones.
-- Messages are read through a conversations sub-select in their own
-- policy, so they follow automatically.
DROP POLICY IF EXISTS conversations_channel_access ON conversations;
CREATE POLICY conversations_channel_access ON conversations
  AS RESTRICTIVE
  FOR SELECT
  USING (
    can_view_conversation_channel(
      account_id,
      channel,
      whatsapp_config_id,
      social_channel_id,
      assigned_agent_id
    )
  );

COMMENT ON TABLE channel_members IS
  'Which team members see each channel''s chats. No rows for a channel = everyone sees it.';
