# Meeting-notulist

Een eigen AI-notulist voor Teams, Zoom, Google Meet en Webex. Hij sluit aan bij je meeting en doet het volgende:

- **Opnemen:** video en geluid van de meeting.
- **Uitschrijven:** wie wat zei, en wanneer.
- **Samenvatten:** besproken punten, beslissingen, actiepunten en open vragen.
- **Live meedenken:** bij elke vraag die valt, krijg jij (en enkel jij) een kort voorstel om te antwoorden, in een kolom per deelnemer.

Je zet je **eigen kopie** online, met je eigen accounts en sleutels. Niemand anders ziet je meetings, en je betaalt enkel je eigen gebruik.

---

## Wat heb je nodig?

| Dienst | Waarvoor | Kost (indicatief) |
|---|---|---|
| [GitHub](https://github.com) | je kopie van de code | gratis |
| [Vercel](https://vercel.com) | de app online zetten | gratis (Hobby) |
| [Supabase](https://supabase.com) | database | gratis (Free) |
| [Recall.ai](https://www.recall.ai) | de bot die aansluit, opneemt en uitschrijft | per uur opname |
| [Anthropic](https://console.anthropic.com) | samenvatting en live voorstellen | per gebruik (enkele centen per meeting met Haiku) |

Kijk de actuele prijzen na op de site van elke dienst.

---

## Installatie, stap voor stap

### 1. Maak je eigen kopie
Klik rechtsboven op deze pagina op **Use this template** (of **Fork**). Kies je eigen account. Maak de kopie gerust **privé**.

### 2. Database bij Supabase
1. Maak een nieuw project, liefst in regio **Frankfurt (eu-central-1)**. Noteer het databasewachtwoord.
2. Open **SQL Editor**, plak de inhoud van [`db/schema.sql`](db/schema.sql) en klik **Run**.
3. Ga naar **Connect → Transaction pooler** en kopieer de verbindingsstring (poort 6543). Vervang `[YOUR-PASSWORD]` door je wachtwoord. Dit is je `DATABASE_URL`.

### 3. Recall.ai
1. Maak een account en kies regio **EU (Frankfurt)**.
2. **API Keys → Create**: dit is je `RECALL_API_KEY`.
3. **Webhooks**: noteer het *workspace verification secret* (begint met `whsec_`). Dit is je `RECALL_WEBHOOK_VERIFICATION_SECRET`. Het webhook-adres vul je in na stap 4.

### 4. Online zetten bij Vercel
1. **Add New → Project**, kies je GitHub-kopie en klik **Deploy**. Je krijgt een adres zoals `https://jouw-project.vercel.app`.
2. Ga naar **Settings → Environment Variables** en vul in (zie ook [`.env.example`](.env.example)):

   | Naam | Waarde |
   |---|---|
   | `RECALL_REGION` | `eu-central-1` |
   | `RECALL_API_KEY` | uit stap 3 |
   | `RECALL_WEBHOOK_VERIFICATION_SECRET` | uit stap 3 (`whsec_…`) |
   | `PUBLIC_API_BASE_URL` | je Vercel-adres, bv. `https://jouw-project.vercel.app` |
   | `DATABASE_URL` | uit stap 2 |
   | `APP_PASSWORD` | zelfgekozen wachtwoord om de app te openen |
   | `CRON_SECRET` | een lange willekeurige tekst |
   | `OWNER_NAME` | je voornaam (voor de begroeting en "Notulist van …") |
   | `ANTHROPIC_API_KEY` | optioneel, voor samenvattingen en live voorstellen |
   | `SUMMARY_MODEL` | `claude-haiku-5-5` (goedkoop en snel) |

3. **Deployments → Redeploy**, zodat de instellingen actief worden.
4. Terug in Recall → **Webhooks → Add endpoint**: adres `https://jouw-project.vercel.app/api/recall/webhook`. Vink aan: alle `bot.*`, `recording.done`, `recording.failed`, `transcript.done`, `transcript.failed`, `calendar.sync_events`, `calendar.update`.

### 5. Testen
Open je Vercel-adres. Je mag als gebruikersnaam gelijk wat invullen, en als wachtwoord je `APP_PASSWORD`.
- Klik bij **Live meedenken** op **Probeer het nu** en stel een vraag via je microfoon (Chrome of Edge) of typ ze in.
- Of plak een Teams-link bij **Notulist naar een meeting sturen**. Laat de bot toe uit de wachtruimte.

### 6. Agenda koppelen (optioneel)

> ⚠️ **Dit is het moeilijkste deel van de installatie, met wat technische stappen.** Je moet bij Google (Google Cloud) of Microsoft (Entra) een eigen "app" aanmaken, die koppelen aan Recall en de juiste rechten geven. Reken op een half uur tot een uur. Lukt het niet, dan werkt de notulist gewoon verder: plak dan per meeting de Teams-link in de app.

Met een gekoppelde agenda zet je per afspraak een schakelaar **Opnemen** aan. De notulist staat dan een half uur op voorhand klaar. Recall's *Calendar V2* werkt met Google Agenda en Microsoft 365 (werk- of schoolaccount). Volg de handleiding van Recall: [Calendar integration](https://docs.recall.ai/docs/calendar-v2-integration-guide).
- Als *redirect URI* gebruik je `https://jouw-project.vercel.app/api/calendar/oauth/callback`.
- Zet `CALENDAR_REGIONAL_CALLBACK_URI` op de waarde die Recall je geeft.

---

## Tips

- **Live ondertitels in het Nederlands:** bij gewone Teams-meetings (werkaccount) komt de tekst echt live binnen via de ondertiteling van Teams. Zet in Teams de gesproken taal van de ondertitels op **Nederlands**. Bij persoonlijke Teams-links (`teams.live.com`), Zoom en Meet komt de tekst enkele minuten later.
- **Zonder wachtruimte:** zet in Teams bij *Vergaderopties* "Wie kan de lobby omzeilen" op **Iedereen**. Dan komt de notulist vanzelf binnen.
- **Eigen avatar:** vervang `src/assets/bot-poster.jpg` (1280×720) door je eigen beeld. Wil je beweging, zet dan ook een korte lus `src/assets/bot-loop.mp4` (1280×720, zonder geluid) erbij.
- **Als app op je bureaublad:** open de app in Chrome en klik in de adresbalk op **App installeren**.

## Privacy en veiligheid

- Je geheime sleutels staan **enkel** in Vercel, nooit in de code. Zet nooit een `.env`-bestand op GitHub.
- Laat deelnemers weten dat er opgenomen wordt. De notulist meldt zich bij het aansluiten in de chat en is zichtbaar als deelnemer.
- Opnames en transcripties staan in je eigen Recall-werkruimte en je eigen Supabase-database.

## Voor ontwikkelaars

```bash
npm ci
npm test          # tests met een ingebouwde testdatabase (PGlite) en een nep-Recall
npm run smoke     # volledige rondgang zonder echte diensten
cp .env.example .env && npm start   # lokaal draaien (vraagt een publiek https-adres voor webhooks)
```

Opbouw: `api/[...path].js` (Vercel-functie) → `src/httpHandler.js` (routes) → `src/service.js` (logica) → `src/db.js` (Postgres) en `src/recallClient.js` (Recall API). De interface staat in `ui/index.html`.
