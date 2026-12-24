-- ============================================================
-- 073_workspace_boundaries.sql — tighter rules between workspaces
--
-- 1. Connected numbers, Facebook Pages and Instagram accounts are written
--    by the server only, after Meta has confirmed who owns them.
-- 2. Rows that a signed-in user writes may only point at rows of the same
--    workspace.
--
-- Deploy the app first: older versions write numbers as the signed-in
-- user. Safe to run more than once, and with or without 067, 068 and 071.
-- Rows that exist are not touched or checked. Run it again after 067.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Connections
-- ------------------------------------------------------------
REVOKE INSERT, UPDATE, TRUNCATE ON public.whatsapp_config FROM anon, authenticated;
REVOKE INSERT, UPDATE, TRUNCATE ON public.social_channels FROM anon, authenticated;
-- The one switch the settings page writes itself. RLS still limits it to
-- the workspace's admins.
GRANT UPDATE (mirror_inbound_media) ON public.whatsapp_config TO authenticated;

-- ------------------------------------------------------------
-- 2. Links between rows
-- ------------------------------------------------------------

-- The workspace a row belongs to. NULL when there is no such row.
CREATE OR REPLACE FUNCTION public.workspace_of(p_kind TEXT, p_id UUID)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
BEGIN
  CASE p_kind
    WHEN 'user' THEN
      SELECT account_id INTO v_account FROM profiles WHERE user_id = p_id;
    WHEN 'channel' THEN
      SELECT account_id INTO v_account FROM (
        SELECT account_id FROM whatsapp_config WHERE id = p_id
        UNION ALL
        SELECT account_id FROM social_channels WHERE id = p_id
      ) c LIMIT 1;
    WHEN 'pipeline_stages' THEN
      SELECT p.account_id INTO v_account
        FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
       WHERE s.id = p_id;
    WHEN 'messages' THEN
      SELECT c.account_id INTO v_account
        FROM messages m JOIN conversations c ON c.id = m.conversation_id
       WHERE m.id = p_id;
    WHEN 'automation_steps' THEN
      SELECT a.account_id INTO v_account
        FROM automation_steps s JOIN automations a ON a.id = s.automation_id
       WHERE s.id = p_id;
    ELSE
      EXECUTE format('SELECT account_id FROM public.%I WHERE id = $1', p_kind)
        INTO v_account USING p_id;
  END CASE;
  RETURN v_account;
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_of(TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- Trigger arguments: how to find the row's own workspace (kind, column),
-- then the links to check (kind, column, kind, column, ...). The kind
-- 'account' means the column holds the workspace itself.
CREATE OR REPLACE FUNCTION public.enforce_same_workspace()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new JSONB := to_jsonb(NEW);
  v_old JSONB;
  v_own UUID;
  v_id UUID;
  v_other UUID;
  i INTEGER := 2;
BEGIN
  -- The server's own code picks rows by workspace already.
  IF auth.role() IS DISTINCT FROM 'authenticated' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD);
  END IF;

  v_own := (v_new->>TG_ARGV[1])::UUID;
  IF TG_ARGV[0] <> 'account' THEN
    v_own := public.workspace_of(TG_ARGV[0], v_own);
  END IF;

  WHILE i < TG_NARGS LOOP
    v_id := (v_new->>TG_ARGV[i + 1])::UUID;
    IF v_id IS NOT NULL
       AND (v_old IS NULL
            OR v_old->>TG_ARGV[i + 1] IS DISTINCT FROM v_new->>TG_ARGV[i + 1]
            OR v_old->>TG_ARGV[1] IS DISTINCT FROM v_new->>TG_ARGV[1]) THEN
      v_other := public.workspace_of(TG_ARGV[i], v_id);
      -- A row that doesn't exist is the foreign key's business.
      IF v_other IS NOT NULL AND v_other IS DISTINCT FROM v_own THEN
        RAISE EXCEPTION 'other_workspace' USING ERRCODE = '42501';
      END IF;
    END IF;
    i := i + 2;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_same_workspace() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v RECORD;
  v_args TEXT[];
BEGIN
  FOR v IN
    SELECT * FROM (VALUES
      ('contact_tags', 'contacts,contact_id,tags,tag_id'),
      ('contact_custom_values', 'contacts,contact_id,custom_fields,custom_field_id'),
      ('contact_notes', 'account,account_id,contacts,contact_id'),
      ('conversations', 'account,account_id,contacts,contact_id,whatsapp_config,whatsapp_config_id,social_channels,social_channel_id'),
      ('messages', 'conversations,conversation_id,messages,reply_to_message_id'),
      ('message_reactions', 'messages,message_id,conversations,conversation_id'),
      ('deals', 'account,account_id,contacts,contact_id,conversations,conversation_id,pipelines,pipeline_id,pipeline_stages,stage_id,profiles,assigned_to'),
      ('broadcasts', 'account,account_id,broadcast_lists,list_id'),
      ('broadcast_recipients', 'broadcasts,broadcast_id,contacts,contact_id'),
      ('broadcast_list_members', 'broadcast_lists,list_id,contacts,contact_id'),
      ('automation_steps', 'automations,automation_id,automation_steps,parent_step_id'),
      ('ai_knowledge_chunks', 'account,account_id,ai_knowledge_documents,document_id'),
      ('ai_configs', 'account,account_id,user,handoff_agent_id'),
      ('channel_members', 'account,account_id,channel,channel_id,user,user_id')
    ) AS t(tbl, args)
  LOOP
    v_args := string_to_array(v.args, ',');
    -- A table or link from an update that hasn't been run here.
    CONTINUE WHEN to_regclass('public.' || v.tbl) IS NULL;
    IF EXISTS (
      SELECT 1 FROM generate_series(2, array_length(v_args, 1), 2) i
       WHERE NOT EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = v.tbl AND column_name = v_args[i])
    ) THEN
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS enforce_same_workspace ON public.%I', v.tbl);
    EXECUTE format(
      'CREATE TRIGGER enforce_same_workspace BEFORE INSERT OR UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.enforce_same_workspace(%s)',
      v.tbl,
      (SELECT string_agg(quote_literal(a), ', ' ORDER BY n)
         FROM unnest(v_args) WITH ORDINALITY AS x(a, n)));
  END LOOP;
END $$;
