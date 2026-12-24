-- 069_login_codes
--
-- A code by email on every login, and two-factor with an authenticator app.
--
--   Supabase hands out a session as soon as the password is right, so the
--   second step is tracked here, per session, and enforced in the database:
--     - check_login() runs before every Data API request (tables and RPCs)
--     - the login_complete policies cover Realtime and Storage, which the
--       request hook does not reach
--   Only signed-in browser sessions are checked. The service role (webhooks,
--   cron, public API) and signed-out visitors are not affected.
--
--   login_settings.email_codes_on   off until the person who runs the
--                                   install turns it on in Settings →
--                                   Login & security, which first proves that
--                                   an emailed code arrives.
--   login_code_skips                users who may log in without the emailed
--                                   code.
--   Two-factor factors themselves live in Supabase Auth (auth.mfa_factors).
--
--   EMERGENCY: if email stops working and nobody can log in, run
--     UPDATE login_settings SET email_codes_on = FALSE;
--   in the Supabase SQL editor.
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS login_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  email_codes_on BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
INSERT INTO login_settings (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS login_code_skips (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Which steps a session has passed. No foreign key to auth.sessions:
-- Supabase manages that table; complete_login() clears old rows.
CREATE TABLE IF NOT EXISTS login_sessions (
  session_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email_ok BOOLEAN NOT NULL DEFAULT FALSE,
  -- Set only by a backup code. The normal route is the session's own aal2.
  app_ok BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_login_sessions_user ON login_sessions (user_id);

CREATE TABLE IF NOT EXISTS login_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id UUID NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_codes_user ON login_codes (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS login_backup_codes (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, code_hash)
);

ALTER TABLE login_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_code_skips ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_backup_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON login_settings, login_code_skips, login_sessions, login_codes, login_backup_codes
  FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON login_settings, login_code_skips, login_sessions, login_codes, login_backup_codes
  TO service_role;

-- ------------------------------------------------------------
-- What the calling session still has to do
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.login_state()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claims JSONB := auth.jwt();
  v_user UUID := auth.uid();
  v_session UUID;
  v_email_ok BOOLEAN := FALSE;
  v_app_ok BOOLEAN := FALSE;
BEGIN
  IF v_user IS NULL OR v_claims->>'role' IS DISTINCT FROM 'authenticated' THEN
    RETURN jsonb_build_object('email', FALSE, 'app', FALSE);
  END IF;

  v_session := NULLIF(v_claims->>'session_id', '')::UUID;
  SELECT s.email_ok, s.app_ok INTO v_email_ok, v_app_ok
  FROM public.login_sessions s
  WHERE s.session_id = v_session AND s.user_id = v_user;

  RETURN jsonb_build_object(
    'email',
      NOT COALESCE(v_email_ok, FALSE)
      AND EXISTS (SELECT 1 FROM public.login_settings WHERE email_codes_on)
      AND NOT EXISTS (SELECT 1 FROM public.login_code_skips k WHERE k.user_id = v_user),
    'app',
      NOT COALESCE(v_app_ok, FALSE)
      AND v_claims->>'aal' IS DISTINCT FROM 'aal2'
      AND EXISTS (
        SELECT 1 FROM auth.mfa_factors f
        WHERE f.user_id = v_user AND f.status = 'verified'
      )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.login_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.login_state() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.login_is_complete()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NOT ((s->>'email')::BOOLEAN OR (s->>'app')::BOOLEAN)
  FROM public.login_state() s;
$$;
REVOKE ALL ON FUNCTION public.login_is_complete() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_is_complete() TO anon, authenticated, service_role;

-- ------------------------------------------------------------
-- Enforcement
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_login()
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- An unfinished login may ask what is missing, and nothing else.
  IF auth.role() IS DISTINCT FROM 'authenticated'
     OR COALESCE(current_setting('request.path', TRUE), '') ~ '(^|/)rpc/login_state/?$' THEN
    RETURN;
  END IF;
  IF NOT public.login_is_complete() THEN
    RAISE EXCEPTION 'login_incomplete' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.check_login() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_login() TO anon, authenticated, service_role;

ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.check_login';

DO $$
DECLARE
  v_table RECORD;
BEGIN
  FOR v_table IN
    SELECT schemaname, tablename FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
    UNION ALL
    SELECT 'storage', 'objects'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS login_complete ON %I.%I',
      v_table.schemaname, v_table.tablename);
    -- (SELECT ...) so it is worked out once per query, not once per row.
    EXECUTE format(
      'CREATE POLICY login_complete ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING ((SELECT public.login_is_complete())) WITH CHECK ((SELECT public.login_is_complete()))',
      v_table.schemaname, v_table.tablename);
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- Server-only steps. The app sends the email and hashes the codes.
-- ------------------------------------------------------------

-- Marks steps as passed for one session.
CREATE OR REPLACE FUNCTION public.complete_login(
  p_user UUID, p_session UUID, p_email BOOLEAN, p_app BOOLEAN
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.login_sessions l
  WHERE l.user_id = p_user
    AND NOT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id = l.session_id);

  INSERT INTO public.login_sessions (session_id, user_id, email_ok, app_ok)
  VALUES (p_session, p_user, p_email, p_app)
  ON CONFLICT (session_id) DO UPDATE
    SET email_ok = login_sessions.email_ok OR EXCLUDED.email_ok,
        app_ok = login_sessions.app_ok OR EXCLUDED.app_ok;
END;
$$;

-- Registers a code about to be emailed. Codes last 10 minutes.
--   {"status": "send", "id": ...}   go ahead and send it
--   {"status": "sent"}              a code is already on its way (p_again = false)
--   {"status": "wait", "seconds"}   asked again too soon
--   {"status": "limit"}             5 in 15 minutes or 20 in a day, across all
--                                   of this user's sessions
CREATE OR REPLACE FUNCTION public.begin_login_code(
  p_user UUID, p_session UUID, p_hash TEXT, p_again BOOLEAN
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_last TIMESTAMPTZ;
  v_expires TIMESTAMPTZ;
  v_attempts INTEGER;
  v_recent INTEGER;
  v_day INTEGER;
  v_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('login_codes:' || p_user, 0));
  DELETE FROM public.login_codes
  WHERE user_id = p_user AND created_at < now() - INTERVAL '1 day';

  SELECT created_at, expires_at, attempts INTO v_last, v_expires, v_attempts
  FROM public.login_codes
  WHERE user_id = p_user AND session_id = p_session
  ORDER BY created_at DESC LIMIT 1;

  IF NOT p_again AND v_expires > now() AND v_attempts < 5 THEN
    RETURN jsonb_build_object('status', 'sent');
  END IF;
  IF v_last > now() - INTERVAL '30 seconds' THEN
    RETURN jsonb_build_object('status', 'wait', 'seconds',
      CEIL(EXTRACT(EPOCH FROM v_last + INTERVAL '30 seconds' - now())));
  END IF;

  SELECT count(*) FILTER (WHERE created_at > now() - INTERVAL '15 minutes'), count(*)
  INTO v_recent, v_day
  FROM public.login_codes WHERE user_id = p_user;
  IF v_recent >= 5 OR v_day >= 20 THEN
    RETURN jsonb_build_object('status', 'limit');
  END IF;

  INSERT INTO public.login_codes (user_id, session_id, code_hash, expires_at)
  VALUES (p_user, p_session, p_hash, now() + INTERVAL '10 minutes')
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('status', 'send', 'id', v_id);
END;
$$;

-- Checks an emailed code: 'ok', 'wrong', or 'expired' (also after 5 wrong
-- tries, when a new code is needed). Any live code of the session counts,
-- so a slow first email still works after asking for a second.
CREATE OR REPLACE FUNCTION public.check_login_code(
  p_user UUID, p_session UUID, p_hash TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_latest UUID;
  v_attempts INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('login_codes:' || p_user, 0));

  SELECT id, attempts INTO v_latest, v_attempts
  FROM public.login_codes
  WHERE user_id = p_user AND session_id = p_session AND expires_at > now()
  ORDER BY created_at DESC LIMIT 1;
  IF v_latest IS NULL OR v_attempts >= 5 THEN
    RETURN 'expired';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.login_codes
    WHERE user_id = p_user AND session_id = p_session
      AND expires_at > now() AND code_hash = p_hash
  ) THEN
    -- Expired rather than deleted: they still count towards the send limit.
    UPDATE public.login_codes SET expires_at = now()
    WHERE user_id = p_user AND session_id = p_session AND expires_at > now();
    PERFORM public.complete_login(p_user, p_session, TRUE, FALSE);
    RETURN 'ok';
  END IF;

  UPDATE public.login_codes SET attempts = attempts + 1 WHERE id = v_latest;
  RETURN 'wrong';
END;
$$;

-- A backup code finishes the whole login, once.
CREATE OR REPLACE FUNCTION public.use_backup_code(
  p_user UUID, p_session UUID, p_hash TEXT
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.login_backup_codes SET used_at = now()
  WHERE user_id = p_user AND code_hash = p_hash AND used_at IS NULL;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;
  PERFORM public.complete_login(p_user, p_session, TRUE, TRUE);
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.replace_backup_codes(p_user UUID, p_hashes TEXT[])
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.login_backup_codes WHERE user_id = p_user;
  INSERT INTO public.login_backup_codes (user_id, code_hash)
  SELECT p_user, h FROM unnest(p_hashes) h;
$$;

-- Turning codes on does not interrupt anyone who is already logged in:
-- they get a code the next time they log in.
CREATE OR REPLACE FUNCTION public.set_email_codes(p_on BOOLEAN, p_by UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_on AND NOT EXISTS (SELECT 1 FROM public.login_settings WHERE email_codes_on) THEN
    INSERT INTO public.login_sessions (session_id, user_id, email_ok)
    SELECT s.id, s.user_id, TRUE FROM auth.sessions s
    ON CONFLICT (session_id) DO UPDATE SET email_ok = TRUE;
  END IF;
  UPDATE public.login_settings
  SET email_codes_on = p_on, updated_at = now(), updated_by = p_by
  WHERE id;
END;
$$;

CREATE OR REPLACE FUNCTION public.login_user_id(p_email TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id FROM auth.users WHERE lower(email) = lower(trim(p_email)) LIMIT 1;
$$;

-- Who may change the login rules for everyone: platform_admins (migration
-- 065) where it exists, otherwise the owner of the oldest workspace.
CREATE OR REPLACE FUNCTION public.is_login_admin(p_user UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin BOOLEAN;
BEGIN
  IF to_regclass('public.platform_admins') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = $1)'
    INTO v_admin USING p_user;
    RETURN v_admin;
  END IF;
  RETURN p_user = (
    SELECT owner_user_id FROM public.accounts ORDER BY created_at, id LIMIT 1
  );
END;
$$;

DO $$
DECLARE
  v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'complete_login(uuid, uuid, boolean, boolean)',
    'begin_login_code(uuid, uuid, text, boolean)',
    'check_login_code(uuid, uuid, text)',
    'use_backup_code(uuid, uuid, text)',
    'replace_backup_codes(uuid, text[])',
    'set_email_codes(boolean, uuid)',
    'login_user_id(text)',
    'is_login_admin(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', v_fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', v_fn);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
