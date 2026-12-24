-- ============================================================
-- 074_activity_log.sql — who did what, and logins from new devices
--
-- activity_log   the security-relevant things that happen in a workspace:
--                logins, team changes, API keys, connected numbers and
--                Pages, webhooks, deleted contacts and chats. Written by
--                triggers, so it also covers changes made outside the app.
--                Owners and admins can read it; nobody can change it.
--                Kept for one year.
-- login_devices  browsers each person has logged in from. The app emails
--                them when a login comes from one that isn't here.
--
-- Also takes away table and function rights that signed-out visitors were
-- given by default and never use.
--
-- Safe to run more than once.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.activity_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  -- Null when the system did it. The name is kept as it was at the time.
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  user_name TEXT,
  action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::JSONB,
  -- Logins only: each session is written down once.
  session_id UUID UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_activity_log_account
  ON public.activity_log (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.login_devices (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, device_hash)
);

ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.activity_log, public.login_devices FROM anon, authenticated;
GRANT SELECT ON public.activity_log TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.activity_log, public.login_devices TO service_role;

DROP POLICY IF EXISTS activity_log_select ON public.activity_log;
CREATE POLICY activity_log_select ON public.activity_log
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

-- ------------------------------------------------------------
-- Writing it
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_activity(
  p_account UUID, p_user UUID, p_action TEXT, p_detail JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- From an account that is being deleted there is nothing to keep.
  INSERT INTO activity_log (account_id, user_id, user_name, action, detail)
  SELECT a.id, p.user_id, COALESCE(NULLIF(p.full_name, ''), p.email), p_action,
         jsonb_strip_nulls(COALESCE(p_detail, '{}'::JSONB))
    FROM accounts a
    LEFT JOIN profiles p ON p.user_id = p_user
   WHERE a.id = p_account;
  IF random() < 0.01 THEN
    DELETE FROM activity_log
     WHERE account_id = p_account AND created_at < NOW() - INTERVAL '1 year';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.log_row_activity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row JSONB := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  v_account UUID := (v_row->>'account_id')::UUID;
  v_actor UUID := auth.uid();
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'profiles' THEN
      IF NEW.account_id IS DISTINCT FROM OLD.account_id THEN
        PERFORM log_activity(OLD.account_id, v_actor, 'member_removed',
          jsonb_build_object('name', COALESCE(NULLIF(OLD.full_name, ''), OLD.email)));
        PERFORM log_activity(NEW.account_id, v_actor, 'member_joined',
          jsonb_build_object('name', COALESCE(NULLIF(NEW.full_name, ''), NEW.email),
                             'role', NEW.account_role))
        -- Not for the new workspace a removed person is given.
        FROM accounts a WHERE a.id = NEW.account_id AND a.owner_user_id <> NEW.user_id;
      ELSIF NEW.account_role IS DISTINCT FROM OLD.account_role THEN
        PERFORM log_activity(v_account, v_actor, 'role_changed',
          jsonb_build_object('name', COALESCE(NULLIF(NEW.full_name, ''), NEW.email),
                             'from', OLD.account_role, 'role', NEW.account_role));
      END IF;
    WHEN 'account_invitations' THEN
      -- A used or expired invitation going away is not news.
      IF TG_OP = 'INSERT' THEN
        PERFORM log_activity(v_account, v_actor, 'invite_created',
          jsonb_build_object('role', NEW.role, 'name', NEW.label));
      ELSIF OLD.accepted_at IS NULL AND OLD.expires_at > NOW() THEN
        PERFORM log_activity(v_account, v_actor, 'invite_removed',
          jsonb_build_object('role', OLD.role, 'name', OLD.label));
      END IF;
    WHEN 'api_keys' THEN
      IF TG_OP = 'INSERT' THEN
        PERFORM log_activity(v_account, v_actor, 'api_key_created', jsonb_build_object('name', NEW.name));
      ELSIF TG_OP = 'DELETE' THEN
        PERFORM log_activity(v_account, v_actor, 'api_key_removed', jsonb_build_object('name', OLD.name));
      ELSIF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN
        PERFORM log_activity(v_account, v_actor, 'api_key_removed', jsonb_build_object('name', NEW.name));
      END IF;
    WHEN 'whatsapp_config' THEN
      -- The server saves numbers, and notes who asked for it.
      PERFORM log_activity(v_account,
        CASE WHEN TG_OP = 'INSERT' THEN COALESCE(v_actor, (v_row->>'user_id')::UUID) ELSE v_actor END,
        CASE WHEN TG_OP = 'INSERT' THEN 'number_added' ELSE 'number_removed' END,
        jsonb_build_object('name', COALESCE(v_row->>'label', v_row->>'phone_number_id')));
    WHEN 'social_channels' THEN
      PERFORM log_activity(v_account,
        CASE WHEN TG_OP = 'INSERT' THEN COALESCE(v_actor, (v_row->>'user_id')::UUID) ELSE v_actor END,
        CASE WHEN TG_OP = 'INSERT' THEN 'page_added' ELSE 'page_removed' END,
        jsonb_build_object('name', COALESCE(v_row->>'name', v_row->>'external_id')));
    WHEN 'webhook_endpoints' THEN
      PERFORM log_activity(v_account, v_actor,
        CASE WHEN TG_OP = 'INSERT' THEN 'webhook_added' ELSE 'webhook_removed' END,
        jsonb_build_object('name', substring(v_row->>'url' FROM '^[a-z]+://([^/?#]+)')));
  END CASE;
  RETURN NULL;
END;
$$;

-- One line per delete, however many rows it took.
CREATE OR REPLACE FUNCTION public.log_deleted_rows()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Chats that go because their contact was deleted are counted there.
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;
  PERFORM log_activity(d.account_id, auth.uid(), TG_ARGV[0], jsonb_build_object('count', d.n))
     FROM (SELECT account_id, count(*) AS n FROM deleted GROUP BY account_id) d;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS log_activity ON public.profiles;
CREATE TRIGGER log_activity AFTER UPDATE OF account_id, account_role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.log_row_activity();
DROP TRIGGER IF EXISTS log_activity ON public.account_invitations;
CREATE TRIGGER log_activity AFTER INSERT OR DELETE ON public.account_invitations
  FOR EACH ROW EXECUTE FUNCTION public.log_row_activity();
DROP TRIGGER IF EXISTS log_activity ON public.api_keys;
CREATE TRIGGER log_activity AFTER INSERT OR DELETE OR UPDATE OF revoked_at ON public.api_keys
  FOR EACH ROW EXECUTE FUNCTION public.log_row_activity();
DROP TRIGGER IF EXISTS log_activity ON public.whatsapp_config;
CREATE TRIGGER log_activity AFTER INSERT OR DELETE ON public.whatsapp_config
  FOR EACH ROW EXECUTE FUNCTION public.log_row_activity();
DROP TRIGGER IF EXISTS log_activity ON public.social_channels;
CREATE TRIGGER log_activity AFTER INSERT OR DELETE ON public.social_channels
  FOR EACH ROW EXECUTE FUNCTION public.log_row_activity();
DROP TRIGGER IF EXISTS log_activity ON public.webhook_endpoints;
CREATE TRIGGER log_activity AFTER INSERT OR DELETE ON public.webhook_endpoints
  FOR EACH ROW EXECUTE FUNCTION public.log_row_activity();
DROP TRIGGER IF EXISTS log_activity ON public.contacts;
CREATE TRIGGER log_activity AFTER DELETE ON public.contacts
  REFERENCING OLD TABLE AS deleted
  FOR EACH STATEMENT EXECUTE FUNCTION public.log_deleted_rows('contacts_deleted');
DROP TRIGGER IF EXISTS log_activity ON public.conversations;
CREATE TRIGGER log_activity AFTER DELETE ON public.conversations
  REFERENCING OLD TABLE AS deleted
  FOR EACH STATEMENT EXECUTE FUNCTION public.log_deleted_rows('chats_deleted');

-- ------------------------------------------------------------
-- Logins. Returns what the device is to this person:
--   'noted'  this session was written down before
--   'first'  nothing to compare with yet
--   'known' / 'new'
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.note_login(
  p_user UUID, p_session UUID, p_device_hash TEXT, p_detail JSONB
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_device TEXT;
BEGIN
  v_device := CASE
    WHEN EXISTS (SELECT 1 FROM login_devices WHERE user_id = p_user AND device_hash = p_device_hash) THEN 'known'
    WHEN EXISTS (SELECT 1 FROM login_devices WHERE user_id = p_user) THEN 'new'
    ELSE 'first' END;

  INSERT INTO activity_log (account_id, user_id, user_name, action, detail, session_id)
  SELECT account_id, user_id, COALESCE(NULLIF(full_name, ''), email),
         CASE WHEN v_device = 'new' THEN 'login_new_device' ELSE 'login' END,
         jsonb_strip_nulls(COALESCE(p_detail, '{}'::JSONB)), p_session
    FROM profiles WHERE user_id = p_user
  ON CONFLICT (session_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN 'noted';
  END IF;

  INSERT INTO login_devices (user_id, device_hash) VALUES (p_user, p_device_hash)
  ON CONFLICT (user_id, device_hash) DO UPDATE SET last_seen_at = NOW();
  RETURN v_device;
END;
$$;

REVOKE ALL ON FUNCTION
  public.log_activity(UUID, UUID, TEXT, JSONB),
  public.log_row_activity(),
  public.log_deleted_rows(),
  public.note_login(UUID, UUID, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.note_login(UUID, UUID, TEXT, JSONB) TO service_role;

-- ------------------------------------------------------------
-- Signed-out visitors only ever look up an invitation, through
-- peek_invitation(). They need no table at all.
-- ------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;

DO $$
DECLARE
  v_fn REGPROCEDURE;
BEGIN
  FOR v_fn IN
    SELECT p.oid::REGPROCEDURE FROM pg_proc p
     WHERE p.pronamespace = 'public'::REGNAMESPACE
       AND p.proname IN ('redeem_invitation', 'remove_account_member', 'set_member_role',
                         'transfer_account_ownership', 'touch_presence', 'filter_contacts_by_tags',
                         'match_ai_knowledge_fts', 'match_ai_knowledge_semantic')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', v_fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', v_fn);
  END LOOP;
END $$;
