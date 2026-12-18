// Backend configuration boundary. Recall credentials only ever live here,
// read from the server's runtime environment and injected into the client.

export const SUPPORTED_REGIONS = ["us-east-1", "us-west-2", "eu-central-1", "ap-northeast-1"];

// Only four things are truly needed; the rest has sensible defaults.
export const REQUIRED = ["RECALL_API_KEY", "RECALL_WEBHOOK_VERIFICATION_SECRET", "APP_PASSWORD", "DATABASE_URL"];

// Fill defaults: Frankfurt region, Vercel's own production address, Supabase/Vercel Postgres names.
export function withDefaults(env) {
  const e = { ...env };
  if (!e.RECALL_REGION) e.RECALL_REGION = "eu-central-1";
  if (!e.DATABASE_URL) e.DATABASE_URL = e.POSTGRES_URL || e.SUPABASE_DB_URL || "";
  if (!e.PUBLIC_API_BASE_URL) {
    const host = e.VERCEL_PROJECT_PRODUCTION_URL || e.VERCEL_URL;
    if (host) e.PUBLIC_API_BASE_URL = `https://${host}`;
  }
  return e;
}

export class ConfigError extends Error {}

function isPrivateHost(hostname) {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h === "0.0.0.0" || h === "[::1]") return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return true; // Recall rejects raw IPs too
  if (h.startsWith("[")) return true;
  return false;
}

export function loadConfig(rawEnv = process.env) {
  const env = withDefaults(rawEnv);
  const missing = [...REQUIRED, "PUBLIC_API_BASE_URL"].filter((k) => !env[k] || !String(env[k]).trim());
  if (missing.length) {
    throw new ConfigError(`Ontbrekende instellingen: ${missing.join(", ")}`);
  }

  const region = env.RECALL_REGION.trim();
  if (!SUPPORTED_REGIONS.includes(region)) {
    throw new ConfigError(`RECALL_REGION '${region}' is geen geldige Recall-regio`);
  }
  if (env.RECALL_EXPECTED_REGION && env.RECALL_EXPECTED_REGION !== region) {
    throw new ConfigError(`RECALL_REGION moet ${env.RECALL_EXPECTED_REGION} zijn`);
  }

  const secret = env.RECALL_WEBHOOK_VERIFICATION_SECRET.trim();
  if (!secret.startsWith("whsec_")) {
    throw new ConfigError("RECALL_WEBHOOK_VERIFICATION_SECRET moet met whsec_ beginnen");
  }

  let publicUrl;
  try {
    publicUrl = new URL(env.PUBLIC_API_BASE_URL.trim());
  } catch {
    throw new ConfigError("PUBLIC_API_BASE_URL is geen geldige URL");
  }
  if (publicUrl.protocol !== "https:" || isPrivateHost(publicUrl.hostname)) {
    throw new ConfigError("PUBLIC_API_BASE_URL moet een publieke https-URL zijn (geen localhost of IP)");
  }

  let calendarCallback = null;
  if (env.CALENDAR_REGIONAL_CALLBACK_URI) {
    const u = new URL(env.CALENDAR_REGIONAL_CALLBACK_URI);
    if (u.protocol !== "https:" || !u.hostname.endsWith(".recall.ai")) {
      throw new ConfigError("CALENDAR_REGIONAL_CALLBACK_URI moet een https recall.ai-adres zijn");
    }
    calendarCallback = u.toString();
  }

  return Object.freeze({
    region,
    recallBaseUrl: `https://${region}.recall.ai`,
    recallApiKey: env.RECALL_API_KEY.trim(),
    webhookSecret: secret,
    publicBaseUrl: publicUrl.origin,
    appPassword: env.APP_PASSWORD,
    port: Number(env.PORT || 3000),
    databaseUrl: env.DATABASE_URL,
    cronSecret: env.CRON_SECRET || null,
    ownerName: (env.OWNER_NAME || "").trim(),
    botName: env.BOT_NAME || (env.OWNER_NAME ? `Notulist van ${env.OWNER_NAME.trim()}` : "Notulist"),
    botJoinMessage:
      env.BOT_JOIN_MESSAGE ||
      "Deze meeting wordt opgenomen en uitgeschreven door een AI-notulist.",
    calendarRegionalCallbackUri: calendarCallback,
    anthropicApiKey: env.ANTHROPIC_API_KEY || null,
    summaryModel: env.SUMMARY_MODEL || "claude-haiku-5-5",
    workspaceId: env.RECALL_WORKSPACE_ID || null,
  });
}

// Safe description for logs: never includes credential values.
export function describeConfig(config) {
  return {
    region: config.region,
    publicBaseUrl: config.publicBaseUrl,
    databaseConfigured: Boolean(config.databaseUrl),
    cronConfigured: Boolean(config.cronSecret),
    calendarCallbackConfigured: Boolean(config.calendarRegionalCallbackUri),
    summaryConfigured: Boolean(config.anthropicApiKey),
  };
}
