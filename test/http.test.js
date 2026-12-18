import { test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./helpers.js";

const TEAMS = "https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc";

test("UI and API require the app password; webhook route does not", async () => {
  const t = await startApp();
  try {
    assert.equal((await fetch(t.base + "/")).status, 401);
    assert.equal((await fetch(t.base + "/api/meetings")).status, 401);
    const page = await t.call("/");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Notulist sturen/);
    assert.equal((await fetch(t.base + "/healthz")).status, 200);
  } finally {
    await t.close();
  }
});

test("meeting URL flow: backend creates bot, persists intent + bot id, shows lifecycle, transcript and summary", async () => {
  const t = await startApp({ config: (await import("./helpers.js")).testConfig({ ANTHROPIC_API_KEY: "fake-anthropic" }) });
  try {
    const res = await t.call("/api/meetings", { method: "POST", body: JSON.stringify({ meeting_url: TEAMS, title: "Overleg" }) });
    assert.equal(res.status, 201);
    const { meeting } = await res.json();
    assert.equal(meeting.status, "scheduled");
    assert.ok(meeting.bot_id);

    const createCall = t.fake.calls.find((c) => c.method === "POST" && c.path === "/api/v1/bot/");
    assert.equal(createCall.body.meeting_url, TEAMS);
    assert.ok(createCall.body.join_at, "join_at always passed");
    assert.equal(createCall.body.metadata.app_meeting_id, meeting.id);
    assert.equal(createCall.auth, "Token fake-test-key");

    // Same meeting submitted again → no second bot.
    const again = await t.call("/api/meetings", { method: "POST", body: JSON.stringify({ meeting_url: TEAMS, join_at: meeting.join_at }) });
    assert.equal((await again.json()).duplicate, true);
    assert.equal(t.fake.calls.filter((c) => c.path === "/api/v1/bot/").length, 1);

    const bot = { id: meeting.bot_id, metadata: { app_meeting_id: meeting.id } };
    assert.equal((await t.webhook("m1", { event: "bot.in_call_recording", data: { data: { code: "in_call_recording" }, bot } })).status, 200);
    await t.app.worker.drainOnce();
    let d = await (await t.call(`/api/meetings/${meeting.id}`)).json();
    assert.equal(d.meeting.status, "in_call_recording");

    await t.webhook("m2", { event: "bot.done", data: { data: { code: "done" }, bot } });
    await t.webhook("m3", { event: "recording.done", data: { recording: { id: "rec_1" }, bot } });
    // Replay of recording.done (different delivery) must not create a second transcript.
    await t.webhook("m3b", { event: "recording.done", data: { recording: { id: "rec_1" }, bot } });
    await t.app.worker.drainOnce();
    await t.app.worker.drainOnce();
    const transcriptCreates = t.fake.calls.filter((c) => c.path === "/api/v1/recording/rec_1/create_transcript/");
    assert.equal(transcriptCreates.length, 1);
    assert.deepEqual(transcriptCreates[0].body.provider, { recallai_async: { language_code: "auto" } });

    await t.webhook("m4", { event: "transcript.done", data: { transcript: { id: "tr_rec_1" }, recording: { id: "rec_1" }, bot } });
    await t.app.worker.drainOnce();
    d = await (await t.call(`/api/meetings/${meeting.id}`)).json();
    assert.equal(d.meeting.transcript_status, "done");
    assert.deepEqual(d.meeting.transcript.map((u) => u.speaker), ["Marc", "Sofie"]);
    assert.equal(d.meeting.summary_status, "pending"); // made in its own request, not in the webhook
    const sum = await t.call(`/api/meetings/${meeting.id}/summarize`, { method: "POST" });
    assert.equal(sum.status, 200);
    d = await (await t.call(`/api/meetings/${meeting.id}`)).json();
    assert.equal(d.meeting.summary_status, "done");
    assert.match(d.meeting.summary, /Marc en Sofie/);

    // Presigned download fetched without the Recall key.
    const dl = t.fake.calls.find((c) => c.url.includes("downloads.fixture.test"));
    assert.equal(dl.auth, null);

    // Video link resolves through Recall to a presigned URL.
    const v = await t.call(`/api/meetings/${meeting.id}/video`);
    assert.equal(v.status, 302);
    assert.match(v.headers.get("location"), /rec_1\.mp4/);
  } finally {
    await t.close();
  }
});

