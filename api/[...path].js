// Vercel entrypoint: every route (see vercel.json) lands here.
import postgres from "postgres";
import { waitUntil } from "@vercel/functions";
import { loadConfig, describeConfig } from "../src/config.js";
import { createPostgresQuery } from "../src/db.js";
import { buildApp } from "../src/composition.js";
import { setupPageHtml } from "../src/setupPage.js";
import { readFileSync } from "node:fs";

let app = null;
let configError = null;
let schemaReady = null;

function getApp() {
  if (app || configError) return app;
  try {
    const config = loadConfig(process.env);
    const db = createPostgresQuery(config.databaseUrl, postgres);
    // Create the tables on first start (idempotent), so nobody has to run SQL by hand.
    schemaReady = postgres(config.databaseUrl, { prepare: false, max: 1 })
      .unsafe(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"))
      .then(() => console.log(JSON.stringify({ msg: "schema_ready" })))
      .catch((err) => console.log(JSON.stringify({ msg: "schema_error", error: err.message })));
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
  if (!a) return new Response(setupPageHtml(configError), { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
  if (schemaReady) await schemaReady;
  return a.handle(request);
}

export const GET = handler;
export const POST = handler;
