import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, ConfigError } from "../src/config.js";
import { verifyRequestFromRecall, signForTest } from "../src/verify.js";
import { createRecallClient, RecallApiError } from "../src/recallClient.js";
import { decideCalendarAction, validateMeetingUrl, calendarDedupKey } from "../src/scheduling.js";
import { toUtterances } from "../src/transcript.js";
import { SECRET } from "./helpers.js";

const baseEnv = {
  RECALL_REGION: "eu-central-1",
  RECALL_API_KEY: "k",
  RECALL_WEBHOOK_VERIFICATION_SECRET: SECRET,
  PUBLIC_API_BASE_URL: "https://x.example.com",
  APP_PASSWORD: "p",
  DATABASE_URL: "postgres://x",
};

test("config: requires all Recall settings", () => {
  assert.throws(() => loadConfig({ ...baseEnv, RECALL_API_KEY: "" }), /RECALL_API_KEY/);
  assert.throws(() => loadConfig({ ...baseEnv, RECALL_WEBHOOK_VERIFICATION_SECRET: undefined }), ConfigError);
});

test("config: rejects localhost/IP public URLs and wrong region", () => {
  assert.throws(() => loadConfig({ ...baseEnv, PUBLIC_API_BASE_URL: "http://localhost:3000" }), /publieke/);
  assert.throws(() => loadConfig({ ...baseEnv, PUBLIC_API_BASE_URL: "https://10.0.0.5" }), /publieke/);
  assert.throws(() => loadConfig({ ...baseEnv, RECALL_EXPECTED_REGION: "eu-central-1", RECALL_REGION: "us-east-1" }), /eu-central-1/);
  const c = loadConfig(baseEnv);
  assert.equal(c.recallBaseUrl, "https://eu-central-1.recall.ai");
});

test("verify: accepts a valid signature, rejects tampering, wrong secret and old timestamps", () => {
  const payload = JSON.stringify({ event: "bot.done" });
  const ts = Math.floor(Date.now() / 1000);
  const headers = signForTest({ secret: SECRET, msgId: "msg_1", timestamp: ts, payload });
  assert.equal(verifyRequestFromRecall({ secret: SECRET, headers, payload }).msgId, "msg_1");
  assert.throws(() => verifyRequestFromRecall({ secret: SECRET, headers, payload: payload + " " }));
  const other = "whsec_" + Buffer.from("other").toString("base64");
  assert.throws(() => verifyRequestFromRecall({ secret: other, headers, payload }));
  const old = signForTest({ secret: SECRET, msgId: "m", timestamp: ts - 3600, payload });
  assert.throws(() => verifyRequestFromRecall({ secret: SECRET, headers: old, payload }), /tolerance/);
});

test("verify: accepts any matching signature during secret rotation", () => {
  const payload = "{}";
  const ts = Math.floor(Date.now() / 1000);
  const good = signForTest({ secret: SECRET, msgId: "m", timestamp: ts, payload });
  const headers = { ...good, "webhook-signature": `v1,AAAA ${good["webhook-signature"]}` };
  assert.ok(verifyRequestFromRecall({ secret: SECRET, headers, payload }));
});

test("client: honours Retry-After on 429 and sends region-bound Token auth", async () => {
  const waits = [];
  let n = 0;
  const fetchImpl = async (url, init) => {
    n++;
    assert.equal(new URL(url).origin, "https://eu-central-1.recall.ai");
    assert.equal(init.headers.Authorization, "Token secret-key");
    if (n === 1) return new Response("", { status: 429, headers: { "Retry-After": "7" } });
    return new Response(JSON.stringify({ id: "bot_1" }), { status: 201 });
  };
  const c = createRecallClient({ baseUrl: "https://eu-central-1.recall.ai", apiKey: "secret-key", fetchImpl, sleep: async (ms) => waits.push(ms), random: () => 0 });
  const bot = await c.createBot({ meetingUrl: "https://teams.microsoft.com/x", joinAt: "2030-01-01T00:00:00.000Z", botName: "B", joinMessage: "M", metadata: { a: 1 } });
  assert.equal(bot.id, "bot_1");
  assert.equal(waits[0], 7000);
});

test("client: create bot is not retried after an ambiguous network failure", async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    throw new TypeError("fetch failed");
  };
  const c = createRecallClient({ baseUrl: "https://eu-central-1.recall.ai", apiKey: "k", fetchImpl, sleep: async () => {} });
  await assert.rejects(() => c.createBot({ meetingUrl: "u", joinAt: "t" }), (e) => e instanceof RecallApiError && e.ambiguous);
  assert.equal(n, 1);
});

