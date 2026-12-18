import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { loadConfig } from "../src/config.js";
import { buildApp } from "../src/composition.js";
import { createNodeServer } from "../src/nodeAdapter.js";
import { createFakeRecall } from "../src/fixtures/fakeRecall.js";
import { signForTest } from "../src/verify.js";

export const SECRET = "whsec_" + Buffer.from("test-secret-0123456789abcdef").toString("base64");
const SCHEMA = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

export function testConfig(extra = {}) {
  return loadConfig({
    RECALL_REGION: "eu-central-1",
    RECALL_API_KEY: "fake-test-key",
    RECALL_WEBHOOK_VERIFICATION_SECRET: SECRET,
    PUBLIC_API_BASE_URL: "https://meetings.example.com",
    APP_PASSWORD: "geheim",
    DATABASE_URL: "postgres://fixture",
    CRON_SECRET: "cron-test",
    CALENDAR_REGIONAL_CALLBACK_URI: "https://eu-central-1.recall.ai/api/v2/calendar-setup/callback/",
    ...extra,
  });
}

// Real Postgres (PGlite, in-process) + real HTTP loopback through the same handler Vercel runs.
export async function startApp({ config = testConfig(), now } = {}) {
  const pg = new PGlite();
  await pg.exec(SCHEMA);
  const fake = createFakeRecall();
  const pending = [];
  const app = buildApp(config, {
    query: async (t, p) => (await pg.query(t, p)).rows,
    fetchImpl: fake.fetchImpl,
    sleep: async () => {},
    now,
    waitUntil: (p) => pending.push(p),
  });
  const server = createNodeServer(app.handle);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const auth = "Basic " + Buffer.from("marc:geheim").toString("base64");
  const settle = async () => {
    while (pending.length) await Promise.all(pending.splice(0));
  };
  const call = (path, opts = {}) =>
    fetch(base + path, {
      redirect: "manual",
      ...opts,
      headers: { authorization: auth, "content-type": "application/json", ...(opts.headers || {}) },
    });
  const webhook = async (msgId, payload, { secret = config.webhookSecret, tamper = false } = {}) => {
    const raw = JSON.stringify(payload);
    const headers = signForTest({ secret, msgId, timestamp: Math.floor(Date.now() / 1000), payload: raw });
    const r = await fetch(base + "/api/recall/webhook", { method: "POST", headers, body: tamper ? raw.replace("}", ',"x":1}') : raw });
    await settle();
    return r;
  };
  const close = async () => {
    await settle();
    await new Promise((r) => server.close(r));
    await pg.close();
  };
  return { app, fake, base, call, webhook, close, config, settle };
}
