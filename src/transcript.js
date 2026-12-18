// Turns Recall's transcript download JSON into speaker-grouped utterances:
// [{ participant: {id, name, ...}, words: [{text, start_timestamp:{relative,absolute}, end_timestamp}] }]
export function toUtterances(transcript) {
  if (!Array.isArray(transcript)) return [];
  const out = [];
  for (const segment of transcript) {
    const words = Array.isArray(segment?.words) ? segment.words : [];
    if (!words.length) continue;
    const speaker = segment.participant?.name || `Deelnemer ${segment.participant?.id ?? "?"}`;
    const text = words.map((w) => w.text).join(" ").replace(/\s+([.,!?;:])/g, "$1").trim();
    const first = words[0]?.start_timestamp || {};
    const last = words[words.length - 1]?.end_timestamp || {};
    const prev = out[out.length - 1];
    if (prev && prev.speaker === speaker) {
      prev.text += " " + text;
      prev.end = last.relative ?? prev.end;
      continue;
    }
    out.push({
      speaker,
      start: first.relative ?? null,
      end: last.relative ?? null,
      startAbsolute: first.absolute ?? null,
      text,
    });
  }
  return out;
}

export function formatClock(seconds) {
  if (seconds == null) return "";
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function toReadableText(utterances) {
  return utterances.map((u) => `[${formatClock(u.start)}] ${u.speaker}: ${u.text}`).join("\n");
}
