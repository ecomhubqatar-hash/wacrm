-- Post-migration assertions for the CI job in
-- `.github/workflows/migrations.yml`.
--
-- `supabase db reset` already fails on any statement Postgres rejects,
-- so this is not about syntax. It's about the quieter failure: a
-- migration that applies cleanly and does nothing. Every DDL statement
-- in this repo is guarded with IF NOT EXISTS / ON CONFLICT so the files
-- can be re-run safely, and that same guard turns a typo'd object name
-- into a silent no-op with a green checkmark.
--
-- Keep this thin. It is a smoke test for "did the migrations actually
-- build the schema", not a spec of it — asserting every column here
-- would just be the migrations restated in a second place, drifting.
DO $$
BEGIN
  -- The core tables, from 001.
  IF to_regclass('public.messages') IS NULL THEN
    RAISE EXCEPTION 'public.messages is missing — migrations did not apply';
  END IF;
  IF to_regclass('public.whatsapp_config') IS NULL THEN
    RAISE EXCEPTION 'public.whatsapp_config is missing — migrations did not apply';
  END IF;

  -- Supabase provides the storage schema; migrations 016/020/023 write
  -- to it. If it is absent the bucket migrations silently accomplish
  -- nothing, which is precisely the case a plain "no errors" run hides.
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE EXCEPTION
      'storage.buckets is missing — the storage schema was not available when the bucket migrations ran';
  END IF;

  -- Buckets are UPSERTed, so their absence means the INSERT never ran.
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'chat-media') THEN
    RAISE EXCEPTION 'the chat-media bucket row was not created (migration 023)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'flow-media') THEN
    RAISE EXCEPTION 'the flow-media bucket row was not created (migration 016)';
  END IF;

  -- Account scoping (017) is load-bearing for every RLS policy.
  IF to_regclass('public.accounts') IS NULL THEN
    RAISE EXCEPTION 'public.accounts is missing — migration 017 did not apply';
  END IF;

  -- The BSUID index (040) is the only thing stopping a username-only
  -- WhatsApp sender from forking a new contact per inbound message. A
  -- typo in its name would apply cleanly and guarantee nothing.
  IF to_regclass('public.idx_contacts_account_wa_user_id') IS NULL THEN
    RAISE EXCEPTION
      'idx_contacts_account_wa_user_id is missing — migration 040 did not apply';
  END IF;

  -- 041 repairs create_broadcast_with_recipients, which 037/038 shipped
  -- with an ambiguous bare `RETURNING id, contact_id` (SQLSTATE 42702 on
  -- first call — plpgsql resolves names at execution, not CREATE, so a
  -- plain replay can't catch it). Assert the qualified form is what's
  -- actually installed.
  IF pg_get_functiondef(
       'public.create_broadcast_with_recipients(uuid,uuid,text,text,text,integer,uuid[],jsonb)'::regprocedure
     ) NOT LIKE '%RETURNING id, broadcast_recipients.contact_id%' THEN
    RAISE EXCEPTION
      'create_broadcast_with_recipients still has the ambiguous RETURNING — migration 041 did not apply';
  END IF;

  IF to_regprocedure(
       'public.create_broadcast_with_recipients(uuid,uuid,text,text,text,integer,uuid[],jsonb[])'
     ) IS NOT NULL THEN
    RAISE EXCEPTION
      'the JSONB[] overload of create_broadcast_with_recipients still exists — migration 049 did not apply';
  END IF;

  -- The failure-reason columns (042) are only ever written by the
  -- status webhook, which uses an untyped update — a missing column
  -- there is a runtime PostgREST error on every failed send, not a
  -- compile error.
  IF (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'messages'
      AND column_name IN ('error_code', 'error_title', 'error_details')
  ) <> 3 THEN
    RAISE EXCEPTION
      'messages.error_code/error_title/error_details are missing — migration 042 did not apply';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd IN ('SELECT', 'ALL')
      AND (roles && ARRAY['public', 'anon']::name[])
      AND (qual LIKE '%avatars%' OR qual LIKE '%flow-media%' OR qual LIKE '%chat-media%')
  ) THEN
    RAISE EXCEPTION
      'a storage SELECT policy on avatars/flow-media/chat-media still applies to anon — migration 043 did not apply';
  END IF;
  IF (
    SELECT COUNT(*) FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND cmd = 'SELECT'
      AND roles = ARRAY['authenticated']::name[]
      AND policyname IN (
        'Users can read their own avatar',
        'Members can read flow media',
        'Members can read chat media'
      )
  ) <> 3 THEN
    RAISE EXCEPTION
      'the scoped storage SELECT policies are missing — migration 043 did not apply';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(ARRAY[
      'public._bcast_bump(uuid,text,integer)',
      'public.recompute_broadcast_counts(uuid)',
      'public.claim_ai_reply_slot(uuid,integer)',
      'public.record_webhook_failure(uuid,integer)',
      'public.merge_duplicate_contacts()',
      'public.merge_duplicate_conversations()'
    ]::regprocedure[]) AS f(fn)
    WHERE has_function_privilege('anon', f.fn, 'EXECUTE')
       OR has_function_privilege('authenticated', f.fn, 'EXECUTE')
       OR NOT has_function_privilege('service_role', f.fn, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION
      'an internal SECURITY DEFINER function is still executable by anon/authenticated — migration 044 did not apply';
  END IF;

  -- 045 widens the automation_pending_executions status CHECK. It is a
  -- DROP + ADD by name, so a wrong constraint name would leave the old
  -- CHECK in place and every "wait for reply" park would be rejected at
  -- runtime, not at migration time.
  IF pg_get_constraintdef(
       (SELECT oid FROM pg_constraint
        WHERE conname = 'automation_pending_executions_status_check')
     ) NOT LIKE '%awaiting_reply%' THEN
    RAISE EXCEPTION
      'automation_pending_executions_status_check does not allow awaiting_reply — migration 045 did not apply';
  END IF;
  IF to_regclass('public.idx_automation_pending_awaiting_reply') IS NULL THEN
    RAISE EXCEPTION
      'idx_automation_pending_awaiting_reply is missing — migration 045 did not apply';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND column_default LIKE '%uuid_generate_v%'
  ) THEN
    RAISE EXCEPTION
      'a public column default still calls uuid-ossp; use gen_random_uuid() so a fresh hosted db push does not hit 42883';
  END IF;

  IF to_regprocedure('public.dashboard_overview(integer,text)') IS NULL THEN
    RAISE EXCEPTION 'public.dashboard_overview(integer, text) is missing — migration 059 did not apply';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'messages_track_conversation_times') THEN
    RAISE EXCEPTION 'messages_track_conversation_times trigger is missing — migration 059 did not apply';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'conversations_stamp_closed_at')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'deals_stamp_closed_at') THEN
    RAISE EXCEPTION 'closed_at triggers are missing — migration 059 did not apply';
  END IF;
  IF has_function_privilege('anon', 'public.dashboard_overview(integer,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute dashboard_overview — migration 059 grants are wrong';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
    WHERE r.rolname = 'authenticator'
      AND 'pgrst.db_pre_request=public.check_login' = ANY (s.setconfig)
  ) THEN
    RAISE EXCEPTION 'check_login is not the Data API pre-request hook — migration 069 did not apply';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables t
    WHERE t.pubname = 'supabase_realtime' AND t.schemaname = 'public'
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = t.tablename
          AND p.policyname = 'login_complete' AND p.permissive = 'RESTRICTIVE'
      )
  ) THEN
    RAISE EXCEPTION 'a realtime table has no login_complete policy (see migration 069) — a password-only session could read it';
  END IF;
  IF has_function_privilege('authenticated', 'public.complete_login(uuid,uuid,boolean,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'signed-in users can complete their own login — migration 069 grants are wrong';
  END IF;

  -- 065: the number limit must be enforced, and clients must not be able
  -- to raise their own limit or make themselves platform admins.
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'enforce_whatsapp_number_limit') THEN
    RAISE EXCEPTION 'enforce_whatsapp_number_limit trigger is missing — migration 065 did not apply';
  END IF;
  IF has_table_privilege('authenticated', 'public.account_plans', 'INSERT, UPDATE, DELETE')
     OR has_table_privilege('authenticated', 'public.platform_admins', 'SELECT, INSERT, UPDATE, DELETE') THEN
    RAISE EXCEPTION 'authenticated can write limits or read platform admins — migration 065 grants are wrong';
  END IF;

  -- 066: closed workspaces must be hidden by a policy that can only take
  -- access away, and clients must not touch prices, payments or their status.
  IF (SELECT count(*) FROM pg_policies
       WHERE policyname = 'workspace_open' AND permissive = 'RESTRICTIVE') <> 22 THEN
    RAISE EXCEPTION 'workspace_open policies are missing or permissive — migration 066 or 067 did not apply';
  END IF;
  IF has_table_privilege('authenticated', 'public.platform_settings', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_table_privilege('authenticated', 'public.account_payments', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_function_privilege('authenticated', 'public.record_client_payment(uuid,numeric,integer,text,text,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can reach prices or payments — migration 066 grants are wrong';
  END IF;

  -- 072: the AI agent comes with every plan, so only what needs an AI
  -- pack may be locked by my_workspace_has_ai().
  IF EXISTS (SELECT 1 FROM pg_policies
              WHERE policyname = 'ai_addon'
                AND tablename IN ('ai_configs', 'ai_knowledge_documents', 'ai_knowledge_chunks')) THEN
    RAISE EXCEPTION 'the AI agent is still locked by the AI pack — migration 072 did not apply';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'give_ai_trial_credits') THEN
    RAISE EXCEPTION 'new clients get no trial credits — migration 072 did not apply';
  END IF;
  IF has_table_privilege('authenticated', 'public.ai_packs', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_table_privilege('authenticated', 'public.ai_credit_usage', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_function_privilege('authenticated', 'public.use_ai_credits(uuid,integer,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.give_back_ai_credits(uuid,integer,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.add_ai_credits(uuid,integer,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can reach AI packs or credits — migration 070 or 072 grants are wrong';
  END IF;

  -- 068: the bot queue and the timer's token are for the server only, and
  -- a customer who opted out must have somewhere to be marked.
  IF has_table_privilege('authenticated', 'public.flow_events', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_table_privilege('authenticated', 'public.bot_timer_token', 'SELECT, INSERT, UPDATE, DELETE') THEN
    RAISE EXCEPTION 'authenticated can reach the bot queue or timer token — migration 068 grants are wrong';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'flow_events_%') <> 7 THEN
    RAISE EXCEPTION 'the triggers that queue bot events are missing — migration 068 did not apply';
  END IF;

  -- 071: rules and alerts are read-only for members, locked with the AI
  -- add-on, and the timer's token and the counters are for the server only.
  IF (SELECT count(*) FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename IN ('alert_settings', 'ai_rules', 'ai_rule_events')
         AND cmd = 'SELECT'
         AND qual LIKE '%my_workspace_has_ai%') <> 3 THEN
    RAISE EXCEPTION 'rules and alerts are not locked with the AI add-on — migration 071 did not apply';
  END IF;
  IF has_table_privilege('authenticated', 'public.alert_timer', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_function_privilege('authenticated', 'public.claim_ai_read(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.due_no_reply_alerts(timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can reach the alert timer — migration 071 grants are wrong';
  END IF;

  -- 076: addresses outside the team, and the links that confirm them, are
  -- for the server only.
  IF has_table_privilege('authenticated', 'public.alert_contacts', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_function_privilege('authenticated', 'public.claim_alert_confirmation(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can reach alert addresses — migration 076 grants are wrong';
  END IF;

  -- 073: only the server connects numbers and Pages, and members can't
  -- link their rows to another workspace's.
  IF has_table_privilege('authenticated', 'public.whatsapp_config', 'INSERT')
     OR has_column_privilege('authenticated', 'public.whatsapp_config', 'phone_number_id', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.whatsapp_config', 'mirror_inbound_media', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.social_channels', 'INSERT, UPDATE') THEN
    RAISE EXCEPTION 'write access to connected numbers or Pages is wrong — migration 073 did not apply';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE tgname = 'enforce_same_workspace') <> 14 THEN
    RAISE EXCEPTION 'links between workspaces are not refused everywhere — migration 073 did not apply';
  END IF;
  IF has_function_privilege('authenticated', 'public.workspace_of(text,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can look up workspaces — migration 073 grants are wrong';
  END IF;

  -- 074: the activity log can be read by admins and changed by nobody,
  -- and signed-out visitors have no tables.
  IF has_table_privilege('authenticated', 'public.activity_log', 'INSERT, UPDATE, DELETE')
     OR has_table_privilege('authenticated', 'public.login_devices', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_function_privilege('authenticated', 'public.note_login(uuid,uuid,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.log_activity(uuid,uuid,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can write the activity log — migration 074 grants are wrong';
  END IF;
  IF (SELECT count(*) FROM pg_trigger WHERE tgname = 'log_activity') <> 8 THEN
    RAISE EXCEPTION 'the activity log triggers are missing — migration 074 did not apply';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.role_table_grants
              WHERE grantee = 'anon' AND table_schema = 'public') THEN
    RAISE EXCEPTION 'anon still has table grants — migration 074 did not apply';
  END IF;

  -- 075: new clients get a trial, and it locks by itself.
  IF pg_get_functiondef('public.my_workspace_open()'::regprocedure) NOT LIKE '%trial_ends_at%'
     OR pg_get_functiondef('public.my_workspace_has_ai()'::regprocedure) NOT LIKE '%<> ''trial''%'
     OR pg_get_functiondef('public.create_account_plan()'::regprocedure) NOT LIKE '%trial_days%' THEN
    RAISE EXCEPTION 'the free trial is not enforced — migration 075 did not apply';
  END IF;

  -- 077: new clients accept the terms first, and the record can't be edited.
  IF pg_get_functiondef('public.my_workspace_open()'::regprocedure) NOT LIKE '%terms_version%'
     OR has_table_privilege('authenticated', 'public.terms_acceptances', 'SELECT, INSERT, UPDATE, DELETE')
     OR has_table_privilege('service_role', 'public.terms_acceptances', 'INSERT, UPDATE, DELETE')
     OR has_function_privilege('authenticated', 'public.accept_terms(uuid,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'accepting the terms is not enforced — migration 077 did not apply';
  END IF;

  RAISE NOTICE 'schema verification passed';
END
$$;

-- Two things this file has already been burned by, both verified in CI
-- rather than assumed:
--
-- 1. It must contain EXACTLY ONE statement. `supabase db query --file`
--    sends the whole file as a prepared statement, and a second
--    top-level statement fails with the distinctly unhelpful "cannot
--    insert multiple commands into a prepared statement" (commit
--    f91a6c8). Add assertions INSIDE the DO block above; do not append
--    a second one.
--
-- 2. A RAISE in here really does fail the job. A deliberately false
--    assertion (commit 42c7db0, run 31579334056) surfaced as
--    `failed to execute query: error: ...` and exited 1. This is not a
--    decorative green tick.