test("lifecycle failure is visible to the user", async () => {
  const t = await startApp();
  try {
    const { meeting } = await (await t.call("/api/meetings", { method: "POST", body: JSON.stringify({ meeting_url: TEAMS }) })).json();
    const bot = { id: meeting.bot_id, metadata: { app_meeting_id: meeting.id } };
    await t.webhook("f1", { event: "bot.fatal", data: { data: { code: "fatal", sub_code: "meeting_not_found" }, bot } });
    await t.webhook("f2", { event: "bot.done", data: { data: { code: "done" }, bot } });
    await t.app.worker.drainOnce();
    const d = await (await t.call(`/api/meetings/${meeting.id}`)).json();
    assert.equal(d.meeting.status, "fatal");
    assert.match(d.meeting.error, /meeting_not_found/);
  } finally {
    await t.close();
  }
});

test("Recall rejecting the bot is shown, ambiguous network loss is not retried", async () => {
  const t = await startApp();
  try {
    t.fake.state.failCreateBot = { status: 400, body: { meeting_url: ["Invalid"] } };
    const r1 = await (await t.call("/api/meetings", { method: "POST", body: JSON.stringify({ meeting_url: TEAMS }) })).json();
    assert.equal(r1.meeting.status, "failed");
    assert.match(r1.meeting.error, /Invalid/);

    t.fake.state.failCreateBot = "network";
    const before = t.fake.calls.length;
    const r2 = await (await t.call("/api/meetings", { method: "POST", body: JSON.stringify({ meeting_url: TEAMS + "2" }) })).json();
    assert.equal(r2.meeting.status, "needs_reconcile");
    assert.equal(t.fake.calls.length - before, 1);
  } finally {
    await t.close();
  }
});

test("invalid meeting links are rejected before Recall is called", async () => {
  const t = await startApp();
  try {
    const r = await t.call("/api/meetings", { method: "POST", body: JSON.stringify({ meeting_url: "https://example.com/x" }) });
    assert.equal(r.status, 400);
    assert.equal(t.fake.calls.length, 0);
  } finally {
    await t.close();
  }
});

test("webhook: unverified requests are rejected and never stored; duplicates are ignored", async () => {
  const t = await startApp();
  try {
    const wrong = "whsec_" + Buffer.from("nope").toString("base64");
    assert.equal((await t.webhook("x1", { event: "bot.done", data: {} }, { secret: wrong })).status, 401);
    assert.equal((await t.webhook("x2", { event: "bot.done", data: {} }, { tamper: true })).status, 401);
    const noHeaders = await fetch(t.base + "/api/recall/webhook", { method: "POST", body: "{}" });
    assert.equal(noHeaders.status, 401);
    assert.equal((await t.app.store.countWebhooks("pending")) + (await t.app.store.countWebhooks("done")), 0);

    assert.equal((await t.webhook("dup", { event: "something.else", data: {} })).status, 200);
    assert.equal((await t.webhook("dup", { event: "something.else", data: {} })).status, 200);
    await t.app.worker.drainOnce();
    assert.equal(await t.app.store.countWebhooks("done"), 1);
  } finally {
    await t.close();
  }
});

