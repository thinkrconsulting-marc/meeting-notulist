import crypto from "node:crypto";
import { RecallApiError, downloadPresignedJson } from "./recallClient.js";
import { decideCalendarAction, calendarDedupKey, urlDedupKey, validateMeetingUrl } from "./scheduling.js";
import { toUtterances } from "./transcript.js";
import { liveRecordingConfig, isQuestion } from "./live.js";
import { automaticVideoOutput } from "./botImage.js";
import { botCameraOutputMedia } from "./botPage.js";

const log = (msg, fields = {}) => console.log(JSON.stringify({ msg, ...fields }));

// Bot status codes we show the user. Everything else is shown as-is.
const EARLY_JOIN_MS = 30 * 60_000; // ready 30 min before start (user's wish)
// Waiting that long needs longer timeouts than Recall's 20-minute defaults.
const EARLY_JOIN_LEAVE = { waiting_room_timeout: 3600, noone_joined_timeout: 3600 };
const TERMINAL_FAILURE = new Set(["fatal", "recording_permission_denied"]);

export function createService({ config, store, recall, summarizer, liveAnswerer = { configured: false }, fetchImpl = globalThis.fetch, now = () => new Date() }) {
  function botConfig(metadata) {
    return {
      bot_name: config.botName,
      chat: { on_bot_join: { send_to: "everyone", message: config.botJoinMessage, pin: true } },
      metadata,
    };
  }

  // ---------- Meeting URL flow ----------
  async function scheduleUrlMeeting({ meetingUrl, joinAt, title }) {
    const check = validateMeetingUrl(meetingUrl);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    const join = joinAt ? new Date(joinAt) : now();
    if (Number.isNaN(join.getTime())) return { ok: false, status: 400, error: "Ongeldig tijdstip." };
    if (join.getTime() < now().getTime() - 5 * 60_000) {
      return { ok: false, status: 400, error: "Dat tijdstip ligt in het verleden." };
    }

    const dedupKey = urlDedupKey(check.url, join.toISOString());
    const existing = await store.findMeetingByDedupKey(dedupKey);
    if (existing) return { ok: true, status: 200, meeting: existing, duplicate: true };

    // Persist the scheduling intent before calling Recall.
    const meeting = await store.createMeetingIntent({
      source: "url",
      title: title?.trim() || null,
      meetingUrl: check.url,
      joinAt: join.toISOString(),
      dedupKey,
    });

    try {
      const bot = await recall.createBot({
        meetingUrl: check.url,
        joinAt: join.toISOString(),
        botName: config.botName,
        joinMessage: config.botJoinMessage,
        metadata: { app_meeting_id: meeting.id, source: "url" },
        recordingConfig: liveRecordingConfig({ meetingUrl: check.url, publicBaseUrl: config.publicBaseUrl }),
        outputMedia: botCameraOutputMedia(config.publicBaseUrl),
      });
      await store.updateMeeting(meeting.id, { bot_id: bot.id, status: "scheduled" });
      log("bot_created", { meeting_id: meeting.id, bot_id: bot.id });
    } catch (err) {
      if (err instanceof RecallApiError && err.ambiguous) {
        // Recall may or may not have created the bot: do not retry blindly.
        await store.updateMeeting(meeting.id, {
          status: "needs_reconcile",
          error: "Verbinding met Recall viel weg; controleer in Recall of de bot bestaat voor je opnieuw probeert.",
        });
      } else {
        const detail = err.body ? JSON.stringify(err.body).slice(0, 300) : err.message;
        await store.updateMeeting(meeting.id, { status: "failed", error: `Recall weigerde de bot: ${detail}` });
      }
      log("bot_create_failed", { meeting_id: meeting.id, status: err.status ?? null });
    }
    return { ok: true, status: 201, meeting: await store.getMeeting(meeting.id) };
  }

  // ---------- Calendar flow ----------
  function normalizeEvent(raw) {
    const subject = raw.raw?.subject ?? raw.raw?.summary ?? null; // Outlook: subject, Google: summary
    return {
      id: raw.id,
      calendarId: raw.calendar_id,
      icalUid: raw.ical_uid,
      title: subject,
      startTime: raw.start_time,
      endTime: raw.end_time,
      meetingUrl: raw.meeting_url,
      isDeleted: Boolean(raw.is_deleted),
    };
  }

  async function applyCalendarDecision(eventId) {
    const ev = await store.getCalendarEvent(eventId);
    if (!ev) return { action: "skip", reason: "unknown" };
    const decision = decideCalendarAction(ev, now());

    if (decision.action === "schedule") {
      const updated = await recall.scheduleCalendarEventBot(ev.id, {
        deduplicationKey: calendarDedupKey(ev),
        // Join 30 minutes early so the notetaker is already waiting when the meeting opens.
        botConfig: {
          ...botConfig({ source: "calendar", calendar_event_id: ev.id }),
          join_at: new Date(new Date(ev.start_time).getTime() - EARLY_JOIN_MS).toISOString(),
          automatic_leave: EARLY_JOIN_LEAVE,
          recording_config: liveRecordingConfig({ meetingUrl: ev.meeting_url, publicBaseUrl: config.publicBaseUrl }),
          output_media: botCameraOutputMedia(config.publicBaseUrl),
        },
      });
      const bot = (updated?.bots || []).find((b) => b.bot_id) || null;
      const botId = bot?.bot_id ?? null;
      await store.setCalendarEventSchedule(ev.id, { botId, state: "scheduled", note: null });
      if (botId) {
        const existing = await store.getMeetingByBotId(botId);
        if (existing) {
          await store.updateMeeting(existing.id, { join_at: ev.start_time, meeting_url: ev.meeting_url, title: ev.title });
        } else {
          await store.createMeetingIntent({
            source: "calendar",
            title: ev.title,
            meetingUrl: ev.meeting_url,
            joinAt: ev.start_time,
            calendarEventId: ev.id,
            botId,
            status: "scheduled",
          });
        }
      }
    } else if (decision.action === "unschedule") {
      await recall.removeCalendarEventBot(ev.id);
      const m = ev.bot_id ? await store.getMeetingByBotId(ev.bot_id) : null;
      if (m && m.status === "scheduled") await store.updateMeeting(m.id, { status: "cancelled" });
      await store.setCalendarEventSchedule(ev.id, { botId: null, state: "none", note: decision.reason });
    } else {
      await store.setCalendarEventSchedule(ev.id, {
        botId: ev.bot_id,
        state: ev.bot_id ? "scheduled" : "skipped",
        note: decision.reason,
      });
    }
    return decision;
  }

  async function syncCalendarEvents(calendarId, { updatedAtGte, startTimeGte } = {}) {
    const events = await recall.listCalendarEvents({ calendarId, updatedAtGte, startTimeGte });
    const decisions = [];
    // Chronological order, as the scheduling guide recommends for rate limits.
    events.sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
    for (const raw of events) {
      await store.upsertCalendarEvent(normalizeEvent(raw));
      try {
        decisions.push({ id: raw.id, ...(await applyCalendarDecision(raw.id)) });
      } catch (err) {
        await store.setCalendarEventSchedule(raw.id, { botId: null, state: "error", note: err.message.slice(0, 200) });
        decisions.push({ id: raw.id, action: "error" });
      }
    }
    return decisions;
  }

  async function refreshCalendars() {
    const res = await recall.listCalendars();
    const list = res?.results || [];
    for (const c of list) {
      await store.upsertCalendar({ id: c.id, platform: c.platform, platformEmail: c.platform_email, status: c.status });
    }
    return list;
  }

  async function fullCalendarSync() {
    const calendars = await refreshCalendars();
    let count = 0;
    for (const c of calendars.filter((c) => c.status === "connected")) {
      count += (await syncCalendarEvents(c.id, { startTimeGte: now().toISOString() })).length;
    }
    return { calendars: calendars.length, events: count };
  }

  async function setOptIn(eventId, optedIn) {
    const ev = await store.getCalendarEvent(eventId);
    if (!ev) return { ok: false, status: 404, error: "Afspraak niet gevonden." };
    await store.setCalendarEventOptIn(eventId, optedIn);
    const decision = await applyCalendarDecision(eventId);
    return { ok: true, status: 200, decision, event: await store.getCalendarEvent(eventId) };
  }

  // ---------- Webhook processing (runs in the background worker) ----------
  async function meetingFor(data) {
    const botId = data?.bot?.id;
    if (!botId) return null;
    let m = await store.getMeetingByBotId(botId);
    if (!m) {
      const appId = data?.bot?.metadata?.app_meeting_id;
      if (appId && await store.getMeeting(appId)) {
        await store.updateMeeting(appId, { bot_id: botId });
        m = await store.getMeeting(appId);
      }
    }
    if (!m) {
      // Bot we did not create from the URL form (e.g. calendar bot seen first via webhook).
      m = await store.createMeetingIntent({
        source: data?.bot?.metadata?.source || "unknown",
        botId,
        status: "scheduled",
        calendarEventId: data?.bot?.metadata?.calendar_event_id ?? null,
      });
    }
    return m;
  }

  async function handleWebhookEvent(event, data) {
    if (event.startsWith("bot.")) {
      const m = await meetingFor(data);
      if (!m) return;
      const code = event.slice(4);
      const subCode = data?.data?.sub_code ?? null;
      const fields = { status: code, status_sub_code: subCode };
      if (TERMINAL_FAILURE.has(code)) {
        fields.error = subCode ? `Bot kon niet (verder) opnemen: ${subCode}` : "Bot kon niet opnemen.";
      }
      // A late bot.done must not erase an earlier fatal error message.
      if (code === "done" && m.status === "fatal") fields.status = "fatal";
      await store.updateMeeting(m.id, fields);
      return;
    }

    if (event === "recording.done") {
      const m = await meetingFor(data);
      if (!m) return;
      const recordingId = data?.recording?.id;
      await store.updateMeeting(m.id, { recording_id: recordingId });
      if (!await store.claimTranscriptRequest(m.id)) return; // already requested (idempotent)
      try {
        const t = await recall.createAsyncTranscript(recordingId);
        await store.updateMeeting(m.id, { transcript_id: t?.id ?? null, transcript_status: "processing" });
      } catch (err) {
        if (!(err instanceof RecallApiError && err.ambiguous)) await store.releaseTranscriptRequest(m.id);
        throw err;
      }
      return;
    }

    if (event === "recording.failed") {
      const m = await meetingFor(data);
      if (m) await store.updateMeeting(m.id, { error: `Opname mislukt: ${data?.data?.sub_code || "onbekend"}` });
      return;
    }

    if (event === "transcript.done") {
      const m = await meetingFor(data);
      if (!m) return;
      const transcriptId = data?.transcript?.id;
      // Prefer the post-meeting transcript we requested over the live one.
      if (m.transcript_id && m.transcript_id !== transcriptId) return;
      const artifact = await recall.getTranscript(transcriptId);
      const url = artifact?.data?.download_url;
      if (!url) throw new Error("transcript has no download_url yet");
      const json = await downloadPresignedJson(url, fetchImpl);
      const utterances = toUtterances(json);
      await store.updateMeeting(m.id, {
        transcript_id: transcriptId,
        transcript_status: "done",
        transcript_json: utterances,
        summary_status: summarizer.configured ? "pending" : "not_configured",
      });
      // The summary is made in its own request (summarizeMeeting), so a slow LLM
      // call never delays Recall's webhook acknowledgement.
      return;
    }

    if (event === "transcript.failed") {
      const m = await meetingFor(data);
      if (m) {
        await store.updateMeeting(m.id, {
          transcript_status: "failed",
          error: `Transcriptie mislukt: ${data?.data?.sub_code || "onbekend"}`,
        });
      }
      return;
    }

    if (event === "calendar.sync_events") {
      await syncCalendarEvents(data.calendar_id, { updatedAtGte: data.last_updated_ts });
      return;
    }

    if (event === "calendar.update") {
      const c = await recall.getCalendar(data.calendar_id);
      await store.upsertCalendar({ id: c.id, platform: c.platform, platformEmail: c.platform_email, status: c.status });
      return;
    }
    // Other events are acknowledged and ignored.
  }

  // ---- live assistant ----
  async function handleRealtime(msgId, body) {
    if (body?.event !== "transcript.data") return { stored: false };
    const data = body.data || {};
    const words = data?.data?.words || [];
    const text = words.map((w) => w.text).join(" ").replace(/\s+([.,!?;:])/g, "$1").trim();
    if (!text) return { stored: false };
    const m = await meetingFor(data);
    const participant = data?.data?.participant || {};
    const stored = await store.insertLiveUtterance({
      msgId,
      meetingId: m?.id ?? null,
      botId: data?.bot?.id,
      speaker: participant.name || `Deelnemer ${participant.id ?? "?"}`,
      text,
      relStart: words[0]?.start_timestamp?.relative ?? null,
      isQuestion: isQuestion(text),
    });
    return { stored };
  }

  async function liveFor(meetingId, afterId) {
    return { utterances: await store.listLiveUtterances(meetingId, afterId), answersEnabled: liveAnswerer.configured };
  }

  // Test mode: speak into the browser microphone, no meeting or bot needed.
  async function startLiveTest() {
    await store.endOpenTestMeetings(); // only one test conversation at a time
    return store.createMeetingIntent({ source: "test", title: "Testgesprek (microfoon)", meetingUrl: null, joinAt: now(), status: "in_call_recording" });
  }
  async function addTestUtterance(meetingId, text) {
    const m = await store.getMeeting(meetingId);
    if (!m || m.source !== "test") return { ok: false, status: 404, error: "Geen testgesprek." };
    const clean = String(text || "").trim().slice(0, 2000);
    if (!clean) return { ok: false, status: 400, error: "Lege tekst." };
    await store.insertLiveUtterance({ msgId: `test-${crypto.randomUUID()}`, meetingId, botId: "test", speaker: `${config.ownerName || "Ik"} (test)`, text: clean, isQuestion: isQuestion(clean) });
    return { ok: true, status: 200 };
  }
  async function stopLiveTest(meetingId) {
    const m = await store.getMeeting(meetingId);
    if (!m || m.source !== "test") return { ok: false, status: 404, error: "Geen testgesprek." };
    await store.updateMeeting(meetingId, { status: "call_ended" });
    return { ok: true, status: 200 };
  }

  async function answerLive(meetingId, utteranceId, force = false) {
    const u = await store.getLiveUtterance(utteranceId);
    if (!u || u.meeting_id !== meetingId) return { ok: false, status: 404, error: "Niet gevonden." };
    if (!liveAnswerer.configured) return { ok: false, status: 409, error: "Geen Anthropic-sleutel." };
    if (!(await store.claimLiveAnswer(u.id, force))) return { ok: true, status: 200, utterance: await store.getLiveUtterance(u.id) };
    try {
      const m = await store.getMeeting(meetingId);
      const context = await store.recentLiveContext(meetingId, u.id);
      const r = await liveAnswerer.answer({ question: u.text, speaker: u.speaker, context, title: m?.title, force });
      await store.setLiveAnswer(u.id, r.text, r.status);
    } catch (err) {
      await store.setLiveAnswer(u.id, null, "failed");
      log("live_answer_failed", { meeting_id: meetingId });
    }
    return { ok: true, status: 200, utterance: await store.getLiveUtterance(u.id) };
  }

  async function summarizeMeeting(meetingId) {
    const m = await store.getMeeting(meetingId);
    if (!m) return { ok: false, status: 404, error: "Niet gevonden." };
    if (!summarizer.configured) return { ok: true, status: 200, summary_status: "not_configured" };
    if (m.summary_status === "done") return { ok: true, status: 200, summary_status: "done" };
    const utterances = typeof m.transcript_json === "string" ? JSON.parse(m.transcript_json) : m.transcript_json;
    if (!utterances?.length) return { ok: false, status: 409, error: "Nog geen transcriptie." };
    try {
      const s = await summarizer.summarize(utterances, { title: m.title });
      await store.updateMeeting(m.id, { summary: s.text, summary_status: s.status });
      return { ok: true, status: 200, summary_status: s.status };
    } catch (err) {
      await store.updateMeeting(m.id, { summary_status: "failed" });
      log("summary_failed", { meeting_id: m.id });
      return { ok: false, status: 502, error: "Samenvatting maken mislukte." };
    }
  }

  async function videoUrlFor(meetingId) {
    const m = await store.getMeeting(meetingId);
    if (!m?.recording_id) return null;
    const rec = await recall.getRecording(m.recording_id);
    return rec?.media_shortcuts?.video_mixed?.data?.download_url ?? null;
  }

  return {
    scheduleUrlMeeting,
    applyCalendarDecision,
    syncCalendarEvents,
    fullCalendarSync,
    refreshCalendars,
    setOptIn,
    handleWebhookEvent,
    videoUrlFor,
    summarizeMeeting,
    handleRealtime,
    liveFor,
    answerLive,
    startLiveTest,
    addTestUtterance,
    stopLiveTest,
  };
}
