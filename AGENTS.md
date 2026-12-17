# AGENTS.md

Werkregels voor moza-dienstverlener: de nagebootste dienstverlener van de fieldlab-demo, met
daarnaast de NMC-testsectie onder `/nmc`. Wat je moet weten om iets te wijzigen zonder de demo
of de beveiliging van de testsectie stilzwijgend te breken.

- Overzicht, omgevingsvariabelen en de handmatige stappen op ZAD en FSC: [`README.md`](README.md).
- Regels voor een deel van de code staan in `.claude/rules/`: de NMC-testsectie en de tests.
  Claude Code laadt ze vanzelf zodra je in die bestanden werkt; werk je met een ander hulpmiddel,
  lees ze dan zelf.

## Taal

Schermteksten, commentaar, testnamen en commitmessages in het Nederlands. Domeinbegrippen blijven
Nederlands, ook als identifier (`Notificatie`, `Omgeving`, `aanroepen`); vast technisch idioom
blijft Engels (webhook, callback, token, cursor, retry). Namen van systemen blijven zoals ze heten:
NotifyNL, Profielservice, OpenFSC.

## Opbouw

- `server.ts`: één Node-server zonder framework. Serveert de demo, de API van de demo en, als de
  testsectie aan staat, alles onder `/nmc` en `/api/nmc-test`. In ontwikkelmodus draait Vite erin.
- `src/`: de schermen, per pagina een script (`nmc.ts`, `usecases.ts`, `diagram.ts`, ...).
- `nmc/`: de serverkant van de testsectie, plus de logica die scherm en server delen
  (`aanroepen.ts`, `invullen.ts`, `invoer.ts`, `run.ts`). Wat het scherm importeert, mag geen
  Node-modules gebruiken.
- TypeScript draait zonder bouwstap op Node ≥ 22.18 (`erasableSyntaxOnly`): geen `enum`, geen
  `namespace`, geen parameter properties.

## Harde regels

1. **De demo blijft zoals hij is.** Zonder `NMC_TEST_OMGEVINGEN` en `NMC_TEST_URL_PATROON` gedraagt
   de app zich precies als op `main`; `nmc-server.test.ts` bewaakt dat. Bestaande pagina's krijgen
   geen stijl of script van de testsectie.
2. **`.github/workflows/deploy.yml` niet aanraken.** Die rolt de demo uit vanaf `main`. Een
   deployment van een branch krijgt een eigen deploymentnaam en een eigen image-tag, nooit
   `latest`. Hij deelt de component `frontend` met de demo, dus omgevingsvariabelen van de
   testsectie gaan op de deployment, nooit op de component.
3. **Geen vrije doeladressen.** De server roept alleen adressen aan uit de configuratie of uit
   `NMC_TEST_URL_PATROON` met `latest` of `pr-<nummer>`, en alleen paden uit `nmc/aanroepen.ts`.
   Een veld uit de browser wordt nooit een host, pad of header.
4. **Geheimen blijven op de server.** Tokens, grant-hashes, certificaten en sleutels komen uit
   omgevingsvariabelen en gaan niet naar de browser, het log of de repository. Toon headers via
   `toonbareHeaders` en antwoorden via `zonderGeheimen`.
5. **Het log bevat geen persoonsgegevens.** Bodies gaan via `bodyVoorLog`, URL's en vrije tekst via
   `tekstVoorLog`. Een nieuw veld dat leesbaar in het log moet, komt expliciet in `leesbareVelden`.
6. **Alles achter de inlog**, behalve `POST /events` (de NMC, met controle van de handtekening) en
   `GET /health`. Een nieuw endpoint dat iets verstuurt, accepteert alleen `application/json`,
   zodat een andere site het niet met de bewaarde inlog van de browser kan aanroepen.
7. **Begrens wat van buiten komt**: de omvang van een body en van een antwoord, aantallen in het
   geheugen, en hoe vaak een onbekende aanroeper de server iets laat ophalen.
8. **De OpenAPI-spec van de NMC gaat voor de Bruno-collectie** in `../moza-mock/bruno`. Controleer
   een pad, veld, claim of statuscode in `../moza-notificatiemanagementcomponent` (contracten in
   `src/main/resources/META-INF/` en `openapi-callback/`).
9. **Persoonsgegevens niet in de opslag van de browser.** `localStorage` bewaart alleen ids en
   cursors per omgeving; wat de gebruiker typt, blijft in het geheugen.
10. **Elke wijziging krijgt tests die falen als het gedrag verandert.** Zie `.claude/rules/tests.md`.

## Controles

```bash
npm test          # node --test over test/**/*.test.ts; start de server met stubs, geen netwerk
npm run build     # tsc --noEmit en vite build
npm run lint      # nldd lint over alle pagina's
```

Alle drie draaien in CI (`controle.yml`) en horen groen te zijn voor je een PR opent. De twee
hints van `nldd lint` op `werkscherm.html` en `scenario.html` stonden er al.

## Git-werkwijze

- Nooit direct naar `main`; alles via een branch en een PR, gemerged met squash.
- Een PR hoort bij een issue in `MinBZK/MijnOverheidZakelijk`; noem het voluit in de beschrijving.
- Commitmessages: korte Nederlandse beschrijving van wat en waarom.

## Review

De agent `dienstverlener-reviewer` reviewt een wijziging tegen deze regels, in een schone context.
Gebruik hem vóór je eigen PR.
