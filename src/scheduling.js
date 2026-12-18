// Calendar V2 scheduling rule (confirmed with the user): nothing is recorded
// automatically. A bot is only scheduled for an event the user switched on in
// the app, that still exists, starts in the future and has a meeting link.

export function decideCalendarAction(event, now = new Date()) {
  const start = event.start_time ? new Date(event.start_time) : null;
  const hasBot = Boolean(event.bot_id);

  if (!start || start <= now) {
    return { action: "skip", reason: "past" }; // never touch bots for past/started events
  }
  if (event.is_deleted) {
    return hasBot ? { action: "unschedule", reason: "deleted" } : { action: "skip", reason: "deleted" };
  }
  if (!event.opted_in) {
    return hasBot ? { action: "unschedule", reason: "opted_out" } : { action: "skip", reason: "opted_out" };
  }
  if (!event.meeting_url) {
    return hasBot ? { action: "unschedule", reason: "no_meeting_url" } : { action: "skip", reason: "no_meeting_url" };
  }
  return { action: "schedule", reason: "opted_in" };
}

// Recommended "deduplicate all" key from the Recall scheduling guide.
export function calendarDedupKey(event) {
  return `${event.start_time}-${event.meeting_url}`;
}

export function urlDedupKey(meetingUrl, joinAt) {
  // One bot per meeting URL per minute of requested join time.
  const minute = new Date(joinAt).toISOString().slice(0, 16);
  return `url:${minute}-${meetingUrl}`;
}

const MEETING_HOSTS = [
  "teams.microsoft.com",
  "teams.live.com",
  "zoom.us",
  "meet.google.com",
  "webex.com",
  "gov.teams.microsoft.us",
];

export function validateMeetingUrl(value) {
  let u;
  try {
    u = new URL(String(value || "").trim());
  } catch {
    return { ok: false, error: "Dat is geen geldige link." };
  }
  if (u.protocol !== "https:") return { ok: false, error: "De link moet met https:// beginnen." };
  const host = u.hostname.toLowerCase();
  if (!MEETING_HOSTS.some((h) => host === h || host.endsWith("." + h))) {
    return { ok: false, error: "Gebruik een Teams-, Zoom-, Google Meet- of Webex-link." };
  }
  return { ok: true, url: u.toString() };
}
