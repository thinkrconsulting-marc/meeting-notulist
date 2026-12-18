// Clearly labelled FIXTURE: an in-memory stand-in for the Recall.ai HTTP API
// and presigned download host. Used only by tests and `--smoke`; it enters the
// app through the same fetch boundary the real Recall client uses. It is not
// proof of a live integration.

export function createFakeRecall({ region = "eu-central-1" } = {}) {
  const base = `https://${region}.recall.ai`;
  const calls = [];
  const state = {
    bots: new Map(),
    transcripts: new Map(),
    calendars: [],
    events: new Map(),
    failCreateBot: null, // { status, body } or "network"
    nextBotId: 1,
  };

  const transcriptJson = [
    {
      participant: { id: 1, name: "Marc", is_host: true },
      words: [
        { text: "Goedemorgen", start_timestamp: { relative: 1.2, absolute: "2026-12-17T09:00:01Z" }, end_timestamp: { relative: 1.8 } },
        { text: "allemaal.", start_timestamp: { relative: 1.9 }, end_timestamp: { relative: 2.4 } },
      ],
    },
    {
      participant: { id: 2, name: "Sofie", is_host: false },
      words: [
        { text: "Dag", start_timestamp: { relative: 3.0 }, end_timestamp: { relative: 3.2 } },
        { text: "Marc.", start_timestamp: { relative: 3.3 }, end_timestamp: { relative: 3.6 } },
      ],
    },
  ];

  function json(status, body, headers = {}) {
    return new Response(body == null ? "" : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
  }

  async function fetchImpl(input, init = {}) {
    const url = new URL(String(input));
    const method = (init.method || "GET").toUpperCase();
    const auth = init.headers?.Authorization || init.headers?.authorization || null;
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, url: url.toString(), path: url.pathname, auth, body });

    if (url.hostname === "downloads.fixture.test") {
      if (auth) return json(400, { error: "presigned URLs must not get Authorization" });
      return json(200, transcriptJson);
    }
    if (url.hostname === "api.anthropic.com") {
      return json(200, { content: [{ type: "text", text: "Kort overzicht: begroeting tussen Marc en Sofie." }] });
    }
    if (url.origin !== base) return json(404, { error: "unknown host" });
    if (!auth || !auth.startsWith("Token ")) return json(401, { detail: "no auth" });

    const p = url.pathname;
    if (method === "POST" && p === "/api/v1/bot/") {
      if (state.failCreateBot === "network") throw new TypeError("fetch failed");
      if (state.failCreateBot) return json(state.failCreateBot.status, state.failCreateBot.body);
      const id = `bot_${state.nextBotId++}`;
      state.bots.set(id, { id, ...body });
      return json(201, { id, meeting_url: body.meeting_url, join_at: body.join_at, recordings: [], status_changes: [] });
    }
    let m = p.match(/^\/api\/v1\/recording\/([^/]+)\/create_transcript\/$/);
    if (method === "POST" && m) {
      const id = `tr_${m[1]}`;
      state.transcripts.set(id, { id, recording: m[1] });
      return json(201, { id, status: { code: "processing" } });
    }
    m = p.match(/^\/api\/v1\/transcript\/([^/]+)\/$/);
    if (method === "GET" && m) {
      return json(200, { id: m[1], data: { download_url: `https://downloads.fixture.test/${m[1]}.json?sig=x` } });
    }
    m = p.match(/^\/api\/v1\/recording\/([^/]+)\/$/);
    if (method === "GET" && m) {
      return json(200, {
        id: m[1],
        media_shortcuts: { video_mixed: { data: { download_url: `https://downloads.fixture.test/${m[1]}.mp4?sig=x` } } },
      });
    }
    if (method === "GET" && p === "/api/v2/calendars/") {
      return json(200, { next: null, results: state.calendars });
    }
    m = p.match(/^\/api\/v2\/calendars\/([^/]+)\/$/);
    if (method === "GET" && m) {
      return json(200, state.calendars.find((c) => c.id === m[1]) || {});
    }
    if (method === "GET" && p === "/api/v2/calendar-events/") {
      const cal = url.searchParams.get("calendar_id");
      const results = [...state.events.values()].filter((e) => e.calendar_id === cal);
      return json(200, { next: null, previous: null, results });
    }
    m = p.match(/^\/api\/v2\/calendar-events\/([^/]+)\/bot\/$/);
    if (m) {
      const ev = state.events.get(m[1]);
      if (!ev) return json(404, { detail: "not found" });
      if (method === "POST") {
        const botId = ev.bots?.[0]?.bot_id || `calbot_${state.nextBotId++}`;
        ev.bots = [{ bot_id: botId, deduplication_key: body.deduplication_key, start_time: ev.start_time, meeting_url: ev.meeting_url }];
        return json(200, ev);
      }
      if (method === "DELETE") {
        ev.bots = [];
        return json(200, ev);
      }
    }
    return json(404, { detail: `fixture has no route ${method} ${p}` });
  }

  return { fetchImpl, calls, state, base };
}
