-- ============================================================
-- 068_bot_events
--
-- More ways for a bot to start, and more steps it can take.
--
--   flows / flow_nodes   wider CHECKs for the new triggers and blocks
--   contacts.opted_out_at  customer asked not to get broadcasts
--   flow_events          small queue of things that happened in the CRM
--                        (chat closed, customer added, ...). Triggers on
--                        the real tables fill it, whoever made the
--                        change: a team member, the API, an automation
--                        or WhatsApp. The app reads it and starts bots.
--   bot_timer_token      lets a timer in this database call the app's
--                        cron addresses without copying a secret around
--
-- A row is queued only while the account has an active bot for that
-- event, so accounts that don't use these triggers pay nothing.
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
ALTER TABLE flows
  ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword',
    'first_inbound_message',
    'manual',
    'no_keyword_match',
    'first_daily_message',
    'conversation_reopened',
    'any_message',
    'message_from_ad',
    'lead_from_ad',
    'conversation_opened',
    'conversation_closed',
    'agent_assigned',
    'new_contact',
    'contact_field_changed',
    'template_delivered',
    'webhook'
  ));

ALTER TABLE flow_nodes DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;
ALTER TABLE flow_nodes
  ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start',
    'send_buttons',
    'send_list',
    'send_message',
    'send_media',
    'send_template',
    'send_location',
    'collect_input',
    'condition',
    'switch',
    'business_hours',
    'delay',
    'wait_until',
    'set_tag',
    'set_field',
    'add_to_list',
    'opt_out',
    'assign_agent',
    'close_conversation',
    'format_date',
    'format_phone',
    'http_fetch',
    'http_request',
    'ai_reply',
    'handoff',
    'end'
  ));

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS opted_out_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_contacts_opted_out
  ON contacts (account_id)
  WHERE opted_out_at IS NOT NULL;

-- ------------------------------------------------------------
-- Queue
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS flow_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_flow_events_pending
  ON flow_events (created_at)
  WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_flow_events_processed
  ON flow_events (processed_at)
  WHERE processed_at IS NOT NULL;

-- Service role only: no policies on purpose.
ALTER TABLE flow_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION queue_flow_event(
  p_account_id UUID,
  p_contact_id UUID,
  p_conversation_id UUID,
  p_event_type TEXT,
  p_payload JSONB
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO flow_events (account_id, contact_id, conversation_id, event_type, payload)
  SELECT p_account_id, p_contact_id, p_conversation_id, p_event_type, COALESCE(p_payload, '{}'::jsonb)
  WHERE p_account_id IS NOT NULL
    AND p_contact_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM flows
      WHERE account_id = p_account_id
        AND status = 'active'
        AND trigger_type = p_event_type
    );
EXCEPTION WHEN OTHERS THEN
  -- A bot that doesn't start must never stop a chat or customer from
  -- being saved.
  RAISE WARNING 'queue_flow_event(%) failed: %', p_event_type, SQLERRM;
END;
$$;
REVOKE ALL ON FUNCTION queue_flow_event(UUID, UUID, UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- What fills it
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION flow_events_from_conversation() RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Bots only run on WhatsApp chats.
  IF NEW.channel IS DISTINCT FROM 'whatsapp' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'closed' THEN
      PERFORM queue_flow_event(NEW.account_id, NEW.contact_id, NEW.id, 'conversation_opened', '{}'::jsonb);
    END IF;
    RETURN NULL;
  END IF;

  IF NEW.status = 'closed' AND OLD.status <> 'closed' THEN
    PERFORM queue_flow_event(NEW.account_id, NEW.contact_id, NEW.id, 'conversation_closed', '{}'::jsonb);
  ELSIF OLD.status = 'closed' AND NEW.status <> 'closed' THEN
    PERFORM queue_flow_event(NEW.account_id, NEW.contact_id, NEW.id, 'conversation_opened', '{}'::jsonb);
  END IF;

  IF NEW.assigned_agent_id IS NOT NULL
     AND NEW.assigned_agent_id IS DISTINCT FROM OLD.assigned_agent_id THEN
    PERFORM queue_flow_event(
      NEW.account_id, NEW.contact_id, NEW.id, 'agent_assigned',
      jsonb_build_object('agent_id', NEW.assigned_agent_id)
    );
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS flow_events_conversation_insert ON conversations;
CREATE TRIGGER flow_events_conversation_insert
  AFTER INSERT ON conversations
  FOR EACH ROW EXECUTE FUNCTION flow_events_from_conversation();

DROP TRIGGER IF EXISTS flow_events_conversation_update ON conversations;
CREATE TRIGGER flow_events_conversation_update
  AFTER UPDATE OF status, assigned_agent_id ON conversations
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status
        OR OLD.assigned_agent_id IS DISTINCT FROM NEW.assigned_agent_id)
  EXECUTE FUNCTION flow_events_from_conversation();

