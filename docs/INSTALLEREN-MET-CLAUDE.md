# Installatie-instructies voor Claude Code

> Dit bestand is geschreven **voor een AI-assistent die commando's kan uitvoeren**: Claude Code, Codex, Gemini CLI, Antigravity, Cursor of een andere.
> Als gebruiker hoef je dit niet te lezen: plak gewoon de prompt uit de [README](../README.md#-de-makkelijkste-weg-laat-claude-code-het-doen) in Claude Code.

## Jouw rol

Je installeert de Meeting-notulist voor iemand die **geen programmeur is**. Spreek Nederlands, eenvoudig en vriendelijk. Leg bij elke stap in één zin uit wat je doet en waarom. Doe zelf alles wat je kunt; vraag de gebruiker enkel wat alleen hij kan (accounts aanmaken, inloggen in de browser, codes kopiëren, betalen).

Regels:
- Werk stap voor stap en wacht op de gebruiker waar dat moet. Zeg duidelijk "Laat me weten als dat gelukt is".
- Toon geheime codes nooit opnieuw in je antwoorden, en zet ze **nooit** in een bestand dat naar GitHub gaat. Ze gaan enkel naar Vercel.
- Lukt iets niet na twee pogingen, leg dan uit wat er misloopt en wat de gebruiker kan doen.
- Kijk aan het eind alles na (stap 7) en geef een korte samenvatting.

## Stap 0: controle

1. Controleer of `node` (versie 20 of hoger), `npm` en `git` beschikbaar zijn. Ontbreekt iets, leg uit hoe de gebruiker het installeert (bv. https://nodejs.org, de LTS-versie) en wacht.
2. Installeer de Vercel-hulp: `npm install -g vercel`.

## Stap 1: de code ophalen

1. Vraag of de gebruiker een GitHub-account heeft. Zo niet: laat hem er een maken op https://github.com/signup.
2. Haal de code op in een nieuwe map, bv. `meeting-notulist` in de thuismap:
   `git clone https://github.com/thinkrconsulting-marc/meeting-notulist.git`
3. Ga in die map en voer `npm ci` uit.

## Stap 2: database (Supabase), code ①

Laat de gebruiker dit doen en begeleid hem:
1. Account maken of inloggen op https://supabase.com/dashboard → **New project**.
2. Naam (bv. `notulist`), een **databasewachtwoord** (laten noteren), regio **Frankfurt (Central EU)**.
3. Als het project klaar is: bovenaan **Connect** → **Transaction pooler** → de regel die begint met `postgresql://` kopiëren, `[YOUR-PASSWORD]` vervangen door het wachtwoord.
4. Vraag de gebruiker die regel te plakken. Controleer dat ze begint met `postgresql://` en poort `6543` bevat. Bewaar ze als **DATABASE_URL**.

De tabellen maakt de app zelf aan bij de eerste start.

## Stap 3: de bot (Recall.ai), codes ② en ③

Laat de gebruiker dit doen:
1. Account op https://www.recall.ai, regio **EU (Frankfurt)**.
2. **API Keys → Create API Key** → kopiëren en plakken. Bewaar als **RECALL_API_KEY**.
3. **Webhooks** → het **verification secret** kopiëren (begint met `whsec_`) en plakken. Bewaar als **RECALL_WEBHOOK_VERIFICATION_SECRET**. Controleer dat het met `whsec_` begint.

## Stap 4: de AI (Anthropic), code ④

1. Laat de gebruiker inloggen op https://console.anthropic.com, wat tegoed toevoegen (bv. € 5) en via **API Keys → Create Key** een sleutel maken (begint met `sk-ant-`).
2. Laat plakken en bewaar als **ANTHROPIC_API_KEY**.

## Stap 5: naam en wachtwoord

Vraag:
- de **voornaam** van de gebruiker → **OWNER_NAME** (de bot heet dan "Notulist van <naam>");
- een zelfgekozen **wachtwoord** om de app te openen → **APP_PASSWORD**. Stel er gerust een sterk voor.

## Stap 6: online zetten (Vercel)

1. `vercel login` → de gebruiker logt in via de browser (het makkelijkst met **Continue with GitHub**). Wacht tot het gelukt is.
2. In de projectmap: `vercel link --yes` (maakt een nieuw project aan).
3. Zet de zes instellingen voor productie, één per keer, zonder de waarde in je antwoord te tonen:
   `printf '%s' "<waarde>" | vercel env add NAAM production`
   voor `DATABASE_URL`, `RECALL_API_KEY`, `RECALL_WEBHOOK_VERIFICATION_SECRET`, `ANTHROPIC_API_KEY`, `APP_PASSWORD` en `OWNER_NAME`.
4. `vercel deploy --prod --yes` en noteer het adres dat Vercel teruggeeft (de "Production"-URL, bv. `https://meeting-notulist-xxx.vercel.app`).

## Stap 7: Recall koppelen en nakijken

1. Open `<adres>/healthz`: dat moet `{"ok":true}` geven.
2. Geef de gebruiker het webhook-adres: `<adres>/api/recall/webhook`. Laat hem in Recall naar **Webhooks → Add Endpoint** gaan, het adres plakken, alle gebeurtenissen aanvinken die beginnen met `bot.`, `recording.`, `transcript.` en `calendar.`, en opslaan.
3. Laat de gebruiker `<adres>` openen (gebruikersnaam: om het even wat, wachtwoord: zijn APP_PASSWORD). Toont de pagina "Bijna klaar", lees dan welke instelling ontbreekt, zet ze met `vercel env add` en voer `vercel deploy --prod --yes` opnieuw uit.
4. Laat hem op **Probeer het nu** klikken en een vraag stellen om het live meedenken te testen.

## Afsluiten

Geef een korte samenvatting:
- het adres van zijn app (en dat hij die in Chrome kan installeren via **App installeren** in de adresbalk);
- hoe hij een notulist naar een meeting stuurt (Teams-link plakken bij **Notulist naar een meeting sturen**, de bot binnenlaten uit de wachtruimte);
- dat zijn codes veilig in Vercel staan en nergens anders.

Agenda koppelen (Google of Microsoft) is optioneel en technischer: bied het enkel aan als de gebruiker erom vraagt, en volg dan de Calendar V2-handleiding van Recall (https://docs.recall.ai/docs/calendar-v2-integration-guide), met als redirect URI `<adres>/api/calendar/oauth/callback`.