test("calendar: sync stores events, opt-in schedules a bot, opt-out removes it; past/deleted/linkless are skipped", async () => {
  const now = new Date("2026-12-17T10:00:00Z");
  const t = await startApp({ now: () => now });
  try {
    t.fake.state.calendars = [{ id: "cal_1", platform: "microsoft_outlook", platform_email: "marc@thinkrconsulting.be", status: "connected" }];
    const ev = (id, start, extra = {}) => ({
      id, calendar_id: "cal_1", ical_uid: id, start_time: start, end_time: start.replace("T09", "T10"),
      meeting_url: "https://teams.microsoft.com/l/meetup-join/" + id, is_deleted: false, raw: { subject: "Afspraak " + id }, bots: [], ...extra,
    });
    for (const e of [
      ev("future", "2026-12-18T09:00:00Z"),
      ev("past", "2026-12-16T09:00:00Z"),
      ev("nolink", "2026-12-19T09:00:00Z", { meeting_url: null }),
      ev("deleted", "2026-12-20T09:00:00Z", { is_deleted: true }),
    ]) t.fake.state.events.set(e.id, e);

    // calendar.sync_events webhook → events land in the app, nothing is scheduled without opt-in.
    await t.webhook("c1", { event: "calendar.sync_events", data: { calendar_id: "cal_1", last_updated_ts: "2026-12-17T00:00:00Z" } });
    await t.app.worker.drainOnce();
    assert.equal(t.fake.calls.filter((c) => c.path.endsWith("/bot/") && c.path.includes("calendar-events")).length, 0);

    const cal = await (await t.call("/api/calendar")).json();
    assert.deepEqual(cal.events.map((e) => e.id).sort(), ["future", "nolink"]); // deleted hidden; past ended

    // Opt in the future event → scheduled with dedup key and bot config.
    const on = await (await t.call("/api/calendar/events/future/opt-in", { method: "POST", body: JSON.stringify({ opted_in: true }) })).json();
    assert.equal(on.decision.action, "schedule");
    const sched = t.fake.calls.find((c) => c.method === "POST" && c.path === "/api/v2/calendar-events/future/bot/");
    assert.equal(sched.body.deduplication_key, "2026-12-18T09:00:00.000Z-https://teams.microsoft.com/l/meetup-join/future");
    assert.equal(sched.body.bot_config.metadata.calendar_event_id, "future");
    assert.equal(sched.body.bot_config.join_at, "2026-12-18T08:30:00.000Z"); // 30 min before start
    assert.equal(sched.body.bot_config.automatic_leave.waiting_room_timeout, 3600);
    const meetings = (await (await t.call("/api/meetings")).json()).meetings;
    assert.equal(meetings.length, 1);
    assert.equal(meetings[0].source, "calendar");

    // Opting in past / linkless events does not schedule.
    for (const id of ["past", "nolink", "deleted"]) {
      const r = await (await t.call(`/api/calendar/events/${id}/opt-in`, { method: "POST", body: JSON.stringify({ opted_in: true }) })).json();
      assert.equal(r.decision.action, "skip", id);
    }

    // Event deleted in Outlook → next sync removes the bot.
    t.fake.state.events.get("future").is_deleted = true;
    await t.webhook("c2", { event: "calendar.sync_events", data: { calendar_id: "cal_1", last_updated_ts: "2026-12-17T01:00:00Z" } });
    await t.app.worker.drainOnce();
    assert.ok(t.fake.calls.find((c) => c.method === "DELETE" && c.path === "/api/v2/calendar-events/future/bot/"));
    const after = (await (await t.call("/api/meetings")).json()).meetings;
    assert.equal(after[0].status, "cancelled");
  } finally {
    await t.close();
  }
});

test("calendar OAuth callback forwards only allowed params to Recall", async () => {
  const t = await startApp();
  try {
    const probe = await fetch(t.base + "/api/calendar/oauth/callback?state=S&recall_calendar_setup_probe=1&extra=leak", { redirect: "manual" });
    assert.equal(probe.status, 302);
    const loc = new URL(probe.headers.get("location"));
    assert.equal(loc.origin, "https://eu-central-1.recall.ai");
    assert.deepEqual([...loc.searchParams.keys()].sort(), ["recall_calendar_setup_probe", "state"]);

    const code = await fetch(t.base + "/api/calendar/oauth/callback?state=S&code=C", { redirect: "manual" });
    assert.equal(new URL(code.headers.get("location")).searchParams.get("code"), "C");

    for (const qs of ["state=S", "code=C", "state=S&code=C&error=E", "state=S&recall_calendar_setup_probe=2"]) {
      assert.equal((await fetch(t.base + "/api/calendar/oauth/callback?" + qs, { redirect: "manual" })).status, 400, qs);
    }
  } finally {
    await t.close();
  }
});

test("cron safety net requires the Vercel cron secret and retries queued jobs", async () => {
  const t = await startApp();
  try {
    assert.equal((await fetch(t.base + "/api/cron/drain")).status, 401);
    assert.equal((await fetch(t.base + "/api/cron/drain", { headers: { authorization: "Bearer wrong" } })).status, 401);
    const ok = await fetch(t.base + "/api/cron/drain", { headers: { authorization: "Bearer cron-test" } });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { processed: 0 });
  } finally {
    await t.close();
  }
});

