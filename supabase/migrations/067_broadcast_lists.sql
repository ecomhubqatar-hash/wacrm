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
-- 065 and 066 are used by the client-plans work; this file does not
-- depend on them.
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

COMMENT ON TABLE broadcast_lists IS
  'Saved groups of customers to send broadcasts to.';
COMMENT ON COLUMN broadcasts.list_id IS
  'The saved list this broadcast was sent to, if any.';
