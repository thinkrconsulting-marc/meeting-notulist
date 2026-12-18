// Small Recall.ai API client. Region and API key are injected from config;
// nothing here reads the environment directly.

export class RecallApiError extends Error {
  constructor(message, { status, body, ambiguous = false } = {}) {
    super(message);
    this.status = status;
    this.body = body;
    this.ambiguous = ambiguous; // true when we cannot know if Recall processed the request
  }
}

const RETRY_WAIT_SECONDS = { 503: 10, 507: 30 };

export function createRecallClient({
  baseUrl,
  apiKey,
  fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  random = Math.random,
  maxAttempts = 6,
}) {
  if (!baseUrl || !apiKey) throw new Error("Recall client needs baseUrl and apiKey");

  async function request(method, path, { body, query, retryNetworkErrors = true } = {}) {
    const url = new URL(path.startsWith("http") ? path : `${baseUrl}${path}`);
    if (!url.hostname.endsWith(".recall.ai") || url.origin !== new URL(baseUrl).origin) {
      throw new Error("refusing to send Recall credentials to another host or region");
    }
    for (const [k, v] of Object.entries(query || {})) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let res;
      try {
        res = await fetchImpl(url, {
          method,
          headers: {
            Authorization: `Token ${apiKey}`,
            accept: "application/json",
            ...(body ? { "content-type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (err) {
        // A connection loss on a create call is ambiguous: Recall may have created
        // the resource. Do not retry those blindly; the caller reconciles.
        if (!retryNetworkErrors || attempt === maxAttempts) {
          throw new RecallApiError(`network error calling Recall ${method} ${url.pathname}`, {
            ambiguous: true,
          });
        }
        await sleep(1000 * 2 ** attempt + Math.ceil(random() * 1000));
        continue;
      }

      let waitSeconds = null;
      if (res.status === 429) {
        waitSeconds = Number.parseInt(res.headers.get("Retry-After") || "", 10);
        if (!Number.isFinite(waitSeconds)) waitSeconds = 2 ** attempt;
      } else if (RETRY_WAIT_SECONDS[res.status]) {
        waitSeconds = RETRY_WAIT_SECONDS[res.status];
      }
      if (waitSeconds !== null && attempt < maxAttempts) {
        await sleep(1000 * (waitSeconds + Math.ceil(random() * 5)));
        continue;
      }

      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      if (!res.ok) {
        throw new RecallApiError(`Recall ${method} ${url.pathname} failed with ${res.status}`, {
          status: res.status,
          body: json,
        });
      }
      return json;
    }
    throw new RecallApiError(`Recall ${method} ${path}: max attempts reached`, { status: 0 });
  }

  return {
    request,

    createBot({ meetingUrl, joinAt, botName, joinMessage, metadata, recordingConfig, videoOutput, outputMedia }) {
      return request("POST", "/api/v1/bot/", {
        retryNetworkErrors: false,
        body: {
          meeting_url: meetingUrl,
          join_at: joinAt,
          bot_name: botName,
          chat: { on_bot_join: { send_to: "everyone", message: joinMessage, pin: true } },
          metadata,
          ...(recordingConfig ? { recording_config: recordingConfig } : {}),
          ...(outputMedia ? { output_media: outputMedia } : videoOutput ? { automatic_video_output: videoOutput } : {}),
        },
      });
    },

    getBot(botId) {
      return request("GET", `/api/v1/bot/${encodeURIComponent(botId)}/`);
    },

    createAsyncTranscript(recordingId) {
      return request("POST", `/api/v1/recording/${encodeURIComponent(recordingId)}/create_transcript/`, {
        retryNetworkErrors: false,
        body: {
          provider: { recallai_async: { language_code: "auto" } },
          diarization: { use_separate_streams_when_available: true },
        },
      });
    },

    getTranscript(transcriptId) {
      return request("GET", `/api/v1/transcript/${encodeURIComponent(transcriptId)}/`);
    },

    getRecording(recordingId) {
      return request("GET", `/api/v1/recording/${encodeURIComponent(recordingId)}/`);
    },

    listCalendars() {
      return request("GET", "/api/v2/calendars/");
    },

    getCalendar(calendarId) {
      return request("GET", `/api/v2/calendars/${encodeURIComponent(calendarId)}/`);
    },

    async listCalendarEvents({ calendarId, updatedAtGte, startTimeGte }) {
      const results = [];
      let page = await request("GET", "/api/v2/calendar-events/", {
        query: { calendar_id: calendarId, updated_at__gte: updatedAtGte, start_time__gte: startTimeGte },
      });
      results.push(...(page?.results || []));
      // Follow `next` exactly as returned (docs: do not modify its query parameters).
      while (page?.next) {
        page = await request("GET", page.next);
        results.push(...(page?.results || []));
      }
      return results;
    },

    scheduleCalendarEventBot(eventId, { deduplicationKey, botConfig }) {
      return request("POST", `/api/v2/calendar-events/${encodeURIComponent(eventId)}/bot/`, {
        body: { deduplication_key: deduplicationKey, bot_config: botConfig },
      });
    },

    removeCalendarEventBot(eventId) {
      return request("DELETE", `/api/v2/calendar-events/${encodeURIComponent(eventId)}/bot/`);
    },
  };
}

// Presigned download URLs must be fetched WITHOUT the Recall Authorization header.
export async function downloadPresignedJson(url, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, { method: "GET" });
  if (!res.ok) throw new Error(`download failed with ${res.status}`);
  return res.json();
}
