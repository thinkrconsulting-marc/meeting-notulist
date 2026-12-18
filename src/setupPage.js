// Friendly page shown while settings are missing, so a new user sees exactly what to fill in.
const HELP = {
  RECALL_API_KEY: ["Recall.ai-sleutel", "Recall-dashboard (regio EU) → API Keys → Create API Key", "https://www.recall.ai"],
  RECALL_WEBHOOK_VERIFICATION_SECRET: ["Recall webhook-geheim (begint met whsec_)", "Recall-dashboard → Webhooks → kopieer het verification secret", "https://www.recall.ai"],
  DATABASE_URL: ["Database-adres", "Supabase → je project → Connect → Transaction pooler (vervang [YOUR-PASSWORD])", "https://supabase.com/dashboard"],
  APP_PASSWORD: ["Wachtwoord voor de app", "Kies zelf een wachtwoord om je app te beveiligen", null],
  PUBLIC_API_BASE_URL: ["Publiek adres van de app", "Op Vercel wordt dit automatisch ingevuld; anders je https-adres", null],
};
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function setupPageHtml(errorText) {
  const missing = Object.keys(HELP).filter((k) => errorText.includes(k));
  const rows = (missing.length ? missing : []).map((k) => {
    const [title, how, link] = HELP[k];
    return `<li><b>${esc(title)}</b> <code>${k}</code><br><span>${esc(how)}</span>${link ? ` · <a href="${link}" target="_blank" rel="noopener">openen</a>` : ""}</li>`;
  }).join("");
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Notulist instellen</title><style>
body{margin:0;font:16px/1.55 system-ui,sans-serif;background:#0b1230;color:#eef1ff;display:flex;justify-content:center;padding:40px 16px}
main{max-width:720px;width:100%;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:18px;padding:28px}
h1{margin:0 0 6px;font-size:26px} p{color:#c3cbee} li{margin:14px 0} span{color:#a3acd1} a{color:#9fb0ff}
code{background:rgba(255,255,255,.1);padding:1px 6px;border-radius:6px;font-size:13px} .err{color:#fca5a5;font-size:14px}
ol{padding-left:20px}</style></head><body><main>
<h1>Bijna klaar 👋</h1>
<p>Je notulist staat online, maar mist nog ${missing.length || "enkele"} instelling${missing.length === 1 ? "" : "en"}. Vul ze in bij <b>Vercel → je project → Settings → Environment Variables</b> en klik daarna op <b>Deployments → Redeploy</b>.</p>
${rows ? `<ol>${rows}</ol>` : `<p class="err">${esc(errorText)}</p>`}
<p>Daarna nog één stap in Recall: voeg bij <b>Webhooks</b> dit adres toe: <code>&lt;jouw-adres&gt;/api/recall/webhook</code>. De app toont je het exacte adres zodra hij werkt.</p>
</main></body></html>`;
}
