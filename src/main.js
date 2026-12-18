// Local entrypoint (Vercel uses api/[...path].js). `--smoke` runs a
// non-binding, in-process check of the production handler with fake config,
// an in-memory Postgres (PGlite) and the labelled Recall fixture.
import { readFileSync } from "node:fs";
import { loadDotEnv } from "./env.js";
import { loadConfig, describeConfig, ConfigError } from "./config.js";
import { buildApp } from "./composition.js";
import { createPostgresQuery } from "./db.js";
import { createNodeServer } from "./nodeAdapter.js";

async function runSmoke() {
  const { PGlite } = await import("@electric-sql/pglite");
  const { createFakeRecall } = await import("./fixtures/fakeRecall.js");
  const { signForTest } = await import("./verify.js");
  const pg = new PGlite();
  await pg.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  const fake = createFakeRecall();
  const config = loadConfig({
    RECALL_REGION: "eu-central-1",
    RECALL_API_KEY: "fake-smoke-key",
    RECALL_WEBHOOK_VERIFICATION_SECRET: "whsec_" + Buffer.from("smoke-secret-0123456789").toString("base64"),
    PUBLIC_API_BASE_URL: "https://smoke.example.com",
    APP_PASSWORD: "smoke",
    DATABASE_URL: "postgres://fixture",
  });
  const pending = [];
  const app = buildApp(config, {
    query: async (t, p) => (await pg.query(t, p)).rows,
    fetchImpl: fake.fetchImpl,
    sleep: async () => {},
    waitUntil: (p) => pending.push(p),
  });
  const auth = "Basic " + Buffer.from("marc:smoke").toString("base64");
  const req = (path, init = {}) => app.handle(new Request("https://smoke.example.com" + path, init));

  const created = await req("/api/meetings", {
    method: "POST",
    headers: { authorization: auth, "content-type": "application/json" },
    body: JSON.stringify({ meeting_url: "https://teams.microsoft.com/l/meetup-join/smoke", title: "Smoke test" }),
  });
  const { meeting } = await created.json();
  if (created.status !== 201 || !meeting.bot_id) throw new Error(`create failed: ${created.status}`);

  const send = async (msgId, payload) => {
    const raw = JSON.stringify(payload);
    const headers = signForTest({ secret: config.webhookSecret, msgId, timestamp: Math.floor(Date.now() / 1000), payload: raw });
    const r = await req("/api/recall/webhook", { method: "POST", headers, body: raw });
    if (r.status !== 200) throw new Error(`webhook ${payload.event} -> ${r.status}`);
    await Promise.all(pending.splice(0));
  };
  const bot = { id: meeting.bot_id, metadata: { app_meeting_id: meeting.id } };
  await send("msg_s1", { event: "bot.done", data: { data: { code: "done" }, bot } });
  await send("msg_s2", { event: "recording.done", data: { recording: { id: "rec_s" }, bot } });
  await send("msg_s3", { event: "transcript.done", data: { transcript: { id: "tr_rec_s" }, recording: { id: "rec_s" }, bot } });

  const detail = await (await req(`/api/meetings/${meeting.id}`, { headers: { authorization: auth } })).json();
  if (detail.meeting.transcript?.length !== 2) throw new Error("transcript not visible");
  console.log(JSON.stringify({ msg: "smoke_ok", meeting_status: detail.meeting.status, utterances: detail.meeting.transcript.length, fixture: true }));
}

async function main() {
  if (process.argv.includes("--smoke")) return runSmoke();
  loadDotEnv();
  let config;
  try {
    config = loadConfig({ ...process.env, RECALL_EXPECTED_REGION: process.env.RECALL_EXPECTED_REGION || "eu-central-1" });
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`Configuratiefout: ${err.message}. Zie .env.example.`);
      process.exit(1);
    }
    throw err;
  }
  const postgres = (await import("postgres")).default;
  const db = createPostgresQuery(config.databaseUrl, postgres);
  const app = buildApp(config, { query: db.query });
  setInterval(() => app.worker.drainOnce().catch(() => {}), 15_000).unref();
  createNodeServer(app.handle).listen(config.port, "0.0.0.0", () => {
    console.log(JSON.stringify({ msg: "listening", port: config.port, ...describeConfig(config) }));
  });
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
