import crypto from "node:crypto";

// Postgres store (Supabase in production). `query(text, params) => rows` is
// injected, so production (postgres.js) and tests (PGlite) run the same SQL.

export function createPostgresQuery(databaseUrl, postgres) {
  // Supabase transaction pooler: no prepared statements.
  const sql = postgres(databaseUrl, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 10 });
  return {
    query: (text, params = []) => sql.unsafe(text, params),
    end: () => sql.end({ timeout: 5 }),
  };
}

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

function rowOut(r) {
  if (!r) return null;
  const o = {};
  for (const [k, v] of Object.entries(r)) o[k] = v instanceof Date ? v.toISOString() : v;
  return o;
}

export function createStore(query) {
  const one = async (t, p) => rowOut((await query(t, p))[0]);
  const all = async (t, p) => (await query(t, p)).map(rowOut);

  return {
    // ---- meetings ----
    findMeetingByDedupKey: (key) => one("SELECT * FROM meeting.meetings WHERE dedup_key = $1", [key]),
    getMeeting: (id) => one("SELECT * FROM meeting.meetings WHERE id = $1", [id]),
    getMeetingByBotId: (botId) => one("SELECT * FROM meeting.meetings WHERE bot_id = $1", [botId]),
    listMeetings: (limit = 100) =>
      all(
        `SELECT id, source, title, meeting_url, join_at, bot_id, status, status_sub_code, error,
                transcript_status, summary_status, created_at, updated_at
         FROM meeting.meetings ORDER BY COALESCE(join_at, created_at) DESC LIMIT $1`,
        [limit]
      ),
    async createMeetingIntent({ source, title, meetingUrl, joinAt, dedupKey, calendarEventId = null, botId = null, status = "scheduling" }) {
      return one(
        `INSERT INTO meeting.meetings (id, source, title, meeting_url, join_at, dedup_key, calendar_event_id, bot_id, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [crypto.randomUUID(), source, title ?? null, meetingUrl ?? null, iso(joinAt), dedupKey ?? null, calendarEventId, botId, status]
      );
    },
    async updateMeeting(id, fields) {
      const keys = Object.keys(fields);
      if (!keys.length) return;
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
      await query(`UPDATE meeting.meetings SET ${sets}, updated_at = now() WHERE id = $1`, [
        id,
        ...keys.map((k) => (k === "transcript_json" && fields[k] != null ? JSON.stringify(fields[k]) : fields[k] ?? null)),
      ]);
    },
    // Atomically claim the right to create a transcript (idempotent side effect).
    async claimTranscriptRequest(id) {
      const rows = await query(
        `UPDATE meeting.meetings SET transcript_requested_at = now(), transcript_status = 'pending', updated_at = now()
         WHERE id = $1 AND (transcript_requested_at IS NULL
           OR (transcript_id IS NULL AND transcript_requested_at < now() - interval '3 minutes')) RETURNING id`,
        [id]
      );
      return rows.length === 1;
    },
    releaseTranscriptRequest: (id) => query("UPDATE meeting.meetings SET transcript_requested_at = NULL WHERE id = $1", [id]),

    // ---- durable webhook queue ----
    async enqueueWebhook({ msgId, event, payload }) {
      const rows = await query(
        `INSERT INTO meeting.webhook_events (msg_id, event, payload, status) VALUES ($1, $2, $3, 'pending')
         ON CONFLICT (msg_id) DO NOTHING RETURNING msg_id`,
        [msgId, event, payload]
      );
      return rows.length === 1; // false => duplicate delivery
    },
    // Claims due jobs so concurrent function instances never process the same job.
    claimDueWebhooks: (limit = 10) =>
      all(
        `UPDATE meeting.webhook_events SET status = 'processing', locked_until = now() + interval '2 minutes'
         WHERE msg_id IN (
           SELECT msg_id FROM meeting.webhook_events
           WHERE (status = 'pending' AND next_attempt_at <= now())
              OR (status = 'processing' AND locked_until < now())
           ORDER BY received_at LIMIT $1 FOR UPDATE SKIP LOCKED)
         RETURNING *`,
        [limit]
      ),
    markWebhookDone: (msgId) =>
      query(
        "UPDATE meeting.webhook_events SET status = 'done', processed_at = now(), last_error = NULL, locked_until = NULL WHERE msg_id = $1",
        [msgId]
      ),
    markWebhookRetry: (msgId, attempts, error, maxAttempts = 6) =>
      query(
        `UPDATE meeting.webhook_events SET status = $2, attempts = $3, last_error = $4, locked_until = NULL,
           next_attempt_at = now() + make_interval(secs => $5) WHERE msg_id = $1`,
        [msgId, attempts >= maxAttempts ? "failed" : "pending", attempts, String(error).slice(0, 500), Math.min(300, 5 * 2 ** attempts)]
      ),
    async countWebhooks(status) {
      return Number((await query("SELECT COUNT(*)::int AS n FROM meeting.webhook_events WHERE status = $1", [status]))[0].n);
    },

    // ---- calendars ----
    upsertCalendar: ({ id, platform, platformEmail, status }) =>
      query(
        `INSERT INTO meeting.calendars (id, platform, platform_email, status) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET platform = EXCLUDED.platform, platform_email = EXCLUDED.platform_email,
           status = EXCLUDED.status, updated_at = now()`,
        [id, platform ?? null, platformEmail ?? null, status ?? null]
      ),
    listCalendars: () => all("SELECT * FROM meeting.calendars ORDER BY platform_email"),
    upsertCalendarEvent: (ev) =>
      one(
        `INSERT INTO meeting.calendar_events (id, calendar_id, ical_uid, title, start_time, end_time, meeting_url, is_deleted)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET calendar_id = EXCLUDED.calendar_id, ical_uid = EXCLUDED.ical_uid,
           title = EXCLUDED.title, start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time,
           meeting_url = EXCLUDED.meeting_url, is_deleted = EXCLUDED.is_deleted, updated_at = now()
         RETURNING *`,
        [ev.id, ev.calendarId, ev.icalUid ?? null, ev.title ?? null, iso(ev.startTime), iso(ev.endTime), ev.meetingUrl ?? null, Boolean(ev.isDeleted)]
      ),
    getCalendarEvent: (id) => one("SELECT * FROM meeting.calendar_events WHERE id = $1", [id]),
    setCalendarEventOptIn: (id, optedIn) =>
      query("UPDATE meeting.calendar_events SET opted_in = $2, updated_at = now() WHERE id = $1", [id, Boolean(optedIn)]),
    setCalendarEventSchedule: (id, { botId, state, note }) =>
      query(
        "UPDATE meeting.calendar_events SET bot_id = $2, schedule_state = $3, schedule_note = $4, updated_at = now() WHERE id = $1",
        [id, botId ?? null, state, note ?? null]
      ),
    endOpenTestMeetings: () =>
      query("UPDATE meeting.meetings SET status = 'call_ended', updated_at = now() WHERE source = 'test' AND status = 'in_call_recording'"),
    // ---- live assistant ----
    async insertLiveUtterance({ msgId, meetingId, botId, speaker, text, relStart, isQuestion }) {
      const rows = await query(
        `INSERT INTO meeting.live_utterances (msg_id, meeting_id, bot_id, speaker, text, rel_start, is_question)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (msg_id) DO NOTHING RETURNING id`,
        [msgId, meetingId ?? null, botId, speaker ?? null, text, relStart ?? null, Boolean(isQuestion)]
      );
      return rows.length === 1;
    },
    listLiveUtterances: (meetingId, afterId = 0) =>
      all(
        `SELECT id, speaker, text, rel_start, is_question, answer, answer_status, created_at
         FROM meeting.live_utterances WHERE meeting_id = $1 AND id > $2 ORDER BY id LIMIT 500`,
        [meetingId, afterId]
      ),
    getLiveUtterance: (id) => one("SELECT * FROM meeting.live_utterances WHERE id = $1", [id]),
    async claimLiveAnswer(id, force = false) {
      const rows = await query(
        `UPDATE meeting.live_utterances SET answer_status = 'pending', is_question = true
         WHERE id = $1 AND (is_question OR $2) AND (answer_status IS NULL OR answer_status = 'failed'
           OR ($2 AND answer_status = 'skipped')) RETURNING id`,
        [id, force]
      );
      return rows.length === 1;
    },
    setLiveAnswer: (id, answer, status) =>
      query("UPDATE meeting.live_utterances SET answer = $2, answer_status = $3 WHERE id = $1", [id, answer, status]),
    recentLiveContext: (meetingId, uptoId, limit = 60) =>
      all(
        `SELECT speaker, text FROM (SELECT id, speaker, text FROM meeting.live_utterances
           WHERE meeting_id = $1 AND id <= $2 ORDER BY id DESC LIMIT $3) t ORDER BY id`,
        [meetingId, uptoId, limit]
      ),

    listUpcomingCalendarEvents: (fromIso) =>
      all(
        "SELECT * FROM meeting.calendar_events WHERE is_deleted = false AND end_time >= $1 ORDER BY start_time LIMIT 200",
        [fromIso]
      ),
  };
}
