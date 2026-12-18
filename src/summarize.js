import { toReadableText } from "./transcript.js";

// Summary is produced from the Recall transcript by an LLM (Recall does not
// summarize). Optional: without ANTHROPIC_API_KEY the app shows the transcript
// and marks the summary as not configured.
export function createSummarizer({ apiKey, model, fetchImpl = globalThis.fetch }) {
  return {
    configured: Boolean(apiKey),
    async summarize(utterances, { title } = {}) {
      if (!apiKey) return { status: "not_configured", text: null };
      const transcript = toReadableText(utterances).slice(0, 180_000);
      const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          system:
            "Je maakt beknopte meetingverslagen in het Nederlands voor een Belgische consultant. " +
            "Gebruik alleen wat in de transcriptie staat. Structuur: Kort overzicht (2-3 zinnen), " +
            "Besproken punten, Beslissingen, Actiepunten (wie - wat - wanneer, als genoemd), Open vragen.",
          messages: [
            {
              role: "user",
              content: `Meeting: ${title || "zonder titel"}\n\nTranscriptie met tijd en spreker:\n${transcript}`,
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`summary request failed with ${res.status}`);
      const json = await res.json();
      const text = (json.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
      return { status: "done", text };
    },
  };
}
