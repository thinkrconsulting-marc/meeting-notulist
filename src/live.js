// Live meeting assistant: recording config for realtime transcripts, question
// detection, and answer suggestions that only the app user sees.

const QUESTION_START = /^(wat|wie|waar|wanneer|waarom|hoe|welke|welk|hoeveel|kan|kun|kunnen|kunt|moet|moeten|mag|mogen|is|zijn|heb|hebben|heeft|wil|wilt|willen|zou|zouden|gaan|gaat|klopt|weet|weten|what|who|where|when|why|how|which|can|could|should|do|does|is|are|will|would)\b/i;

export function isQuestion(text) {
  const t = String(text || "").trim();
  if (t.length < 8) return false;
  return t.includes("?") || QUESTION_START.test(t);
}

// Teams business meetings: free native captions arrive live (host sets the caption
// language). Elsewhere (personal Teams, Zoom, Meet) Recall streaming in accuracy
// mode: Dutch is supported but utterances arrive with a few minutes delay.
export function realtimeProvider(meetingUrl) {
  let host = "";
  try {
    host = new URL(meetingUrl).hostname.toLowerCase();
  } catch {}
  if (host === "teams.microsoft.com" || host.endsWith(".teams.microsoft.com")) return { meeting_captions: {} };
  return { recallai_streaming: { mode: "prioritize_accuracy", language_code: "auto" } };
}

export function liveRecordingConfig({ meetingUrl, publicBaseUrl }) {
  return {
    transcript: { provider: realtimeProvider(meetingUrl) },
    realtime_endpoints: [
      { type: "webhook", url: `${publicBaseUrl}/api/recall/realtime`, events: ["transcript.data"] },
    ],
    video_mixed_mp4: {},
    participant_events: {},
    meeting_metadata: {},
  };
}

export function createLiveAnswerer({ apiKey, model, ownerName = "", fetchImpl = globalThis.fetch }) {
  const who = ownerName || "de gebruiker";
  return {
    configured: Boolean(apiKey),
    async answer({ question, speaker, context, title, force = false }) {
      const transcript = context.map((u) => `${u.speaker || "?"}: ${u.text}`).join("\n").slice(-30_000);
      const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model,
          max_tokens: 800,
          system:
            `Je bent de stille assistent van ${who} tijdens een lopende meeting. ` +
            `Enkel ${who} ziet jouw antwoord. Er werd zonet een vraag gesteld. Geef ${who} in het Nederlands, kort en ` +
            "concreet, wat hij kan antwoorden: 1-3 bullets met het antwoord of de beste aanpak, eventueel wat hij " +
            "moet nagaan. Gebruik de context van het gesprek. Verzin geen cijfers of feiten; zeg 'na te kijken' " +
            "als je het niet weet. Geen meta-opmerkingen (zoals 'dit is een testvraag'), ga meteen naar de inhoud. Beantwoord elke inhoudelijke vraag, ook als ze kort of vaag is (vul dan aan met wat meestal geldt in Belgie). Antwoord enkel GEEN bij pure small talk zoals 'hoe gaat het' of 'hoor je me'.",
          messages: [
            {
              role: "user",
              content: `Meeting: ${title || "zonder titel"}\n\nRecent gesprek:\n${transcript}\n\nVraag van ${speaker || "een deelnemer"}: ${question}`,
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`answer request failed with ${res.status}`);
      const json = await res.json();
      const text = (json.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
      return !force && (text === "GEEN" || text.startsWith("GEEN")) ? { status: "skipped", text: null } : { status: "done", text };
    },
  };
}