-- One customer at a time. A file import adds many rows in one go, and
-- messaging all of them is what a broadcast is for.
CREATE OR REPLACE FUNCTION flow_events_from_new_contact() RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
BEGIN
  IF (SELECT count(*) FROM new_rows) <> 1 THEN
    RETURN NULL;
  END IF;
  SELECT id, account_id, phone, wa_user_id INTO v_row FROM new_rows;
  IF COALESCE(v_row.phone, '') <> '' OR v_row.wa_user_id IS NOT NULL THEN
    PERFORM queue_flow_event(v_row.account_id, v_row.id, NULL, 'new_contact', '{}'::jsonb);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS flow_events_contact_insert ON contacts;
CREATE TRIGGER flow_events_contact_insert
  AFTER INSERT ON contacts
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION flow_events_from_new_contact();

CREATE OR REPLACE FUNCTION flow_events_from_contact_update() RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(NEW.name, '') <> COALESCE(OLD.name, '') THEN
    PERFORM queue_flow_event(NEW.account_id, NEW.id, NULL, 'contact_field_changed',
      jsonb_build_object('field', 'name', 'value', COALESCE(NEW.name, '')));
  END IF;
  IF COALESCE(NEW.email, '') <> COALESCE(OLD.email, '') THEN
    PERFORM queue_flow_event(NEW.account_id, NEW.id, NULL, 'contact_field_changed',
      jsonb_build_object('field', 'email', 'value', COALESCE(NEW.email, '')));
  END IF;
  IF COALESCE(NEW.company, '') <> COALESCE(OLD.company, '') THEN
    PERFORM queue_flow_event(NEW.account_id, NEW.id, NULL, 'contact_field_changed',
      jsonb_build_object('field', 'company', 'value', COALESCE(NEW.company, '')));
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS flow_events_contact_update ON contacts;
CREATE TRIGGER flow_events_contact_update
  AFTER UPDATE OF name, email, company ON contacts
  FOR EACH ROW EXECUTE FUNCTION flow_events_from_contact_update();

CREATE OR REPLACE FUNCTION flow_events_from_custom_value() RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF COALESCE(NEW.value, '') = COALESCE(OLD.value, '') THEN
      RETURN NULL;
    END IF;
  ELSIF COALESCE(NEW.value, '') = '' THEN
    RETURN NULL;
  END IF;
  SELECT account_id INTO v_account FROM contacts WHERE id = NEW.contact_id;
  PERFORM queue_flow_event(v_account, NEW.contact_id, NULL, 'contact_field_changed',
    jsonb_build_object('field', 'custom:' || NEW.custom_field_id, 'value', COALESCE(NEW.value, '')));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS flow_events_custom_value ON contact_custom_values;
CREATE TRIGGER flow_events_custom_value
  AFTER INSERT OR UPDATE OF value ON contact_custom_values
  FOR EACH ROW EXECUTE FUNCTION flow_events_from_custom_value();

-- Templates sent from a chat, a bot or the API live in messages.
CREATE OR REPLACE FUNCTION flow_events_from_message_status() RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv RECORD;
BEGIN
  SELECT account_id, contact_id INTO v_conv FROM conversations WHERE id = NEW.conversation_id;
  IF FOUND THEN
    PERFORM queue_flow_event(v_conv.account_id, v_conv.contact_id, NEW.conversation_id,
      'template_delivered', jsonb_build_object('template_name', COALESCE(NEW.template_name, '')));
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS flow_events_message_delivered ON messages;
CREATE TRIGGER flow_events_message_delivered
  AFTER UPDATE OF status ON messages
  FOR EACH ROW
  WHEN (NEW.content_type = 'template'
        AND NEW.sender_type <> 'customer'
        AND NEW.status IN ('delivered', 'read')
        AND OLD.status NOT IN ('delivered', 'read'))
  EXECUTE FUNCTION flow_events_from_message_status();

-- Templates sent by a broadcast live in broadcast_recipients.
CREATE OR REPLACE FUNCTION flow_events_from_broadcast_status() RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_broadcast RECORD;
BEGIN
  SELECT account_id, template_name INTO v_broadcast FROM broadcasts WHERE id = NEW.broadcast_id;
  IF FOUND THEN
    PERFORM queue_flow_event(v_broadcast.account_id, NEW.contact_id, NULL,
      'template_delivered', jsonb_build_object('template_name', COALESCE(v_broadcast.template_name, '')));
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS flow_events_broadcast_delivered ON broadcast_recipients;
CREATE TRIGGER flow_events_broadcast_delivered
  AFTER UPDATE OF status ON broadcast_recipients
  FOR EACH ROW
  WHEN (NEW.status IN ('delivered', 'read') AND OLD.status IN ('pending', 'sent'))
  EXECUTE FUNCTION flow_events_from_broadcast_status();

-- ------------------------------------------------------------
-- Timer token (see supabase/bot-timer.sql)
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS bot_timer_token (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  token TEXT NOT NULL
    DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
-- Service role only: no policies on purpose.
ALTER TABLE bot_timer_token ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bot_timer_token FROM anon, authenticated;
REVOKE ALL ON flow_events FROM anon, authenticated;
INSERT INTO bot_timer_token (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;
