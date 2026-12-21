# MOZa Dienstverlener

*Powered by AI*

Presentatie en werkende demo van het Fieldlab Soevereine basis in één app. Je klikt de presentatie door; op de dia's met een kaart "Live demo" open je het werkende deel. Daarachter zit een nagebootste dienstverlener die buiten Fundament draait en de diensten op Fundament aanroept: hij plaatst berichten in een berichtenmagazijn en stuurt notificaties via de NMC (Notificatie Management Component), direct of via een FSC-Outway.

## Starten

Nodig: Node.js 22.18 of hoger.

```bash
npm install
npm run dev
```

Open daarna http://127.0.0.1:3000. Je komt op de startpagina. Voor een gebouwde versie: `npm run build` en `npm start`.

## Wat er in de app zit

| Adres | Wat |
| --- | --- |
| `/` | Startpagina in de MOZa-stijl: uitleg (mock-dienstverlener voor testdoeleinden), met de takken Demo, Functionaliteiten en Portalen |
| `/presentatie/index.html` | De presentatie over het fieldlab |
| `/scenario.html` | Scenario btw-aangifte: aangifte → automatische verwerking → fieldlab-beschikking (PDF) → plaatsen in het magazijn van de Belastingdienst; los daarvan een notificatie |
| `/portaal.html` | Portaal-mock: berichten bekijken zoals de ontvanger (`?magazijn=bld` voor het magazijn van de Belastingdienst) |
| `/werkscherm.html` | Werkscherm: losse berichten plaatsen en notificaties sturen, met logboek |
| `/moza-portaal/index.html` | MOZa portaal: de Berichtenbox van MijnOverheid Zakelijk |
| `/procesapplicatie/index.html` | BLD portaal gebruikers: btw-aangifte doen als ondernemer (roept onder water de procesapplicatie aan) |
| `/procesapplicatie/werklijst.html` | Ambtenaar portaal: werklijst btw-aangiften (roept onder water de procesapplicatie aan) |
| `/instellingen.html` | Adressen van magazijn en NMC, zonder of met FSC |
| `/nmc` (eerste tab), `/nmc/notificaties`, `/nmc/wijzigingen`, `/nmc/webhook`, `/nmc/notifynl-callback`, `/nmc/fsc`, `/nmc/contactherstel`, `/nmc/use-cases` | De API van de NMC met de hand testen; zie [NMC testen](#nmc-testen) |
| `/health` | Gezondheid van de server, zonder inlog |

De kaarten "Live demo" in de presentatie:

| Dia | Opent |
| --- | --- |
| Stap 2 · Bericht klaarzetten | het scenario btw-aangifte |
| Stap 3 · Kennisgeving (melding) | de stap notificatie sturen in het scenario |
| Stap 4 · Bericht lezen | de Portaal-mock, magazijn van de Belastingdienst |

## Aanroepen

| Actie | Aanroep |
| --- | --- |
| Bericht plaatsen | `POST {magazijn}/aanleveringen` met `afzender`, `ontvanger` (BSN of KVK), `onderwerp`, `inhoud` en optioneel bijlagen |
| Berichten ophalen | `GET {magazijn}/berichten` met header `X-Ontvanger` (bijvoorbeeld `KVK:90000013`) |
| Notificatie sturen | `POST {nmc}/api/nmc/v1/decentraal/notificaties` met `emailAdres`, `berichtType` en `berichtgegevens.voornaam` (het Demo template vraagt om een voornaam) |
| Statusmelding ontvangen | `POST /events`: de NMC meldt hier de bezorgstatus |
| LDV-overzicht (portaal) | `GET /api/portaal/ldv?betrokkene=KVK:<nummer>`: de server vraagt de logboeken dataverwerkingen op met `X-Betrokkene`, direct en zonder FSC, en voegt ze samen: NMC (`/api/nmc/v1/logboek/verwerkingen`, ook voor het demo-e-mailadres), magazijn A en B en de berichtenuitvraag (`/api/v1/logboek/verwerkingen`). Standaard de afgelopen 24 uur, maximaal 500 regels |

Elke aanroep krijgt een `traceparent`. Wat het werkscherm verstuurt en ontvangt, staat in het logboek (alleen in het geheugen, maximaal 100 regels).

## Instellen

Stel de adressen in op de pagina Instellingen of vooraf met omgevingsvariabelen. Instellingen die je op de pagina bewaart, komen in `instellingen.json` naast de app (niet in Git), of in het bestand uit `INSTELLINGEN_BESTAND`. De pagina opent ook met de knop Instellingen op de titeldia van de presentatie. Bovenaan staan de adressen voor de presentatie, het scenario en de portalen (magazijn B, magazijn A, berichtenuitvraag, NMC zonder FSC, FSC-directory); de omgevingsvariabelen hieronder zijn daarvan de startwaarden, en een leeg veld zet het adres terug op de startwaarde.

| Variabele | Betekenis |
| --- | --- |
| `MAGAZIJN_URL` | Adres van het berichtenmagazijn voor het werkscherm, tot en met `/api/v1` |
| `BLD_MAGAZIJN_URL` | Adres van het magazijn van de Belastingdienst voor het scenario (standaard magazijn B op het fieldlab) |
| `BLD_MAGAZIJN_MODUS` | `fsc`: het scenario plaatst via de eigen Outway. Standaard direct (zonder FSC), los van de keuze bij Instellingen |
| `BLD_AFZENDER_OIN` | OIN van de Belastingdienst als afzender van het besluit (standaard `00000001823288444000`, uit het stelseldocument) |
| `RVO_MAGAZIJN_URL` | Adres van magazijn A (RVO), alleen lezen voor de berichtenbox (standaard magazijn A op het fieldlab) |
| `BUS_URL` | Adres van de berichtenuitvraag (BUS), tot en met `/api/v1` (standaard `https://fbs-demo.shared-demo.fieldlab2026.nl/api/v1`) |
| `NMC_URL` | Adres van de NMC, zonder pad |
| `MAGAZIJN_MODUS`, `NMC_MODUS` | `direct` (zonder FSC) of `fsc` (via de eigen Outway) |
| `OUTWAY_URL`, `MAGAZIJN_GRANT_HASH`, `NMC_GRANT_HASH` | Voor de verbinding met FSC |
| `MAGAZIJN_FSC_PAD`, `NMC_FSC_PAD` | Pad tussen het adres van de Outway en de aanroep (standaard `/api/v1` voor het magazijn, leeg voor de NMC) |
| `NODE_EXTRA_CA_CERTS` | Extra CA's die Node vertrouwt. Met FSC: de internal-CA van de eigen peer(s), want de app praat over TLS met de Outway |
| `AFZENDER_OIN` | OIN van de nagebootste dienstverlener (standaard `00000000000000100000`) |
| `TERUGMELDADRES` | Adres waarop de NMC deze app bereikt; de app zet er `/events` achter |
| `DEMO_EMAIL` | E-mailadres voor de echte e-mails in de presentatie (dia 6 en dia 9, sjabloon en aan of uit op de pagina Instellingen). Moet op de gastenlijst van NotifyNL staan. De app laat het adres niet zien en schermt het af in het logboek |
| `NMC_DIRECT_URL` | Adres van de NMC zonder FSC voor de tweede e-mail in de presentatie (na het magazijn) en het logboek dataverwerkingen. Leeg (standaard): die volgen de NMC-instelling, zonder of met FSC |
| `DIRECTORY_URL` | Pagina van de FSC-directory op dia 4 van de presentatie (standaard `https://fsc-directory-ui.shared-demo.fieldlab2026.nl/participants#search`) |
| `LDV_NMC_URL`, `LDV_BLD_MAGAZIJN_URL`, `LDV_RVO_MAGAZIJN_URL`, `LDV_BUS_URL` | Volledig adres (tot en met `/verwerkingen`) van het logboek dataverwerkingen per bron, voor het MOZa-portaal. Leeg (standaard): afgeleid van het adres van de dienst (`…/logboek/verwerkingen`; NMC: `…/api/nmc/v1/logboek/verwerkingen`, zonder of met FSC). Een ingesteld NMC-adres gaat altijd zonder FSC. Ook in te stellen op de pagina Instellingen |
| `DEMO_EMAIL_AAN` | `nee`: echte e-mails staan bij het starten uit. Standaard aan; aan- en uitzetten kan ook op de pagina Instellingen |
| `DEMO_SJABLOON_HERINNERING`, `DEMO_SJABLOON_MAGAZIJN` | Sjabloon (berichtType in de NMC) voor de echte e-mail op dia 6 en dia 9. Standaard `Herinnering-Fieldlab` en `Magazijn-Fieldlab`; die staan alleen in de NMC-versie voor het fieldlab. Ook te kiezen op de pagina Instellingen, bijvoorbeeld `Demo template` |
| `DEMO_VOORNAAM` | Voornaam die met de echte e-mails meegaat (`berichtgegevens.voornaam`). Nodig voor `Demo template` |
| `WACHTWOORD`, `GEBRUIKER` | Zet de inlog aan (HTTP Basic). Zonder `WACHTWOORD` is er geen inlog. Gebruiker standaard `fieldlab`. `POST /events` blijft open voor de NMC en `GET /health` voor de controle van het platform |
| `POORT`, `HOST` | Standaard `3000` en `127.0.0.1` |
| `INSTELLINGEN_BESTAND` | Waar de pagina Instellingen bewaart. Standaard `instellingen.json` naast de app; zet het op een schrijfbare plek als het bestandssysteem van de container alleen-lezen is. De map moet bestaan |

Adressen op de gedeelde demo-omgeving van het fieldlab (shared-demo): magazijn A (RVO) `https://fbs-berichtenmagazijn-a.shared-demo.fieldlab2026.nl/api/v1`, magazijn B (Belastingdienst) `https://fbs-berichtenmagazijn-b.shared-demo.fieldlab2026.nl/api/v1`. Een direct adres van de NMC is hier niet bekend; de NMC staat wel in de FSC-directory (`https://fsc-directory-ui.shared-demo.fieldlab2026.nl/participants`, dienst `nmc` van `00000000000000000050`).

## NMC aanroepen via FSC

Met `NMC_MODUS=fsc` stuurt de app de notificatie naar `{OUTWAY_URL}{NMC_FSC_PAD}/api/nmc/v1/decentraal/notificaties`, met de header `Fsc-Grant-Hash`. Daarvoor staan op ZAD (project `funda-xeq`) twee eigen FSC-peers, elk in een andere FSC-groep en elk met een eigen contract met de NMC. De app gebruikt er één tegelijk: `OUTWAY_URL` en `NMC_GRANT_HASH` bepalen welke.

| | MOZa FSC-testnet | fsc-fieldlab (RINIS) |
| --- | --- | --- |
| Groep | `moza-fbs-test` | `fsc-fieldlab` |
| Directory | `00000000000000000010`, op ZAD ([moza-fsc-testnet](https://github.com/MinBZK/moza-fsc-testnet)) | `07000000000000000001`, `https://fsc-directory.cluster-a.fieldlab2026.nl:443` |
| Onze peer | `00000000000000900000`, "Fundament Dienstverlener" | `19000000000000000090`, "Fundament Dienstverlener" |
| ZAD-deployment | `fsc-dienstverlener`, componenten `dienstverlener-fsc…` | `fsc-fieldlab`, componenten `fieldlab-fsc…` |
| NMC | dienst `nmc` van `00000000000000000050` | dienst `nmc` van `19000000000000000010` |
| `OUTWAY_URL` | `https://fsc-dienstverlener-dienstverlener-fscoutway:8443` | `https://fsc-fieldlab-fieldlab-fscoutway:8443` |
| Certificaten | test-CA van het testnet (`pki/` in moza-fsc-testnet), sleutels in de geheime repo | group-certificaat van de certportal van RINIS, sleutels alleen in ZAD |

### Wisselen tussen de routes

Sinds 25 november 2026 gebruikt de app fsc-fieldlab. Wisselen kost één herstart van `frontend`:

```bash
# fsc-fieldlab
zadctl env set -c frontend 'OUTWAY_URL=https://fsc-fieldlab-fieldlab-fscoutway:8443' \
  'NMC_GRANT_HASH=$1$3$_SxbrXUiQ3W6phHlLAs4GLh1fXFfCp1Dih4B3N7NVGs_XbAkqwdRlZ6YcL1xrCIa7R1ZaP6vazTy7uTkoHCvQg'
# MOZa FSC-testnet
zadctl env set -c frontend 'OUTWAY_URL=https://fsc-dienstverlener-dienstverlener-fscoutway:8443' \
  'NMC_GRANT_HASH=$1$3$1X0p400AfrU2x-4GhPCMnzQn3hDWkKpiTHd89tEomECd8iDgWsiUggV85rtehfZnaRBtl8ZiM5Fcpi8lciAuYQ'
```

Gebruik enkele aanhalingstekens, anders vult de shell `$1` en `$3` in. Verder hoeft er niets te veranderen:

- `NODE_EXTRA_CA_CERTS=/etc/fsc/internal-roots.pem` (bijlage `fsc-internal-roots`) bevat de internal-CA van beide peers.
- `cross-domain-access` laat `frontend` (deployment `dev`) bij beide Outways op poort 8443: een `outbound`-regel bij `dev` en een `inbound`-regel bij elke FSC-deployment.

Terug zonder FSC: `NMC_MODUS=direct` en `NMC_URL`.

### Hoe de peers zijn opgezet

- Losse OpenFSC-componenten volgens `docs/peer-aansluiten.md` van moza-fsc-testnet: Postgres (volume van 500Mi), manager, controller en txlog (de `*-migrate`-images van moza-fsc-testnet) en de Outway, alle op OpenFSC v2.9.0. De groep fsc-fieldlab draait 2.9.1; dat gaat samen.
- De manager is gepubliceerd met passthrough, omdat FSC zelf mTLS doet. De Outway is alleen intern bereikbaar.
- De certificaten zijn bijlagen onder `/etc/fsc/`: `ca/` (group-CA), `out/<peer>/` (group) en `internal/<peer>/` (internal).
- fsc-fieldlab: de certportal `https://fsc-certportal.cluster-a.fieldlab2026.nl` tekent een CSR (`POST /api/request_certificate` met `{"csr": …}`) en geeft de group-CA (`GET /root.crt`). De OIN komt in `serialNumber`, de organisatie in `O`. De portal heeft geen authenticatie: alleen voor testen. Zijn de sleutels kwijt, vraag dan nieuwe certificaten aan; de thumbprint van de Outway verandert dan, dus er is ook een nieuw contract nodig.
- Het contract diende een tijdelijk component in met `ghcr.io/minbzk/fbs-fsc-contract-bootstrap` (`FSC_ROL=consumer`, zie `federatie/contracts/zad-runbook.md` in moza-poc-fbs-berichtenbox); daarna accepteerde de NMC het. Het component is weer verwijderd.

### Controleren

- Een lege notificatie (`POST /api/notificatie` met `{}`) verstuurt geen mail, maar laat zien of de route werkt: `400 Malformed request body` komt van de NMC zelf. Een fout van FSC heeft een `ERROR_CODE_…`, bijvoorbeeld `SERVICE_NOT_FOUND` (servicenaam of pad) of `ACCESS_TOKEN_*` (contract of grant).
- De transactie staat in het transactielog van de eigen controller, met hetzelfde transactie-ID als in de log van de Inway van de NMC.
- De controllers hebben geen inlog: wie de URL heeft, tekent contracten namens de peer. Publiceer ze alleen als het nodig is:

  ```bash
  zadctl service config set publish-on-web --target component --component <x>-fscctl --set tls=standard
  # weer weg
  zadctl service config clear publish-on-web --target component --component <x>-fscctl
  zadctl service unassign publish-on-web --component <x>-fscctl
  ```

### Valkuilen

- In fsc-fieldlab kwam het contract na het indienen niet bij de NMC aan. **Opnieuw accepteren** in de eigen controller verstuurt het opnieuw.
- De contract-bootstrap bleef `proposed` melden terwijl het contract al geldig was. Kijk naar de status in de controller.
- `zadctl logs` geeft maar een regel of tien, en de health-probe van de manager vult die.
- In fsc-fieldlab toont de controller van de NMC geen transacties: de operator van RINIS geeft de manager geen `txLogAPIAddress`. De Inway legt ze wel vast.
- Statusmeldingen lopen buiten FSC om, naar `TERUGMELDADRES` + `/events`. Zonder `TERUGMELDADRES` komen er geen.

## NMC testen

Onder `/nmc` staat een testsectie met zeven tabs. De tab [Use cases](#use-cases) voert een hele notificatie uit. Elke andere tab stuurt de aanroepen van een dienstverlener (of van NotifyNL of de Contactherstelservice) naar een gekozen NMC-omgeving en toont het verzoek, de status, de headers, de body, de duur en of de status klopt. De aanroepen komen uit de map `nmc` van de Bruno-collectie in moza-mock; waar die afwijkt van de OpenAPI-spec van de NMC, geldt de spec.

Wisselen van tab laadt de pagina niet opnieuw. Ingevulde velden, resultaten en de gekozen omgeving blijven staan, en een aanroep die nog loopt, maakt zijn werk af. Een `notificatieId`, `contactherstelId` of cursor uit de ene tab staat daarna ook in de velden van de andere tabs die ervan afhangen. Elke tab houdt zijn eigen adres, dus terug en vooruit in de browser wisselen ook van tab. `/nmc` toont de eerste tab.

Bij een andere omgeving blijft staan wat je zelf in een veld of body hebt getypt, zodat je hetzelfde verzoek naar meer omgevingen kunt sturen. Velden die je niet hebt gewijzigd, krijgen het voorbeeld met de onthouden waarden van de nieuwe omgeving. Resultaten verdwijnen, want die horen bij de vorige omgeving. Een waarde uit een antwoord overschrijft een gewijzigde body niet. Een gewijzigd formulier heeft een knop **Voorbeeld herstellen**, die het voorbeeld met de waarden van de gekozen omgeving terugzet. Na het herladen van de pagina staan de voorbeelden er weer.

De sectie staat uit zolang `NMC_TEST_URL_PATROON` en `NMC_TEST_OMGEVINGEN` geen van beide zijn gezet; de rest van de app werkt dan zoals altijd. Staat ze aan, dan:

- start de app alleen met `WACHTWOORD` en `TERUGMELDADRES`;
- neemt `POST /events` alleen leveringen aan met een geldige handtekening van de NMC (de JWT uit de spec, gecontroleerd met de JWKS van de omgevingen die te kiezen zijn). Een andere levering krijgt 401, of 503 als geen enkele JWKS op te halen is;
- schrijft de app elke aanroep en levering van de sectie als JSON-regel naar stdout, zonder de ingestelde geheimen en tokens. Van onbekende velden komt alleen de naam in het log. In vrije tekst, zoals `detail`, schermt de app e-mailadressen en nummers van 8 cijfers of meer af op patroon. Dat is geen garantie: een naam of een nummer in een andere vorm kan in het log blijven staan;
- verwijst een adres van de sectie met een slash aan het eind, zoals `/nmc/` of `/nmc/webhook/`, met 308 door naar hetzelfde adres zonder slash. Een querystring blijft behouden;
- verbieden `/nmc` en de pagina's eronder dat een andere site ze in een frame toont.

Ontvangen events staan in het geheugen (maximaal 500) en zijn weg na een herstart. De laatste cursor en de ids bewaart de browser per omgeving. De laatst verstuurde receipt (voor **Herhaling van delivered**) blijft alleen tot het herladen van de pagina, want die kan een e-mailadres bevatten.

| Variabele | Betekenis |
| --- | --- |
| `NMC_TEST_URL_PATROON` | Het adres van de NMC op ZAD, met `<deployment>` op de plek van de naam; zie [Latest en pull requests](#latest-en-pull-requests) |
| `NMC_TEST_VERBINDING`, `NMC_TEST_FSC` | De `verbinding` (standaard `direct`) en het JSON-object `fsc` voor alle omgevingen uit het patroon, met de waarden die hieronder bij `NMC_TEST_OMGEVINGEN` staan |
| `NMC_TEST_CALLBACK_TOKEN`, `NMC_TEST_CHS_CALLBACK_TOKEN`, `NMC_TEST_GRANT_HASH` | De callback-tokens van NotifyNL en de CHS en de grant-hash voor alle omgevingen uit het patroon. Een waarde met `_<ID>` gaat voor |
| `NMC_TEST_PROFIEL_URL` | Optioneel: het adres van de Profielservice voor alle omgevingen uit het patroon, zonder pad; zie [Use cases](#use-cases). Een eigen omgeving heeft daarvoor het veld `profielUrl` |
| `NMC_TEST_GITHUB_API` | Adres van de API van GitHub, standaard `https://api.github.com`. Voor een nagebootste GitHub bij het testen |
| `NMC_TEST_OMGEVINGEN` | JSON-lijst met omgevingen die je zelf toevoegt, bijvoorbeeld een lokale NMC; zie [Eigen omgevingen](#eigen-omgevingen) |
| `WACHTWOORD`, `GEBRUIKER` | De inlog van de app. `WACHTWOORD` is hier verplicht |
| `TERUGMELDADRES` | Het publieke adres van deze app. `TERUGMELDADRES` + `/events` moet letterlijk de webhook-URL bij de NMC zijn: het is de `aud` van de JWT |
| `NMC_TEST_CALLBACK_TOKEN_<ID>` | Het token van de NotifyNL-callback, gelijk aan `NOTIFY_CALLBACK_BEARER_TOKEN` van die omgeving |
| `NMC_TEST_CHS_CALLBACK_TOKEN_<ID>` | Optioneel: het token van de CHS-terugmelding, gelijk aan `nmc.chs.callback-bearer-token` van die omgeving; zie [Contactherstel](#contactherstel) |
| `NMC_TEST_GRANT_HASH_<ID>` | De grant-hash van het contract met de NMC, voor het token |
| `NMC_TEST_OUTWAY_GRANT_HASH_<ID>` | De grant-hash voor de outway, als die een eigen contract heeft. Standaard `NMC_TEST_GRANT_HASH_<ID>` |
| `NMC_TEST_FSC_CERT`, `NMC_TEST_FSC_KEY` | Het group-certificaat van de outway en de sleutel, voor mTLS met de manager en de inway: de PEM zelf of het pad naar een bestand |
| `NMC_TEST_FSC_CA` | De group-CA waarmee de manager en de inway zijn ondertekend: de PEM zelf of het pad naar een bestand |
| `NODE_EXTRA_CA_CERTS` | Pad naar de internal-CA van de outway, als die een eigen CA heeft |

`<ID>` is het `id` van de omgeving in hoofdletters, met `_` in plaats van `-`: `pr-135` wordt `PR_135`.

Bewaar certificaat- en sleutelbestanden bij voorkeur buiten de map van de app. `.gitignore` en `.dockerignore` sluiten alleen `.env`, `*.pem` en `*.key` uit.

### Use cases

De tab Use cases voert met één klik een hele notificatie uit en toont van elke stap de stand, de duur en de verzoeken en antwoorden. De run staat in een diagram met een baan per partij (Mock Dienstverlener, Profielservice, NMC, NotifyNL) en blokken voor de statussen van de notificatie. Het diagram volgt de stap waar de run is en toont aan het einde de hele route. Een klik op een blok opent het verzoek en antwoord van die stap. Onder het diagram staan dezelfde stappen als lijst. **Een run kan een echte e-mail versturen; het adres moet op de gastenlijst van NotifyNL staan.**

Je kunt het diagram ook zelf bewegen en zoomen:

- Muis: slepen beweegt, Ctrl of Cmd met het scrolwiel zoomt. Het scrolwiel alleen scrolt de pagina.
- Trackpad en aanraakscherm: knijpen zoomt. Op een aanraakscherm beweeg je het diagram met twee vingers; met één vinger scrol je de pagina.
- Toetsen, met de focus op het diagram: de pijltjes bewegen, `+` en `-` zoomen en `0` toont het hele diagram.
- Knoppen: Inzoomen, Uitzoomen en Toon het hele diagram.
- De schakelaar "Volg de run in het diagram" staat boven de run, ook als er geen run is, en staat standaard aan. Bewegen, zoomen of het hele diagram tonen zet hem uit; aanzetten brengt je terug bij de huidige stap. Een nieuwe run begint weer met volgen, behalve als je de schakelaar zelf hebt uitgezet.

| Use case | Stappen |
| --- | --- |
| Decentrale notificatie | De feed lezen tot het einde, versturen, de status volgen en de laatst gelezen cursor bevestigen |
| Centrale notificatie | Het e-mailadres toevoegen aan de partij in de Profielservice, controleren of de partij het heeft, de stappen van decentraal, en het adres weer verwijderen |

- De run is geslaagd als de status `bezorgd` is gezien en alle stappen zijn gelukt. Anders noemt de uitslag de stap, de laatste status en de reden. Is er binnen de wachttijd (standaard 5 minuten) geen eindstatus, dan staat dat er apart.
- Na een mislukte stap of na stoppen volgt alleen nog het verwijderen van het adres. Dat gebeurt alleen als de run het adres zelf toevoegde.
- Er loopt één run tegelijk, in de browser. Wisselen van tab kan gewoon. Wie de pagina sluit of herlaadt, breekt de run af; een toegevoegd adres blijft dan bij de partij staan. De browser waarschuwt daarvoor.
- Het adres van de Profielservice is `NMC_TEST_PROFIEL_URL` voor de omgevingen uit het patroon, of `profielUrl` bij een eigen omgeving. Het moet dezelfde Profielservice zijn als die van de NMC-omgeving. De app roept haar rechtstreeks aan, zonder FSC.
- Zonder dat adres slaat de centrale use case de stappen met de Profielservice over. Vul dan een partij in die al een e-mailadres heeft.

Een use case erbij is een definitie erbij in `nmc/usecases.ts`. Het veld `bij` van een stap zegt in welke baan van het diagram die staat.

### Contactherstel

De tab Contactherstel (`/nmc/contactherstel`) test contactherstel via de Contactherstelservice (CHS). De bodies en statussen komen uit `contactherstel-openapi.json` en `chs-callback-openapi.yaml` van de NMC; er zijn geen Bruno-verzoeken voor.

**De tab werkt alleen tegen een NMC met de CHS-koppeling.** Die staat nog niet op `main` van de NMC; vandaag is dat de preview van NMC pull request 195, te kiezen in de keuzelijst met omgevingen. Een NMC zonder ingestelde CHS antwoordt op starten 501.

| Aanroep | Wat |
| --- | --- |
| Contactherstel starten | `POST /contactherstellen` voor de laatst verstuurde notificatie. Het `contactherstelId` uit het antwoord staat daarna ingevuld bij de andere aanroepen |
| Starten voor een partij zonder profiel | De CHS kent de partij niet; de NMC antwoordt 400 |
| Status opvragen, Afronden, Intrekken | `GET` en `PATCH /contactherstellen/{contactherstelId}` |
| CHS-terugmelding zonder token en met token | `POST /chs-callback`, zonder token 401 |

- Starten, opvragen, afronden en intrekken gaan langs de `verbinding` van de omgeving, net als de tab Notificaties. De terugmelding gaat altijd rechtstreeks, zoals de CHS zelf.
- De NMC verwerkt opvragen, afronden, intrekken en de terugmelding nog niet en antwoordt daar 501. Dan tellen 501 en de status uit het contract allebei als verwacht, en de pagina zegt dat de NMC de aanroep nog niet verwerkt.
- Het token van de CHS vult de server in; het komt niet op de pagina en niet in het log. Zonder `NMC_TEST_CHS_CALLBACK_TOKEN_<ID>` (of `NMC_TEST_CHS_CALLBACK_TOKEN` bij het patroon) start de app gewoon, en staat bij de terugmelding met token op de tab wat er ontbreekt.
- Het log toont `identificatieNummer` en `emailAdres` niet, wel het `contactherstelId`.

### Latest en pull requests

```bash
NMC_TEST_URL_PATROON='https://nmcapi-<deployment>-nd-j7s.rig.prd1.gn2.quattro.rijksapps.nl'
```

Met het patroon staan in de keuzelijst eerst `latest` en dan de open pull requests van `MinBZK/moza-notificatiemanagementcomponent`, met nummer en titel en zonder die van bots. Voor `<deployment>` vult de server alleen `latest` of `pr-<nummer>` in; andere adressen neemt de sectie niet aan.

- De server haalt de lijst zonder token op bij de openbare API van GitHub en bewaart hem vijf minuten. **Lijst verversen** controleert de previews meteen en vraagt GitHub hooguit eens per minuut om een nieuwe lijst.
- Een pull request is alleen te kiezen als zijn preview 200 geeft op `/q/health/ready`.
- Is GitHub niet bereikbaar, dan blijven `latest` en de laatst bekende lijst werken en staat dat op de pagina. De lijst staat in het geheugen: na een herstart zonder GitHub is er alleen `latest`.
- Met `inway` of `outway` bepaalt het contract welke NMC antwoordt. Daarvoor is per omgeving een eigen `NMC_TEST_GRANT_HASH_<ID>` nodig; `NMC_TEST_GRANT_HASH` geldt alleen voor het token en `direct-met-token`.
- De callback-tokens en het FSC-token gaan mee naar de gekozen preview, en de code van die pull request kan ze lezen. Gebruik in de gedeelde variabelen daarom alleen testwaarden.
- Een preview erft de sleutel voor de webhook van `latest`. Bij een event staat daarom de omgeving waar de sectie de notificatie heen stuurde. Van een notificatie die de sectie niet zelf verstuurde (of van vóór een herstart) staan alle omgevingen met die sleutel erbij.

### Eigen omgevingen

Omgevingen uit `NMC_TEST_OMGEVINGEN` staan onder die uit het patroon. Bij hetzelfde `id` gaat de eigen omgeving voor.

```json
[
  { "id": "stable", "naam": "ZAD stable", "nmcUrl": "https://nmcapi-stable-nd-j7s.rig.prd1.gn2.quattro.rijksapps.nl", "profielUrl": "https://<profielservice>" },
  {
    "id": "pr-135",
    "naam": "ZAD, PR 135",
    "nmcUrl": "https://nmcapi-pr-135-nd-j7s.rig.prd1.gn2.quattro.rijksapps.nl",
    "verbinding": "direct-met-token",
    "fsc": {
      "managerUrl": "https://<manager van de aanbieder>:443",
      "inwayUrl": "https://<inway van de aanbieder>:443",
      "outwayUrl": "https://<eigen outway>:8443",
      "outwayOin": "<OIN van de eigen peer>"
    }
  }
]
```

`verbinding` bepaalt hoe de tabs Notificaties, Wijzigingen en Webhook en de aanroepen van de dienstverlener op de tab Contactherstel bij de NMC komen, en ook hoe de app de JWKS voor `/events` ophaalt:

| Waarde | Wat |
| --- | --- |
| `direct` (standaard) | Rechtstreeks, zonder token. Werkt alleen als de NMC draait met `NMC_FSC_INGESCHAKELD=false`; anders is het antwoord 401 |
| `direct-met-token` | Rechtstreeks, met een token van de manager in `Fsc-Authorization`. Voor een preview die zelf niet op een inway staat |
| `inway` | Via de inway, met een token van de manager |
| `outway` | Via de eigen outway, met alleen de grant-hash |

Ontbreekt een adres, het OIN of een grant-hash die de gekozen `verbinding` nodig heeft, dan start de app niet; de melding noemt wat er ontbreekt. Bij een pull request uit de lijst blijkt dat pas bij de aanroep: die krijgt 409 met dezelfde uitleg. Ontbreken het certificaat en de sleutel allebei, of de group-CA, dan start de app wel, maar kunnen de aanroepen naar de manager en de inway mislukken.

De tab FSC gebruikt altijd de manager, de inway en de outway uit `fsc`. De tab NotifyNL-callback gaat altijd rechtstreeks, zoals NotifyNL zelf. Op de tab Contactherstel volgen starten, opvragen, afronden en intrekken de `verbinding`; de CHS-terugmelding gaat altijd rechtstreeks.

Lokaal proberen, met een NMC op poort 8081:

```bash
WACHTWOORD=lokaal TERUGMELDADRES=http://localhost:3000 \
  NMC_TEST_OMGEVINGEN='[{"id":"lokaal","naam":"Lokaal","nmcUrl":"http://localhost:8081"}]' npm run dev
```

### Handmatige stappen op ZAD

De testsectie draait in een eigen deployment, los van de demo. `deploy.yml` rolt alleen `main` uit naar de demo.

De workflow `nmc-test.yml` bouwt het image (tag `nmc-test-<commit>`, nooit `latest` of `main-…`) en rolt het uit naar deployment `nmc-test` in ZAD-project `funda-xeq`, met de component `frontend` van de demo. Zo werken ook de PR-previews van de NMC: ZAD draait in een deployment alleen componenten die al in het project staan. De eerste uitrol maakt de deployment aan. Hij draait bij een pull request met het label `nmc-test`, bij het toevoegen van het label en bij elke push daarna, en met de hand via **Run workflow** op een branch. Er is één deployment: de laatst uitgerolde branch staat erop, want het webhookadres bij de NMC hoort vast te blijven. De uitrol slaagt pas als de app op `/api/nmc-test/configuratie` met 401 antwoordt, dus met de inlog aan. Hij gebruikt het secret `ZAD_API_KEY` van `deploy.yml`.

Eenmalig:

1. Maak het label `nmc-test` aan in de repository en zet het op de pull request. De eerste uitrol maakt de deployment aan en faalt op de health-check: zonder `NMC_TEST_URL_PATROON` staat de testsectie uit en antwoordt de app 404.
2. Zet in ZAD de variabelen hierboven op de deployment `nmc-test`, in elk geval `WACHTWOORD`, `TERUGMELDADRES` (het adres van die deployment) en `NMC_TEST_URL_PATROON`. Zet ze niet op de component `frontend`: daar zouden ze ook de demo raken. Zet een waarde met `$` (een grant-hash) tussen enkele aanhalingstekens. Voeg certificaten en sleutels toe als bijlage en verwijs er met het pad naar.
3. Draai de workflow opnieuw.
4. Laat beheer van de NMC per omgeving de webhook-URL van de dienstverlener zetten op `TERUGMELDADRES` + `/events` (kolom `webhook_url` van de tabel `dienstverlener`).
5. Een nieuwe preview van de NMC komt met `NMC_TEST_URL_PATROON` vanzelf in de lijst; herstarten is niet nodig. Alleen voor `inway` en `outway` zet je eerst zijn eigen grant-hash en herstart je de deployment.

### Handmatige stappen in FSC

1. Zorg voor een eigen peer met een outway; zie [Hoe de peers zijn opgezet](#hoe-de-peers-zijn-opgezet).
2. Dien een ServiceConnection-contract in voor de dienst van de NMC, met de thumbprint van het certificaat van de outway, en laat de aanbieder het accepteren.
3. Zet de grant-hash van dat contract in `NMC_TEST_GRANT_HASH_<ID>`.
4. Zet het group-certificaat van de outway, de sleutel en de group-CA in `NMC_TEST_FSC_CERT`, `NMC_TEST_FSC_KEY` en `NMC_TEST_FSC_CA`. Het token is aan dat certificaat gebonden.
5. Sta verkeer van de component naar de outway toe met `cross-domain-access`, en zet de internal-CA van de outway in `NODE_EXTRA_CA_CERTS`.
6. Laat beheer van de NMC het OIN van de peer in het register van dienstverleners zetten; anders antwoordt de NMC 403.

## Uitrollen op ZAD

Bij elke wijziging op `main` bouwt GitHub Actions (`.github/workflows/deploy.yml`) een container-image (`ghcr.io/minbzk/moza-dienstverlener`) en rolt het uit naar ZAD met [`RijksICTGilde/zad-actions`](https://github.com/RijksICTGilde/zad-actions), zoals bij moza-mock. Bij een pull request controleert `.github/workflows/controle.yml` de app en bouwt het image zonder het te publiceren.

Het uitrollen gebeurt pas als ZAD is ingericht. Daarvoor is nodig:

1. In ZAD Operations Manager: een project, een deployment en een component voor deze app. De container luistert op poort 8080.
2. In deze repository (Settings → Secrets and variables → Actions): het secret `ZAD_API_KEY` en de variabele `ZAD_PROJECT_ID`. Optioneel `ZAD_DEPLOYMENT` (standaard `dev`) en `ZAD_COMPONENT` (standaard `moza-dienstverlener`).
3. Op de component in ZAD de omgevingsvariabelen: in elk geval `WACHTWOORD` (zonder inlog kan iedereen met het adres berichten plaatsen en notificaties laten versturen), de adressen van de diensten (`MAGAZIJN_URL`, `BLD_MAGAZIJN_URL`, `NMC_URL`) en `TERUGMELDADRES` met het eigen adres op ZAD, zodat de NMC statusmeldingen kan sturen.

Instellingen die je op de pagina Instellingen bewaart, gaan op ZAD verloren bij een nieuwe uitrol; de omgevingsvariabelen zijn daar leidend.

Zelf een image bouwen en draaien: `docker build -t moza-dienstverlener .` en `docker run -p 8080:8080 -e WACHTWOORD=... moza-dienstverlener`.

## PDF's

De app maakt twee soorten PDF's met `pdf-lib`: een testbijlage (`bijlage.ts`) en de fieldlab-beschikking (`beschikking.ts`). Elk is een kopie van een sjabloon in `testdata/` met de gegevens erin. Het sjabloon is afgedrukt uit een HTML-pagina in `testdata/` die zelf meet waar de gegevens moeten komen en dat in de titel van de PDF zet. De tekst wordt getekend in de vormen van RijksSans; dezelfde tekst staat er onzichtbaar onder, zodat je hem kunt selecteren en zoeken.

Sjabloon opnieuw maken: start de app (`npm run dev`) en druk `http://127.0.0.1:3000/testdata/beschikking.html` (of `testbijlage.html`) af op A4 zonder marges, in een venster dat even breed is als A4.

## Opbouw

- `server.ts`: stuurt de aanroepen door (een browser mag de diensten niet zelf aanroepen), maakt de PDF's, ontvangt statusmeldingen en houdt het logboek bij. In ontwikkelmodus draait Vite in dezelfde server.
- `public/presentatie/index.html`: de presentatie, één bestand waarin alles zit (ook afbeeldingen en het designsysteem).
- De pagina's van de app zijn gebouwd met [`@nldd/design-system`](https://github.com/NederlandseDigitaleDienst/design-system), lokaal geïnstalleerd: tijdens gebruik wordt niets van internet geladen.
- `nmc/`: de testsectie voor de NMC. De tabs en aanroepen staan in `nmc/aanroepen.ts`; een tab of aanroep erbij is daar een regel erbij. De use cases staan in `nmc/usecases.ts`; `nmc/run.ts` voert ze uit en houdt de stand bij, los van het scherm (`src/usecases.ts`). `nmc/diagram.ts` leidt het diagram af uit de use case en de stand van de run; `src/diagram.ts` tekent het. `nmc/zicht.ts` berekent welk deel in beeld is en hoe groot; `src/diagram-bediening.ts` verwerkt muis, trackpad, aanraking en toetsen. Het scherm is `nmc.html` met `src/nmc.ts`; `src/nmc.css` geeft alleen deze pagina's de stijl van mijnoverheidzakelijk.nl, met Mock Dienstverlener als naam.
- Controleren: `npm run build` (typecontrole), `npm run lint` (`nldd lint`) en `npm test` (heeft `openssl` nodig).
