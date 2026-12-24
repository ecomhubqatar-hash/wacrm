-- 067_broadcast_lists
--
-- Saved broadcast lists: name a group of customers once (from an Excel
-- file, pasted numbers or the customer list) and send templates to it
-- again and again.
--
--   broadcast_lists         one row per list, names unique per account
--   broadcast_list_members  which customers are on it
--   broadcasts.list_id      which list a broadcast went to, so the list
--                           can show what was sent to it. Deleting a
--                           list keeps the broadcast history.
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS broadcast_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_broadcast_lists_account_name
  ON broadcast_lists (account_id, lower(btrim(name)));

DROP TRIGGER IF EXISTS set_updated_at ON broadcast_lists;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON broadcast_lists
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS broadcast_list_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id UUID NOT NULL REFERENCES broadcast_lists(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (list_id, contact_id)
);

CREATE INDEX IF NOT EXISTS idx_broadcast_list_members_contact
  ON broadcast_list_members (contact_id);

ALTER TABLE broadcasts
  ADD COLUMN IF NOT EXISTS list_id UUID REFERENCES broadcast_lists(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_broadcasts_list
  ON broadcasts (list_id, created_at DESC)
  WHERE list_id IS NOT NULL;

-- ---- access: same rules as broadcasts and contacts ---------------
ALTER TABLE broadcast_lists ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS broadcast_lists_select ON broadcast_lists;
DROP POLICY IF EXISTS broadcast_lists_modify ON broadcast_lists;
CREATE POLICY broadcast_lists_select ON broadcast_lists
  FOR SELECT USING (is_account_member(account_id));
CREATE POLICY broadcast_lists_modify ON broadcast_lists
  FOR ALL USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- The write check also requires the customer to belong to the list's
-- account, so a member of two accounts can't mix their customers.
ALTER TABLE broadcast_list_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS broadcast_list_members_select ON broadcast_list_members;
DROP POLICY IF EXISTS broadcast_list_members_modify ON broadcast_list_members;
CREATE POLICY broadcast_list_members_select ON broadcast_list_members
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM broadcast_lists l
      WHERE l.id = broadcast_list_members.list_id
        AND is_account_member(l.account_id)
    )
  );
CREATE POLICY broadcast_list_members_modify ON broadcast_list_members
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM broadcast_lists l
      WHERE l.id = broadcast_list_members.list_id
        AND is_account_member(l.account_id, 'agent')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM broadcast_lists l
      JOIN contacts c ON c.account_id = l.account_id
      WHERE l.id = broadcast_list_members.list_id
        AND c.id = broadcast_list_members.contact_id
        AND is_account_member(l.account_id, 'agent')
    )
  );

-- Closed while the workspace is unpaid, like every other table (066).
-- The members lock with their list: their policies read it.
DROP POLICY IF EXISTS workspace_open ON broadcast_lists;
CREATE POLICY workspace_open ON broadcast_lists AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.my_workspace_open()));

COMMENT ON TABLE broadcast_lists IS
  'Saved groups of customers to send broadcasts to.';
COMMENT ON COLUMN broadcasts.list_id IS
  'The saved list this broadcast was sent to, if any.';

-- ------------------------------------------------------------
-- Joining another account deletes your old, empty one. Same as in 062,
-- plus: an account with saved lists is not empty.
-- ------------------------------------------------------------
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
    UNION ALL SELECT 1 FROM broadcast_lists WHERE account_id = v_old_account_id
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
