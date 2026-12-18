// Applies db/schema.sql to DATABASE_URL (idempotent). Usage: npm run migrate
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { loadDotEnv } from "../src/env.js";

loadDotEnv();
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL ontbreekt");
  process.exit(1);
}
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
await sql.unsafe(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
await sql.end();
console.log("schema toegepast");
