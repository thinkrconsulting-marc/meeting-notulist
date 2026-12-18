// Vercel entrypoint: every route (see vercel.json) lands here.
import postgres from "postgres";
import { waitUntil } from "@vercel/functions";
import { loadConfig, describeConfig } from "../src/config.js";
import { createPostgresQuery } from "../src/db.js";
import { buildApp } from "../src/composition.js";

let app = null;
let configError = null;

function getApp() {
  if (app || configError) return app;
  try {
    const config = loadConfig({ ...process.env, RECALL_EXPECTED_REGION: process.env.RECALL_EXPECTED_REGION || "eu-central-1" });
    const db = createPostgresQuery(config.databaseUrl, postgres);
    app = buildApp(config, { query: db.query, waitUntil });
    console.log(JSON.stringify({ msg: "app_ready", ...describeConfig(config) }));
  } catch (err) {
    configError = err.message; // names missing settings, never values
    console.log(JSON.stringify({ msg: "config_error", error: configError }));
  }
  return app;
}

async function handler(request) {
  const a = getApp();
  if (!a) return new Response(`Configuratie onvolledig: ${configError}`, { status: 503 });
  return a.handle(request);
}

export const GET = handler;
export const POST = handler;
