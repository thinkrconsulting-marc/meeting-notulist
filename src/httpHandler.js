import { ICONS, MANIFEST } from "./icons.js";
import { botPageHtml, readBotAsset } from "./botPage.js";
import crypto from "node:crypto";
import { verifyRequestFromRecall } from "./verify.js";
import { UI_HTML } from "./ui.js";

// Web-standard request handler (Request -> Response). Used as-is by Vercel
// functions and wrapped by a small node:http adapter for local runs and tests.

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
const text = (status, body, headers = {}) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...headers } });
const redirect = (location) => new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });

function headerObject(request) {
  const h = {};
  for (const [k, v] of request.headers) h[k.toLowerCase()] = v;
  return h;
}

function sameSecret(given, expected) {
  const a = crypto.createHash("sha256").update(String(given)).digest();
  const b = crypto.createHash("sha256").update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

function checkPassword(request, password) {
  const h = request.headers.get("authorization") || "";
  if (!h.startsWith("Basic ")) return false;
  const decoded = Buffer.from(h.slice(6), "base64").toString("utf8");
  return sameSecret(decoded.slice(decoded.indexOf(":") + 1), password);
}

function meetingView(m) {
  if (!m) return null;
  const { transcript_json, dedup_key, ...rest } = m;
  const transcript = typeof transcript_json === "string" ? JSON.parse(transcript_json) : transcript_json ?? null;
  return { ...rest, transcript };
}

function withTimeout(promise, ms) {
  let t;
  const guarded = promise.catch((err) => {
    console.log(JSON.stringify({ msg: "drain_failed", error: String(err?.message || err).slice(0, 200) }));
    return 0;
  });
  return Promise.race([guarded, new Promise((r) => (t = setTimeout(() => r(0), ms)))]).finally(() => clearTimeout(t));
}

async function readJson(request) {
  try {
    const t = await request.text();
    return t ? JSON.parse(t) : {};
  } catch {
    return null;
  }
}

export function createHandler({ config, store, service, worker, waitUntil = (p) => p.catch(() => {}), now = () => new Date() }) {

  return async function handle(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    try {
      // ---- Unauthenticated, Recall-facing routes (verified instead) ----
      if (path === "/healthz" || path === "/api/healthz") return json(200, { ok: true });

      if (path === "/api/recall/webhook") {
        if (method !== "POST") return text(405, "method not allowed");
        const raw = await request.text(); // raw body, exactly as received
        let verified;
        try {
          verified = verifyRequestFromRecall({ secret: config.webhookSecret, headers: headerObject(request), payload: raw });
        } catch (err) {
          console.log(JSON.stringify({ msg: "webhook_rejected", reason: err.message }));
          return text(401, "verification failed");
        }
        let event;
        try {
          event = JSON.parse(raw).event || "unknown";
        } catch {
          return text(400, "invalid json");
        }
        const isNew = await store.enqueueWebhook({ msgId: verified.msgId, event, payload: raw });
        console.log(JSON.stringify({ msg: "webhook_accepted", event, msg_id: verified.msgId, duplicate: !isNew }));
        // Vercel freezes a function once it has answered, so the queue is drained
        // inside this request (Recall waits up to 15s); anything left is picked up
        // by the next webhook, page refresh or the daily cron.
        if (isNew) await withTimeout(worker.drainFor(8000), 10000);
        return json(200, { ok: true });
      }

      // Public app icon + manifest (needed for "install app" and the desktop shortcut).
      {
        const iconPath = path.startsWith("/api/") ? path.slice(4) : path;
        if (ICONS[iconPath]) {
          return new Response(Buffer.from(ICONS[iconPath].b64, "base64"), { status: 200, headers: { "content-type": ICONS[iconPath].type, "cache-control": "public, max-age=86400" } });
        }
        if (iconPath === "/manifest.webmanifest") {
          return new Response(MANIFEST, { status: 200, headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
        }
      }

      // Public page that the bot shows as its camera in the meeting.
      {
        const bp = path.startsWith("/api/") ? path.slice(4) : path;
        if (bp === "/bot-camera") return new Response(botPageHtml(config.botName), { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
        if (bp === "/bot-camera/poster.jpg" || bp === "/bot-camera/loop.mp4") {
          const name = bp.endsWith(".jpg") ? "bot-poster.jpg" : "bot-loop.mp4";
          const buf = await readBotAsset(name);
          if (!buf) return text(404, "not found");
          return new Response(buf, { status: 200, headers: { "content-type": name.endsWith(".jpg") ? "image/jpeg" : "video/mp4", "cache-control": "public, max-age=86400" } });
        }
      }

      // Realtime endpoint: finalized utterances during the meeting (verified, stored, 200).
      if (path === "/api/recall/realtime") {
        if (method !== "POST") return text(405, "method not allowed");
        const raw = await request.text();
        let verified;
        try {
          verified = verifyRequestFromRecall({ secret: config.webhookSecret, headers: headerObject(request), payload: raw });
        } catch (err) {
          console.log(JSON.stringify({ msg: "realtime_rejected", reason: err.message }));
          return text(401, "verification failed");
        }
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          return text(400, "invalid json");
        }
        const r = await service.handleRealtime(verified.msgId, body);
        console.log(JSON.stringify({ msg: "realtime_accepted", event: body.event, stored: r.stored }));
        return json(200, { ok: true });
      }

      // Customer-owned Calendar V2 OAuth redirect: forward only the allowed params.
      if (path === "/api/calendar/oauth/callback") {
        if (method !== "GET") return text(405, "method not allowed");
        if (!config.calendarRegionalCallbackUri) return text(503, "calendar callback not configured");
        const p = url.searchParams;
        const state = p.get("state");
        const markers = ["code", "error", "recall_calendar_setup_probe"].filter((k) => p.has(k));
        const probeOk = !p.has("recall_calendar_setup_probe") || p.get("recall_calendar_setup_probe") === "1";
        if (!state || markers.length !== 1 || !probeOk) {
          console.log(JSON.stringify({ msg: "calendar_callback_rejected" }));
          return text(400, "invalid calendar callback");
        }
        const target = new URL(config.calendarRegionalCallbackUri);
        target.searchParams.set("state", state);
        target.searchParams.set(markers[0], p.get(markers[0]));
        console.log(JSON.stringify({ msg: "calendar_callback_forwarded", kind: markers[0] }));
        return redirect(target.toString());
      }

      // Cron safety net: retries webhook jobs that failed or were interrupted.
      if (path === "/api/cron/drain") {
        const auth = request.headers.get("authorization") || "";
        if (!config.cronSecret || !sameSecret(auth, `Bearer ${config.cronSecret}`)) return text(401, "unauthorized");
        let total = 0;
        for (let i = 0; i < 10; i++) {
          const n = await worker.drainOnce();
          total += n;
          if (!n) break;
        }
        return json(200, { processed: total });
      }

      // Public pages Google's OAuth consent screen links to.
      if (["/info", "/privacy", "/api/info", "/api/privacy"].includes(path) && method === "GET") {
        const body =
          path.endsWith("/info")
            ? "<h1>Meeting-notulist</h1><p>Persoonlijke AI-notulist: neemt Teams-meetings op via Recall.ai, maakt een transcriptie en een samenvatting. Enkel voor eigen gebruik. Contact: thinkrconsulting@gmail.com</p>"
            : "<h1>Privacy</h1><p>Deze app leest enkel afspraken uit de gekoppelde Google-agenda (alleen-lezen) om op verzoek een notulist in te plannen. Er wordt niets in de agenda gewijzigd. Opnames en transcripties worden verwerkt door Recall.ai (EU) en bewaard in een eigen database (EU). Gegevens worden niet gedeeld of verkocht. Toegang intrekken kan via myaccount.google.com/permissions. Contact: thinkrconsulting@gmail.com</p>";
        return new Response(`<!doctype html><html lang="nl"><meta charset="utf-8"><title>Teams meeting assistent</title><body style="font-family:system-ui;max-width:640px;margin:40px auto;padding:0 16px">${body}</body></html>`, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }

      // Diagnostics for the database path (cron secret protected, returns timings only).
      if (path === "/api/cron/diag") {
        const auth = request.headers.get("authorization") || "";
        if (!config.cronSecret || !sameSecret(auth, `Bearer ${config.cronSecret}`)) return text(401, "unauthorized");
        const steps = [];
        const timed = async (name, fn) => {
          const t0 = Date.now();
          try {
            const r = await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout 5s")), 5000))]);
            steps.push({ name, ms: Date.now() - t0, ok: true, info: r });
          } catch (err) {
            steps.push({ name, ms: Date.now() - t0, ok: false, error: String(err?.message || err).slice(0, 200) });
          }
        };
        await timed("count_pending", () => store.countWebhooks("pending"));
        await timed("count_processing", () => store.countWebhooks("processing"));
        await timed("list_meetings", async () => (await store.listMeetings(5)).length);
        return json(200, { steps });
      }

      // ---- Everything else is the user's app: password protected ----
      if (!checkPassword(request, config.appPassword)) {
        return text(401, "login vereist", { "www-authenticate": 'Basic realm="Meeting assistent", charset="UTF-8"' });
      }

      if ((path === "/" || path === "/api/app") && method === "GET") {
        return new Response(UI_HTML.replace("{{OWNER_JS}}", JSON.stringify(config.ownerName || "").slice(1, -1).replace(/</g, "\\u003c")), { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
      }

      if (path === "/api/meetings" && method === "GET") {
        await withTimeout(worker.drainFor(3000), 4000); // pick up anything still queued
        return json(200, { meetings: await store.listMeetings() });
      }

      if (path === "/api/meetings" && method === "POST") {
        const body = await readJson(request);
        if (!body) return json(400, { error: "Ongeldige aanvraag." });
        const r = await service.scheduleUrlMeeting({ meetingUrl: body.meeting_url, joinAt: body.join_at || null, title: body.title });
        if (!r.ok) return json(r.status, { error: r.error });
        return json(r.status, { meeting: meetingView(r.meeting), duplicate: Boolean(r.duplicate) });
      }

      let m = path.match(/^\/api\/meetings\/([0-9a-f-]{36})$/);
      if (m && method === "GET") {
        const meeting = await store.getMeeting(m[1]);
        if (!meeting) return json(404, { error: "Niet gevonden." });
        return json(200, { meeting: meetingView(meeting) });
      }

      if (path === "/api/live-test" && method === "POST") {
        return json(201, { meeting: await service.startLiveTest() });
      }
      m = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/live\/test-(utterance|stop)$/);
      if (m && method === "POST") {
        let r;
        if (m[2] === "stop") r = await service.stopLiveTest(m[1]);
        else {
          const body = await request.json().catch(() => ({}));
          r = await service.addTestUtterance(m[1], body.text);
        }
        if (!r.ok) return json(r.status, { error: r.error });
        return json(200, { ok: true });
      }

      if (path === "/api/setup-info" && method === "GET") {
        return json(200, { webhookUrl: `${config.publicBaseUrl}/api/recall/webhook`, summaries: Boolean(config.anthropicApiKey) });
      }

      m = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/live$/);
      if (m && method === "GET") {
        const after = Number(url.searchParams.get("after") || 0) || 0;
        return json(200, await service.liveFor(m[1], after));
      }

      m = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/live\/(\d+)\/answer$/);
      if (m && method === "POST") {
        const r = await service.answerLive(m[1], Number(m[2]), url.searchParams.get("force") === "1");
        if (!r.ok) return json(r.status, { error: r.error });
        return json(200, { utterance: r.utterance });
      }

      m = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/summarize$/);
      if (m && method === "POST") {
        const r = await service.summarizeMeeting(m[1]);
        if (!r.ok) return json(r.status, { error: r.error });
        return json(200, { summary_status: r.summary_status });
      }

      m = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/video$/);
      if (m && method === "GET") {
        const link = await service.videoUrlFor(m[1]);
        if (!link) return json(404, { error: "Nog geen video beschikbaar." });
        return redirect(link);
      }

      if (path === "/api/calendar" && method === "GET") {
        return json(200, {
          calendars: await store.listCalendars(),
          events: await store.listUpcomingCalendarEvents(now().toISOString()),
        });
      }

      if (path === "/api/calendar/sync" && method === "POST") {
        return json(200, await service.fullCalendarSync());
      }

      m = path.match(/^\/api\/calendar\/events\/([^/]+)\/opt-in$/);
      if (m && method === "POST") {
        const body = await readJson(request);
        if (!body) return json(400, { error: "Ongeldige aanvraag." });
        const r = await service.setOptIn(decodeURIComponent(m[1]), Boolean(body.opted_in));
        if (!r.ok) return json(r.status, { error: r.error });
        return json(200, { event: r.event, decision: r.decision });
      }

      return json(404, { error: "Niet gevonden." });
    } catch (err) {
      console.log(JSON.stringify({ msg: "request_failed", path, error: err.message?.slice(0, 200) }));
      return json(500, { error: "Er ging iets mis." });
    }
  };
}
