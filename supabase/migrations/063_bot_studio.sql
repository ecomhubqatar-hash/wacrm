-- 063: Bot studio
--
-- Widens the Flows builder into a fuller bot studio:
--   * new start triggers: no keyword matched, first message of the day,
--     chat reopened by the customer
--   * new blocks: send template, wait, business hours check, switch,
--     assign agent, close chat, save a customer field, call a URL,
--     AI reply
--   * flow_runs.resume_at so a "wait" block can pause a run and the
--     cron can pick it back up
--
-- Safe to run more than once.

ALTER TABLE flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
ALTER TABLE flows
  ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword',
    'first_inbound_message',
    'manual',
    'no_keyword_match',
    'first_daily_message',
    'conversation_reopened'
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
    'collect_input',
    'condition',
    'switch',
    'business_hours',
    'delay',
    'set_tag',
    'set_field',
    'assign_agent',
    'close_conversation',
    'http_fetch',
    'http_request',
    'ai_reply',
    'handoff',
    'end'
  ));

ALTER TABLE flow_runs
  ADD COLUMN IF NOT EXISTS resume_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_flow_runs_resume_due
  ON flow_runs(resume_at)
  WHERE status = 'active' AND resume_at IS NOT NULL;