test("live assistant: bot gets realtime config, utterances arrive verified, questions get a private answer", async () => {
  const { testConfig } = await import("./helpers.js");
  const t = await startApp({ config: testConfig({ ANTHROPIC_API_KEY: "fake-anthropic" }) });
  try {
    const { meeting } = await (await t.call("/api/meetings", { method: "POST", body: JSON.stringify({ meeting_url: TEAMS }) })).json();
    const create = t.fake.calls.find((c) => c.path === "/api/v1/bot/");
    assert.deepEqual(create.body.recording_config.transcript.provider, { meeting_captions: {} }); // Teams business: live captions
    assert.equal(create.body.recording_config.realtime_endpoints[0].url, "https://meetings.example.com/api/recall/realtime");
    assert.deepEqual(create.body.recording_config.realtime_endpoints[0].events, ["transcript.data"]);

    const bot = { id: meeting.bot_id, metadata: { app_meeting_id: meeting.id } };
    const utter = (text, name) => ({
      event: "transcript.data",
      data: { data: { words: [{ text, start_timestamp: { relative: 5 } }], participant: { id: 2, name } }, bot },
    });
    const send = async (id, payload, opts) => {
      const raw = JSON.stringify(payload);
      const { signForTest } = await import("../src/verify.js");
      const headers = signForTest({ secret: opts?.secret || t.config.webhookSecret, msgId: id, timestamp: Math.floor(Date.now() / 1000), payload: raw });
      return fetch(t.base + "/api/recall/realtime", { method: "POST", headers, body: raw });
    };
    const wrong = "whsec_" + Buffer.from("nope").toString("base64");
    assert.equal((await send("r0", utter("Hallo", "Sofie"), { secret: wrong })).status, 401);
    assert.equal((await send("r1", utter("Goedemiddag allemaal.", "Sofie"))).status, 200);
    assert.equal((await send("r2", utter("Wanneer kan de levering gebeuren?", "Sofie"))).status, 200);
    assert.equal((await send("r2", utter("Wanneer kan de levering gebeuren?", "Sofie"))).status, 200); // duplicate ignored

    const live = await (await t.call(`/api/meetings/${meeting.id}/live?after=0`)).json();
    assert.equal(live.utterances.length, 2);
    assert.equal(live.answersEnabled, true);
    const q = live.utterances.find((u) => u.is_question);
    assert.ok(q);
    assert.equal(live.utterances.find((u) => !u.is_question).text, "Goedemiddag allemaal.");

    const a = await (await t.call(`/api/meetings/${meeting.id}/live/${q.id}/answer`, { method: "POST" })).json();
    assert.equal(a.utterance.answer_status, "done");
    assert.ok(a.utterance.answer);
    // Asking again does not call the model again.
    const before = t.fake.calls.filter((c) => c.url.includes("api.anthropic.com")).length;
    await t.call(`/api/meetings/${meeting.id}/live/${q.id}/answer`, { method: "POST" });
    assert.equal(t.fake.calls.filter((c) => c.url.includes("api.anthropic.com")).length, before);

    const after = await (await t.call(`/api/meetings/${meeting.id}/live?after=${q.id}`)).json();
    assert.equal(after.utterances.length, 0);
  } finally {
    await t.close();
  }
});

test("live test mode: typed/spoken lines without a meeting get private answers", async () => {
  const { testConfig } = await import("./helpers.js");
  const t = await startApp({ config: testConfig({ ANTHROPIC_API_KEY: "fake-anthropic" }) });
  try {
    const { meeting } = await (await t.call("/api/live-test", { method: "POST" })).json();
    assert.equal(meeting.source, "test");
    const say = (text) => t.call(`/api/meetings/${meeting.id}/live/test-utterance`, { method: "POST", body: JSON.stringify({ text }) });
    assert.equal((await say("Goeiemiddag")).status, 200);
    assert.equal((await say("Wat kost een leasefiets voor een bediende?")).status, 200);
    const live = await (await t.call(`/api/meetings/${meeting.id}/live?after=0`)).json();
    const q = live.utterances.find((u) => u.is_question);
    const a = await (await t.call(`/api/meetings/${meeting.id}/live/${q.id}/answer`, { method: "POST" })).json();
    assert.equal(a.utterance.answer_status, "done");
    assert.equal((await t.call(`/api/meetings/${meeting.id}/live/test-stop`, { method: "POST" })).status, 200);
    // Not allowed on a real meeting
    const real = await (await t.call("/api/meetings", { method: "POST", body: JSON.stringify({ meeting_url: TEAMS }) })).json();
    assert.equal((await t.call(`/api/meetings/${real.meeting.id}/live/test-utterance`, { method: "POST", body: JSON.stringify({ text: "x" }) })).status, 404);
  } finally {
    await t.close();
  }
});

test("bot camera page is public and bots use it as camera", async () => {
  const t = await startApp();
  try {
    const page = await fetch(t.base + "/bot-camera");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<span>Notulist<\/span>/);
    const poster = await fetch(t.base + "/bot-camera/poster.jpg");
    assert.equal(poster.status, 200);
    await t.call("/api/meetings", { method: "POST", body: JSON.stringify({ meeting_url: TEAMS }) });
    const create = t.fake.calls.find((c) => c.path === "/api/v1/bot/");
    assert.equal(create.body.output_media.camera.kind, "webpage");
    assert.equal(create.body.output_media.camera.config.url, "https://meetings.example.com/bot-camera");
    assert.equal(create.body.automatic_video_output, undefined);
  } finally {
    await t.close();
  }
});
