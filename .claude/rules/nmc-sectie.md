---
paths:
  - "nmc/**"
  - "src/nmc*.ts"
  - "src/usecases.ts"
  - "src/diagram*.ts"
  - "server.ts"
  - "nmc.html"
---

# De NMC-testsectie

- **Eén lijst, twee kanten.** Tabs en aanroepen staan in `nmc/aanroepen.ts`, use cases in
  `nmc/usecases.ts`; scherm en server lezen dezelfde lijst. Een tab of aanroep erbij is een regel
  erbij, geen code in het scherm die er één bij naam noemt.
- **De server stelt het verzoek samen.** Uit de browser komen alleen omgeving-id, aanroep-id, de
  body, waarden voor bekende queryvelden en UUID's voor het pad. Pad, host, headers en verbinding
  komen uit de lijst en de configuratie.
- **Geheimen vult de server in** (`{{grantHash}}`, `{{outwayOin}}`, het callback-token, het
  FSC-token). Wat terug naar het scherm gaat, toont het sjabloon, niet de ingevulde waarde.
- **Een redirect wordt niet gevolgd** (`verstuur.ts`), zodat een token nooit naar een ander adres gaat.
- **De webhook**: `POST /events` controleert RS256 met een sleutel uit de JWKS van een bekende
  omgeving, `aud` gelijk aan `TERUGMELDADRES` + `/events`, `exp`, `body_sha256` en `cursor`
  gelijk aan `Nmc-Cursor`. Een onbekende `kid` haalt de JWKS hooguit eens per 30 seconden per
  omgeving op. Het geheel blijft binnen de 10 seconden die de NMC op het antwoord wacht.
- **Omgevingen uit het patroon** delen sleutel, token en grant-hash met `latest`, tenzij er een
  eigen variabele met `_<ID>` is. Een preview die niet antwoordt, is niet te kiezen.
- **Wat in het geheugen staat, is begrensd** (events, herkomst) en mag bij een herstart weg.
- **Toegankelijkheid**: een tabwissel laadt de pagina niet, houdt de focus vast en meldt zich via
  `#tab-melding`; de actieve tab is meer dan alleen kleur. Gebruik `nldd-*`-componenten en draai
  `npm run lint`.
