import crypto from "node:crypto";

// Verifies a request from Recall.ai (dashboard webhooks, Calendar V2 webhooks,
// realtime endpoints) per docs.recall.ai "authenticating-requests-from-recallai".
// `payload` must be the raw body exactly as received (or null for bodiless requests).
export function verifyRequestFromRecall({ secret, headers, payload, toleranceSeconds = 300, now = Date.now() }) {
  if (!secret || !secret.startsWith("whsec_")) throw new Error("verification secret missing or invalid");
  const msgId = headers["webhook-id"] ?? headers["svix-id"];
  const msgTimestamp = headers["webhook-timestamp"] ?? headers["svix-timestamp"];
  const msgSignature = headers["webhook-signature"] ?? headers["svix-signature"];
  if (!msgId || !msgTimestamp || !msgSignature) throw new Error("missing verification headers");

  const ts = Number(msgTimestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > toleranceSeconds) {
    throw new Error("timestamp outside tolerance");
  }

  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const body = payload == null ? "" : Buffer.isBuffer(payload) ? payload.toString("utf8") : String(payload);
  const expected = crypto.createHmac("sha256", key).update(`${msgId}.${msgTimestamp}.${body}`).digest();

  for (const versioned of String(msgSignature).split(" ")) {
    const [version, signature] = versioned.split(",");
    if (version !== "v1" || !signature) continue;
    const given = Buffer.from(signature, "base64");
    if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) {
      return { msgId };
    }
  }
  throw new Error("no matching signature");
}

// Test/fixture helper: produces headers exactly as Recall would.
export function signForTest({ secret, msgId, timestamp, payload }) {
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const sig = crypto.createHmac("sha256", key).update(`${msgId}.${timestamp}.${payload}`).digest("base64");
  return {
    "webhook-id": msgId,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": `v1,${sig}`,
  };
}
