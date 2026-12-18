# 🎙️ Meeting-notulist

**Je eigen AI-notulist voor Teams, Zoom, Google Meet en Webex.**
Hij komt mee in je meeting, neemt op, schrijft uit wie wat zei, maakt een samenvatting en denkt live met je mee. Enkel jij ziet zijn voorstellen.

![Meeting met live meedenken](docs/meeting-met-live-meedenken.jpg)

- 🎥 **Opnemen**: beeld en geluid van de meeting
- 📝 **Uitschrijven**: wie zei wat, en wanneer
- 📋 **Samenvatten**: beslissingen, actiepunten en open vragen
- 💡 **Live meedenken**: valt er een vraag, dan krijg jij binnen enkele seconden een voorstel om te antwoorden, per deelnemer in een eigen kleur
- 🔒 **Van jou**: je zet je eigen kopie online. Niemand anders ziet je meetings.

> **Geen programmeur? Geen probleem.** Je hoeft geen code te schrijven of te begrijpen. Je maakt een paar gratis accounts aan, kopieert een paar codes en klikt op een knop. Reken op **ongeveer 20 minuten**.

---

## 🤖 De makkelijkste weg: laat Claude Code het doen

Heb je [Claude Code](https://claude.com/claude-code)? Dan doet Claude het technische werk voor je. Jij maakt enkel de accounts aan en kopieert de codes die Claude vraagt.

> 💡 **Werk je liever met een andere AI-assistent?** Het werkt net zo goed met **Codex** (OpenAI), **Gemini CLI**, **Antigravity**, **Cursor** of een andere assistent die commando's op je computer kan uitvoeren. Gebruik dezelfde prompt: de instructies in de repository zijn voor elke assistent geschreven.

1. Open Claude Code (in de Claude-app op je computer, of in je terminal), of je eigen AI-assistent.
2. Kopieer de prompt hieronder, plak hem in Claude Code en druk op Enter.
3. Volg wat de assistent zegt. Reken op ongeveer 20 minuten.

```text
Installeer voor mij de Meeting-notulist van https://github.com/thinkrconsulting-marc/meeting-notulist

Volg stap voor stap de instructies in docs/INSTALLEREN-MET-CLAUDE.md van die repository.
Ik ben geen programmeur: leg alles eenvoudig uit in het Nederlands, doe zelf alles wat je kunt,
en vraag mij enkel wat alleen ik kan doen (accounts aanmaken, inloggen, codes kopiëren).
Zet mijn geheime codes nooit op GitHub, alleen in Vercel.
```

Liever alles zelf doen, zonder Claude Code? Volg dan de stappen hieronder.

---

## 🧰 Wat heb je nodig?

Vier accounts. Maak ze gerust nu al aan, met hetzelfde e-mailadres:

| | Account | Waarvoor | Kost |
|---|---|---|---|
| 1 | [GitHub](https://github.com/signup) | hier staat de app | gratis |
| 2 | [Supabase](https://supabase.com/dashboard/sign-up) | de "kast" waar je meetings bewaard worden | gratis |
| 3 | [Recall.ai](https://www.recall.ai) | de bot die meekomt in je meeting | ± € 0,65 per uur meeting ([details](#-wat-kost-het)) |
| 4 | [Anthropic](https://console.anthropic.com) | de AI voor samenvattingen en live meedenken | minder dan 1 cent per meeting |

De vijfde dienst, **Vercel** (waar de app online staat), maak je aan in stap 4 met één klik via je GitHub-account. Ook gratis.

---

## 🚀 Installatie in 5 stappen

Je verzamelt eerst **vier codes** (stap 1 tot 3). Plak ze in een kladblok, je hebt ze nodig in stap 4.

### Stap 1: de database (Supabase), code ①

1. Log in op [Supabase](https://supabase.com/dashboard) en klik op **New project**.
2. Geef het een naam (bv. `notulist`), kies een **databasewachtwoord** en noteer het. Kies als regio **Frankfurt** (Central EU).
3. Wacht een minuutje tot het project klaar is. Klik bovenaan op **Connect**.
4. Kies **Transaction pooler** en kopieer de lange regel die begint met `postgresql://`.
5. Vervang daarin `[YOUR-PASSWORD]` door je wachtwoord uit punt 2.

✅ **Code ①: Database-adres.** De tabellen maakt de app zelf aan, daar hoef je niets voor te doen.

### Stap 2: de bot (Recall.ai), codes ② en ③

1. Maak een account bij [Recall.ai](https://www.recall.ai) en kies regio **EU (Frankfurt)**.
2. Ga naar **API Keys** → **Create API Key**. Kopieer de sleutel.
   ✅ **Code ②: Recall-sleutel.**
3. Ga naar **Webhooks**. Kopieer het **verification secret** (begint met `whsec_`).
   ✅ **Code ③: Recall-geheim.**

### Stap 3: de AI (Anthropic), code ④

1. Log in op de [Anthropic Console](https://console.anthropic.com) en zet er wat tegoed op (bv. € 5, dat is genoeg voor honderden meetings).
2. Ga naar **API Keys** → **Create Key**. Kopieer de sleutel (begint met `sk-ant-`).

✅ **Code ④: AI-sleutel.**

### Stap 4: online zetten met één klik

Klik op deze knop:

[![Zet online met Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fthinkrconsulting-marc%2Fmeeting-notulist&project-name=meeting-notulist&repository-name=meeting-notulist&env=DATABASE_URL,RECALL_API_KEY,RECALL_WEBHOOK_VERIFICATION_SECRET,ANTHROPIC_API_KEY,APP_PASSWORD,OWNER_NAME&envDescription=Plak%20je%20vier%20codes%2C%20kies%20een%20wachtwoord%20en%20vul%20je%20voornaam%20in.&envLink=https%3A%2F%2Fgithub.com%2Fthinkrconsulting-marc%2Fmeeting-notulist%23stap-4-online-zetten-met-%C3%A9%C3%A9n-klik)

1. Meld je bij Vercel aan **met je GitHub-account** (Continue with GitHub).
2. Klik **Create** om je eigen kopie te maken.
3. Vercel vraagt nu zes vakjes. Vul ze zo in:

   | Vakje | Wat vul je in? |
   |---|---|
   | `DATABASE_URL` | code ① |
   | `RECALL_API_KEY` | code ② |
   | `RECALL_WEBHOOK_VERIFICATION_SECRET` | code ③ |
   | `ANTHROPIC_API_KEY` | code ④ |
   | `APP_PASSWORD` | een wachtwoord dat jij kiest om je app te openen |
   | `OWNER_NAME` | je voornaam, bv. `Jan` (de bot heet dan "Notulist van Jan") |

4. Klik **Deploy** en wacht 1 à 2 minuten. Je krijgt een adres zoals `https://meeting-notulist-jan.vercel.app`.
5. Open dat adres. Als gebruikersnaam mag je gelijk wat invullen, als wachtwoord je `APP_PASSWORD`.

> 💡 Zie je een pagina "Bijna klaar"? Dan ontbreekt er nog een code. De pagina zegt welke. Vul ze aan bij **Vercel → je project → Settings → Environment Variables** en klik op **Deployments → … → Redeploy**.

### Stap 5: Recall laten weten waar je app staat

1. Op de startpagina van je app staat onder **Meetings** een vakje **Eerste keer?** met een adres dat eindigt op `/api/recall/webhook`. Kopieer het.
2. Ga in Recall naar **Webhooks** → **Add Endpoint** en plak het adres.
3. Vink de gebeurtenissen aan die beginnen met `bot.`, `recording.`, `transcript.` en `calendar.` en klik **Create**.

🎉 **Klaar!**

---

## ▶️ Uitproberen

- **Zonder meeting**: klik in de app op **Probeer het nu**. Spreek een vraag in via je microfoon (in Chrome of Edge) of typ ze in, en kijk hoe het voorstel verschijnt.
- **In een echte meeting**: plak de link van je Teams-meeting bij **Notulist naar een meeting sturen**. Binnen een minuut staat "Notulist van …" in de wachtruimte: laat hem binnen. Na de meeting vind je de opname, de transcriptie en de samenvatting in de app.

![De app](docs/app-live-meedenken.jpg)

---

## 💶 Wat kost het?

Kort: **ongeveer € 0,70 per uur meeting**, en je betaalt enkel wat je gebruikt. Geen abonnement.

| Dienst | Prijs | Per uur meeting |
|---|---|---|
| GitHub, Vercel, Supabase | gratis abonnementen | € 0 |
| Recall.ai: opname | $ 0,50 per uur (de eerste 5 uur gratis) | ± € 0,48 |
| Recall.ai: transcriptie | $ 0,15 per uur | ± € 0,14 |
| Recall.ai: live tekst bij Zoom, Meet of persoonlijke Teams | $ 0,15 per uur (bij Teams van een werkaccount gratis via de Teams-ondertiteling) | € 0 tot ± € 0,14 |
| Anthropic (Claude Haiku): samenvatting en live meedenken | $ 0,10 per miljoen woorden-stukjes in, $ 0,50 uit | minder dan € 0,01 |

**Voorbeelden**
- 1 meeting van een uur per week: ± € 3 per maand
- 10 uur meetings per maand: ± € 7 per maand
- 40 uur meetings per maand: ± € 28 per maand

Goed om te weten:
- De notulist meldt zich een **half uur voor de start** en wacht in de wachtruimte. Die wachttijd telt bij Recall mee als opnametijd: laat je hem snel binnen, dan betaal je minder.
- Opnames blijven **7 dagen gratis** bewaard bij Recall, daarna $ 0,05 per uur opname per 30 dagen.
- Bij Anthropic zet je vooraf tegoed op je account (bv. € 5). Daar doe je honderden meetings mee.

*Prijzen van december 2026, omgerekend aan ongeveer $ 1 = € 0,95. Kijk de actuele prijzen na op [recall.ai/pricing](https://www.recall.ai/pricing) en [de prijspagina van Anthropic](https://platform.claude.com/docs/en/about-claude/pricing).*

## 💡 Handige tips

- **Nederlandse ondertitels in Teams**: bij Teams-meetings van een werkaccount komt de tekst live binnen via de ondertiteling van Teams. Zet in Teams de gesproken taal op **Nederlands**.
- **Geen wachtruimte**: zet in Teams bij *Vergaderopties* "Wie kan de lobby omzeilen" op **Iedereen**, dan komt de notulist vanzelf binnen.
- **Als app op je bureaublad**: open je app in Chrome en klik in de adresbalk op **App installeren**.
- **Eigen avatar**: vervang `src/assets/bot-poster.jpg` (1280 × 720) door je eigen beeld. Wil je beweging, voeg dan ook een korte lus `src/assets/bot-loop.mp4` toe.
- **Supabase gratis**: een gratis project gaat slapen na een week zonder gebruik. Je wekt het in Supabase met één klik op **Restore**.

## 📅 Agenda koppelen (optioneel, voor gevorderden)

> ⚠️ **Dit is het moeilijkste deel van de installatie, met wat technische stappen.** Je moet bij Google (Google Cloud) of Microsoft (Entra) een eigen "app" aanmaken, die koppelen aan Recall en de juiste rechten geven. Reken op een half uur tot een uur. Lukt het niet, dan werkt de notulist gewoon verder: plak dan per meeting de Teams-link in de app.

Met een gekoppelde agenda zet je per afspraak een schakelaar **Opnemen** aan, en staat de notulist een half uur op voorhand klaar. Volg de [Calendar V2-handleiding van Recall](https://docs.recall.ai/docs/calendar-v2-integration-guide):
- als *redirect URI* gebruik je `https://<jouw-adres>/api/calendar/oauth/callback`;
- zet daarna in Vercel `CALENDAR_REGIONAL_CALLBACK_URI` op de waarde die Recall je geeft.

## 🔒 Privacy en veiligheid

- Je codes staan **enkel** in je eigen Vercel-project, nooit in de code op GitHub.
- Laat deelnemers weten dat er opgenomen wordt. De notulist meldt zich in de chat en is zichtbaar als deelnemer.
- Opnames en transcripties staan in je eigen Recall-account en je eigen Supabase-database.

## ❓ Vaak gestelde vragen

**Kost het iets?** Ongeveer € 0,70 per uur meeting, zonder abonnement. Zie [Wat kost het?](#-wat-kost-het)

**Werkt het ook met Zoom of Google Meet?** Ja, plak gewoon die link. Het live meedenken is het snelst bij Teams van een werkaccount.

**Ik zie "Bijna klaar".** Er ontbreekt een code. De pagina zegt welke en waar je ze vindt.

**Ik krijg geen transcriptie.** Kijk of je stap 5 (webhook in Recall) gedaan hebt.

---

<details><summary>🛠️ Voor ontwikkelaars</summary>

```bash
npm ci
npm test          # tests met een ingebouwde testdatabase (PGlite) en een nep-Recall
npm run smoke     # volledige rondgang zonder echte diensten
cp .env.example .env && npm start   # lokaal draaien (vraagt een publiek https-adres voor webhooks)
```

Opbouw: `api/[...path].js` (Vercel-functie) → `src/httpHandler.js` (routes) → `src/service.js` (logica) → `src/db.js` (Postgres) en `src/recallClient.js` (Recall API). De interface staat in `ui/index.html`. Optionele instellingen staan in `.env.example`.
</details>
