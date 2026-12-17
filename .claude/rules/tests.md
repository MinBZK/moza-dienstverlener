---
paths:
  - "test/**"
---

# Tests

- **Een test moet falen als het gedrag verandert.** Vraag bij elke assert: welke wijziging in de
  code laat deze test nog groen? Toets gedrag via de server (`test/hulp.ts` start hem met stubs) of
  via een functie met een nep-afhankelijkheid, niet via de broncode.
- **Geen regex over broncode** (`readFile('src/...')` met `assert.match`). Zo'n test breekt bij een
  hernoeming en blijft groen als een listener of aanroep wegvalt. Logica zonder DOM gaat naar een
  functie in `nmc/` met injecteerbare `lees`/`zet`/`klok` (zoals `invoer.ts`, `tabwissel.ts`,
  `zicht.ts`). Wat het scherm doet, toets je met `test/scherm.ts`: dat laadt `nmc.html` in happy-dom,
  draait `src/nmc.ts` met een nagebootste server achter `fetch` en laat timers alleen lopen met
  `tik()`. Op de tekst mag wel: markup en CSS zonder gedrag (één `h1`, geen extern adres) en
  afspraken over afhankelijkheden (het diagram importeert alleen eigen modules).
- **Vergelijk geen DOM-elementen met `assert.deepEqual`**: als hij faalt, print Node de hele DOM en
  loopt de test vast. Vergelijk een attribuut of de tekst.
- **Happy én unhappy paths**, met testdata die het gedrag uitlokt: leeg, één en meer; beide kanten
  van een grens.
- **Beveiliging toets je van buiten**: zonder inlog, met een vervalste of verlopen JWT, een
  verkeerde `aud`, body of cursor, een te grote body, een onbekende omgeving of aanroep, een ander
  content-type. Controleer ook dat een geheim níet in het antwoord en níet in het log staat.
- **Zet de klok vast** waar tijd ertoe doet; geef `klok` mee in plaats van te wachten.
- **Geen netwerk**: stub de NMC, de manager, GitHub en de Profielservice met een lokale server.
- **Testnamen in het Nederlands**, als zin die het gedrag beschrijft.
