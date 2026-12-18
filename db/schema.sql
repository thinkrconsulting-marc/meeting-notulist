-- Schema "meeting" is NOT exposed through the Supabase Data API; only the
-- backend reaches it with its own database connection string.
CREATE SCHEMA IF NOT EXISTS meeting;

CREATE TABLE IF NOT EXISTS meeting.meetings (
  id uuid PRIMARY KEY,
  source text NOT NULL,                 -- 'url' | 'calendar' | 'unknown'
  title text,
  meeting_url text,
  join_at timestamptz,
  dedup_key text UNIQUE,
  calendar_event_id text,
  bot_id text UNIQUE,
  status text NOT NULL,
  status_sub_code text,
  error text,
  recording_id text,
  transcript_requested_at timestamptz,
  transcript_id text,
  transcript_status text,
  transcript_json jsonb,
  summary text,
  summary_status text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meeting.webhook_events (
  msg_id text PRIMARY KEY,
  event text NOT NULL,
  payload text NOT NULL,
  status text NOT NULL,                 -- pending | processing | done | failed
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  last_error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX IF NOT EXISTS webhook_events_due ON meeting.webhook_events (status, next_attempt_at);

CREATE TABLE IF NOT EXISTS meeting.calendars (
  id text PRIMARY KEY,
  platform text,
  platform_email text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meeting.calendar_events (
  id text PRIMARY KEY,
  calendar_id text NOT NULL,
  ical_uid text,
  title text,
  start_time timestamptz,
  end_time timestamptz,
  meeting_url text,
  is_deleted boolean NOT NULL DEFAULT false,
  opted_in boolean NOT NULL DEFAULT false,  -- opt-in rule: only events the user switched on
  bot_id text,
  schedule_state text,
  schedule_note text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE meeting.meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting.calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting.calendar_events ENABLE ROW LEVEL SECURITY;

-- Live meeting assistant: finalized utterances arriving during the meeting.
CREATE TABLE IF NOT EXISTS meeting.live_utterances (
  id bigserial PRIMARY KEY,
  msg_id text UNIQUE NOT NULL,
  meeting_id uuid,
  bot_id text NOT NULL,
  speaker text,
  text text NOT NULL,
  rel_start double precision,
  is_question boolean NOT NULL DEFAULT false,
  answer text,
  answer_status text,                   -- null | pending | done | failed
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_utterances_meeting ON meeting.live_utterances (meeting_id, id);
ALTER TABLE meeting.live_utterances ENABLE ROW LEVEL SECURITY;
