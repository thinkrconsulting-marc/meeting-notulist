# Meeting-notulist: instructies voor AI-assistenten

Vraagt de gebruiker om deze app te installeren of online te zetten, volg dan stap voor stap `docs/INSTALLEREN-MET-CLAUDE.md` (die instructies gelden voor elke assistent, niet enkel Claude).

- Spreek Nederlands, eenvoudig: de gebruiker is meestal geen programmeur.
- Geheime codes (DATABASE_URL, RECALL_API_KEY, RECALL_WEBHOOK_VERIFICATION_SECRET, ANTHROPIC_API_KEY, APP_PASSWORD) gaan enkel naar Vercel met `vercel env add`, nooit in een bestand in deze repository en nooit naar GitHub.
- Tests: `npm test`. Interface: `ui/index.html` (daarna `npm run build:ui`).