test("client: create bot request body has join_at, bot_name, chat notice and metadata", async () => {
  let sent;
  const fetchImpl = async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: "b" }), { status: 201 });
  };
  const c = createRecallClient({ baseUrl: "https://eu-central-1.recall.ai", apiKey: "k", fetchImpl });
  await c.createBot({ meetingUrl: "https://teams.microsoft.com/x", joinAt: "2030-01-01T00:00:00.000Z", botName: "Notulist", joinMessage: "Opname", metadata: { app_meeting_id: "m1" } });
  assert.equal(sent.join_at, "2030-01-01T00:00:00.000Z");
  assert.equal(sent.bot_name, "Notulist");
  assert.equal(sent.chat.on_bot_join.message, "Opname");
  assert.deepEqual(sent.metadata, { app_meeting_id: "m1" });
});

test("client: refuses to send the key to another host", async () => {
  const c = createRecallClient({ baseUrl: "https://eu-central-1.recall.ai", apiKey: "k", fetchImpl: async () => new Response("{}") });
  await assert.rejects(() => c.request("GET", "https://us-east-1.recall.ai/api/v1/bot/"), /another host/);
});

test("scheduling rule: only future, opted-in, existing events with a link get a bot", () => {
  const now = new Date("2026-12-17T10:00:00Z");
  const ev = { start_time: "2026-12-18T09:00:00Z", meeting_url: "https://teams.microsoft.com/x", opted_in: 1, is_deleted: 0, bot_id: null };
  assert.equal(decideCalendarAction(ev, now).action, "schedule");
  assert.equal(decideCalendarAction({ ...ev, start_time: "2026-12-16T09:00:00Z" }, now).action, "skip");
  assert.equal(decideCalendarAction({ ...ev, start_time: "2026-12-16T09:00:00Z", bot_id: "b" }, now).action, "skip");
  assert.equal(decideCalendarAction({ ...ev, opted_in: 0 }, now).action, "skip");
  assert.equal(decideCalendarAction({ ...ev, opted_in: 0, bot_id: "b" }, now).action, "unschedule");
  assert.equal(decideCalendarAction({ ...ev, is_deleted: 1, bot_id: "b" }, now).action, "unschedule");
  assert.equal(decideCalendarAction({ ...ev, meeting_url: null }, now).reason, "no_meeting_url");
  assert.equal(calendarDedupKey(ev), "2026-12-18T09:00:00Z-https://teams.microsoft.com/x");
});

test("meeting URL validation", () => {
  assert.ok(validateMeetingUrl("https://teams.microsoft.com/l/meetup-join/abc").ok);
  assert.ok(validateMeetingUrl("https://us02web.zoom.us/j/123").ok);
  assert.equal(validateMeetingUrl("http://teams.microsoft.com/x").ok, false);
  assert.equal(validateMeetingUrl("https://evil.example.com/teams.microsoft.com").ok, false);
  assert.equal(validateMeetingUrl("geen link").ok, false);
});

test("transcript: groups words per speaker with timestamps", () => {
  const u = toUtterances([
    { participant: { id: 1, name: "Marc" }, words: [{ text: "Hallo", start_timestamp: { relative: 1 }, end_timestamp: { relative: 1.5 } }, { text: "allen.", start_timestamp: { relative: 1.6 }, end_timestamp: { relative: 2 } }] },
    { participant: { id: 1, name: "Marc" }, words: [{ text: "Starten?", start_timestamp: { relative: 3 }, end_timestamp: { relative: 4 } }] },
    { participant: { id: 2, name: null }, words: [{ text: "Ja.", start_timestamp: { relative: 5 }, end_timestamp: { relative: 5.5 } }] },
  ]);
  assert.equal(u.length, 2);
  assert.equal(u[0].text, "Hallo allen. Starten?");
  assert.equal(u[0].start, 1);
  assert.equal(u[1].speaker, "Deelnemer 2");
});

test("live: question detection and provider choice", async () => {
  const { isQuestion, realtimeProvider } = await import("../src/live.js");
  assert.ok(isQuestion("Wanneer kan de levering gebeuren"));
  assert.ok(isQuestion("En de prijs daarvan?"));
  assert.equal(isQuestion("Goedemiddag allemaal."), false);
  assert.equal(isQuestion("Ja?"), false);
  assert.deepEqual(realtimeProvider("https://teams.microsoft.com/meet/123"), { meeting_captions: {} });
  assert.equal(realtimeProvider("https://teams.live.com/meet/123").recallai_streaming.language_code, "auto");
});

test("bot fallback camera image is a jpeg", async () => {
  const { automaticVideoOutput } = await import("../src/botImage.js");
  const v = automaticVideoOutput();
  assert.equal(v.in_call_recording.kind, "jpeg");
  assert.ok(Buffer.from(v.in_call_recording.b64_data, "base64").subarray(0, 2).equals(Buffer.from([0xff, 0xd8])));
});
