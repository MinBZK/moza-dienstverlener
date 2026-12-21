// De tabs en aanroepen van de NMC-testsectie. Scherm en server werken allebei op deze lijst: een
// tab of aanroep erbij is hier een regel erbij. Bron: de map nmc van de Bruno-collectie in
// moza-mock, met de paden en velden van de OpenAPI-spec van de NMC waar die twee verschillen.

export type Tab = { id: string; titel: string; uitleg: string };

// Waarden die het scherm per omgeving onthoudt en in vervolgaanroepen invult.
export type WaardeNaam = 'notificatieId' | 'cursor' | 'beginCursor' | 'notifyId' | 'pogingId' | 'receipt' | 'contactherstelId';
export type Waarden = Partial<Record<WaardeNaam, string>>;

// dienstverlener: zoals de omgeving is ingesteld; notifynl: rechtstreeks, zoals NotifyNL;
// mock: het eigen /events van deze app; profielservice: rechtstreeks naar de Profielservice;
// chs: rechtstreeks, zoals de Contactherstelservice.
export type Route = 'dienstverlener' | 'notifynl' | 'chs' | 'profielservice' | 'inway' | 'outway' | 'manager' | 'mock';

export type Aanroep = {
  id: string;
  tab: string;
  titel: string;
  uitleg: string;
  methode: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  // Een {naam} in het pad is een UUID die bij de aanroep meekomt.
  pad: string;
  route: Route;
  verwacht: number;
  contentType?: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  body?: string;
  // Velden boven de body die de sjabloon vullen, met hun label.
  invulvelden?: Partial<Record<WaardeNaam, string>>;
  // Stuur de bewaarde receipt als die er is, in plaats van het sjabloon.
  herhaaltReceipt?: boolean;
  metCallbackToken?: boolean;
  metChsToken?: boolean;
  // De NMC antwoordt hier voorlopig 501; dat telt ook als verwacht.
  nogNietVerwerkt?: boolean;
  onthoudt?: WaardeNaam[];
};

export const zoalsVerwacht = (aanroep: Aanroep, status: number | undefined): boolean =>
  status === aanroep.verwacht || (Boolean(aanroep.nogNietVerwerkt) && status === 501);

export const tabs: Tab[] = [
  { id: 'notificaties', titel: 'Notificaties', uitleg: 'Neem centraal of decentraal een notificatie aan. Deze aanroepen kunnen een echte e-mail versturen.' },
  { id: 'wijzigingen', titel: 'Wijzigingen', uitleg: 'Lees de statusovergangen met een cursor en bevestig tot waar ze verwerkt zijn.' },
  { id: 'webhook', titel: 'Webhook', uitleg: 'De CloudEvents die de NMC op /events van deze mock aflevert, en de sleutels waarmee de mock de handtekening controleert.' },
  { id: 'notifynl-callback', titel: 'NotifyNL-callback', uitleg: 'Speel NotifyNL na en meld de bezorgstatus van een verzendpoging.' },
  { id: 'fsc', titel: 'FSC', uitleg: 'Haal een toegangstoken op en verstuur een notificatie via de inway of de outway. Deze aanroepen kunnen een echte e-mail versturen.' },
  { id: 'contactherstel', titel: 'Contactherstel', uitleg: 'Start als dienstverlener contactherstel via de Contactherstelservice (CHS), volg en beëindig het, en speel de terugmelding van de CHS na. Werkt alleen tegen een NMC met de CHS-koppeling.' },
  { id: 'use-cases', titel: 'Use cases', uitleg: 'Voer met één klik een hele notificatie uit, van versturen tot bezorgd, en volg elke stap. Een run kan een echte e-mail versturen; het adres moet op de gastenlijst van NotifyNL staan.' },
];

const api = '/api/nmc/v1';
const json = (waarde: unknown) => JSON.stringify(waarde, null, 2);

const decentraleNotificatie = (voornaam: string) =>
  json({ emailAdres: 'donald@testbv.nl', berichtType: 'Demo template', berichtgegevens: { voornaam } });

const receipt = (status: string) =>
  json({
    id: '{{notifyId}}',
    reference: '{{pogingId}}',
    to: 'ontvanger@example.invalid',
    status,
    notification_type: 'email',
    created_at: '{{nu}}',
    sent_at: '{{nu}}',
    completed_at: '{{nu}}',
  });

const pogingVelden = { notifyId: 'Notify-id van de poging (notify_id)', pogingId: 'Id van de poging (poging_id)' };

// De server vult de grant-hash en het OIN in, en bewaart alleen het token van deze ongewijzigde body.
export const fscTokenBody = 'grant_type=client_credentials&scope={{grantHash}}&client_id={{outwayOin}}';

const voorbeeldNotificatie = '0f9e8d7c-6b5a-4c3d-8e1f-2a3b4c5d6e7f';

const contactherstelStart = (identificatieType: string, identificatieNummer: string, emailAdres: string) =>
  json({ identificatieType, identificatieNummer, emailAdres, notificatieId: '{{notificatieId}}', berichtsoort: 'kennisgeving', notificatieStatus: 'niet-bezorgbaar' });

const contactherstelVeld = { contactherstelId: 'Contactherstel-id' };

export const aanroepen: Aanroep[] = [
  {
    id: 'centraal', tab: 'notificaties', titel: 'Centrale notificatie versturen',
    uitleg: 'De NMC zoekt het e-mailadres op bij de Profieldienst.',
    methode: 'POST', pad: `${api}/centraal/notificaties`, route: 'dienstverlener', verwacht: 202,
    body: json({ identificatieType: 'KVK', identificatieNummer: '68750110', berichtType: 'Demo template', berichtgegevens: { naam: 'Test BV Donald' } }),
    onthoudt: ['notificatieId'],
  },
  {
    id: 'decentraal', tab: 'notificaties', titel: 'Decentrale notificatie versturen',
    uitleg: 'De dienstverlener geeft het e-mailadres zelf mee. NotifyNL bezorgt alleen op adressen van de gastenlijst.',
    methode: 'POST', pad: `${api}/decentraal/notificaties`, route: 'dienstverlener', verwacht: 202,
    body: decentraleNotificatie('Donald'), onthoudt: ['notificatieId'],
  },
  {
    id: 'centraal-onbekend', tab: 'notificaties', titel: 'Centrale notificatie aan een onbekende partij',
    uitleg: 'De NMC neemt de notificatie aan. Daarna eindigt ze in niet-bezorgbaar, met reden geen-contactgegevens; dat staat bij Wijzigingen.',
    methode: 'POST', pad: `${api}/centraal/notificaties`, route: 'dienstverlener', verwacht: 202,
    body: json({ identificatieType: 'BSN', identificatieNummer: '999996915', berichtType: 'Demo template' }),
    onthoudt: ['notificatieId'],
  },
  {
    id: 'wijzigingen-begin', tab: 'wijzigingen', titel: 'Lezen vanaf het begin',
    uitleg: 'Zonder cursor begint de pagina bij het oudste event. De cursor uit het antwoord wordt onthouden.',
    methode: 'GET', pad: `${api}/notificaties/events`, route: 'dienstverlener', verwacht: 200,
    query: { limiet: '500' }, onthoudt: ['cursor', 'beginCursor'],
  },
  {
    id: 'wijzigingen-vervolg', tab: 'wijzigingen', titel: 'Lezen vanaf een cursor',
    uitleg: 'De laatste cursor staat ingevuld. Herhaal de aanroep tot de pagina leeg blijft; de NMC werkt een nieuwe notificatie binnen enkele seconden bij.',
    methode: 'GET', pad: `${api}/notificaties/events`, route: 'dienstverlener', verwacht: 200,
    query: { cursor: '{{cursor}}', limiet: '100' }, onthoudt: ['cursor'],
  },
  {
    id: 'bevestiging', tab: 'wijzigingen', titel: 'Laatste cursor bevestigen',
    uitleg: 'Legt vast tot waar de events verwerkt zijn. Lezen vanaf dezelfde cursor geeft daarna nog steeds dezelfde events.',
    methode: 'PUT', pad: `${api}/notificaties/events/bevestiging`, route: 'dienstverlener', verwacht: 204,
    body: json({ cursor: '{{cursor}}' }),
  },
  {
    id: 'bevestiging-oud', tab: 'wijzigingen', titel: 'Oudere cursor bevestigen',
    uitleg: 'De cursor van de laatste lezing vanaf het begin. De NMC antwoordt 204 en laat de bewaarde bevestiging staan.',
    methode: 'PUT', pad: `${api}/notificaties/events/bevestiging`, route: 'dienstverlener', verwacht: 204,
    body: json({ cursor: '{{beginCursor}}' }),
  },
  {
    id: 'cursor-ongeldig', tab: 'wijzigingen', titel: 'Ongeldige cursor',
    uitleg: 'De cursor is niet te ontleden.',
    methode: 'GET', pad: `${api}/notificaties/events`, route: 'dienstverlener', verwacht: 400, query: { cursor: 'onzin' },
  },
  {
    id: 'cursor-vervallen', tab: 'wijzigingen', titel: 'Vervallen cursor',
    uitleg: 'Een goed gevormde cursor uit cluster-epoch 999 (999:1:1 in base64url).',
    methode: 'GET', pad: `${api}/notificaties/events`, route: 'dienstverlener', verwacht: 410, query: { cursor: 'OTk5OjE6MQ' },
  },
  {
    id: 'jwks', tab: 'webhook', titel: 'JWKS ophalen',
    uitleg: 'De publieke sleutels waarmee de NMC de JWT op een levering ondertekent.',
    methode: 'GET', pad: `${api}/.well-known/jwks.json`, route: 'dienstverlener', verwacht: 200,
  },
  {
    id: 'webhook-ongeldig', tab: 'webhook', titel: 'Levering met een ongeldige handtekening',
    uitleg: 'Stuurt een batch naar /events van deze mock zelf. De mock hoort hem te weigeren, en de events komen niet in de lijst.',
    methode: 'POST', pad: '/events', route: 'mock', verwacht: 401,
    contentType: 'application/cloudevents-batch+json',
    headers: { 'Nmc-Cursor': 'MTo0MjoxMDQy', Authorization: 'Bearer eyJhbGciOiJSUzI1NiIsImtpZCI6InZvb3JiZWVsZCJ9.e30.ongeldig' },
    body: json([{
      specversion: '1.0',
      id: 'f4c3c0a2-6d7e-4b1a-9c3e-2f1d0b8a7e65',
      type: 'nl.mijnoverheidzakelijk.nmc.notificatie.status.bezorgd',
      source: 'urn:nld:oin:00000001823288444000:systeem:nmc',
      subject: voorbeeldNotificatie,
      time: '2026-10-05T10:00:00Z',
      datacontenttype: 'application/json',
      sequence: '0000000000000000003',
      data: { vorigeStatus: 'verzonden', nieuweStatus: 'bezorgd', versie: 3 },
    }]),
  },
  {
    id: 'callback-zonder-token', tab: 'notifynl-callback', titel: 'Callback zonder token',
    uitleg: 'Zonder bearer token weigert de NMC de receipt.',
    methode: 'POST', pad: `${api}/notifynl-callback`, route: 'notifynl', verwacht: 401,
    body: json({
      id: '00000000-0000-4000-8000-000000000000',
      reference: '00000000-0000-4000-8000-000000000000',
      status: 'delivered',
      notification_type: 'email',
    }),
  },
  {
    id: 'callback-delivered', tab: 'notifynl-callback', titel: 'Bezorgd (delivered)',
    uitleg: 'Voor een poging van een notificatie die op verzonden staat. De notificatie gaat daarna naar bezorgd.',
    methode: 'POST', pad: `${api}/notifynl-callback`, route: 'notifynl', verwacht: 204, metCallbackToken: true,
    body: receipt('delivered'), invulvelden: pogingVelden, onthoudt: ['receipt'],
  },
  {
    id: 'callback-herhaling', tab: 'notifynl-callback', titel: 'Herhaling van delivered',
    uitleg: 'Stuurt exact dezelfde receipt als de laatste bij Bezorgd. De NMC antwoordt 204 en maakt geen nieuw event.',
    methode: 'POST', pad: `${api}/notifynl-callback`, route: 'notifynl', verwacht: 204, metCallbackToken: true,
    body: receipt('delivered'), herhaaltReceipt: true,
  },
  {
    id: 'callback-permanent-failure', tab: 'notifynl-callback', titel: 'Niet bezorgbaar (permanent-failure)',
    uitleg: 'Vul de poging van een andere notificatie in: wat al bezorgd is, blijft bezorgd. De notificatie gaat naar niet-bezorgbaar, met reden onbereikbaar.',
    methode: 'POST', pad: `${api}/notifynl-callback`, route: 'notifynl', verwacht: 204, metCallbackToken: true,
    body: receipt('permanent-failure'), invulvelden: pogingVelden,
  },
  {
    id: 'fsc-token', tab: 'fsc', titel: 'Token ophalen',
    uitleg: 'Vraagt de manager om een toegangstoken met het certificaat van de outway. De server vult de grant-hash en het OIN in en houdt het token bij zich.',
    methode: 'POST', pad: '/v1/token', route: 'manager', verwacht: 200,
    contentType: 'application/x-www-form-urlencoded',
    body: fscTokenBody,
  },
  {
    id: 'fsc-inway', tab: 'fsc', titel: 'Decentrale notificatie via de inway',
    uitleg: 'De mock legt zelf de mTLS-verbinding met de inway en stuurt het token mee. Is er geen geldig token, dan haalt de server eerst een nieuw.',
    methode: 'POST', pad: `${api}/decentraal/notificaties`, route: 'inway', verwacht: 202,
    body: decentraleNotificatie('Test BV Donald'), onthoudt: ['notificatieId'],
  },
  {
    id: 'fsc-outway', tab: 'fsc', titel: 'Decentrale notificatie via de outway',
    uitleg: 'De mock stuurt alleen de grant-hash mee; de outway regelt het token en de verbinding met de inway.',
    methode: 'POST', pad: `${api}/decentraal/notificaties`, route: 'outway', verwacht: 202,
    body: decentraleNotificatie('Test BV Donald'), onthoudt: ['notificatieId'],
  },
  // Bron: contactherstel-openapi.json en chs-callback-openapi.yaml van de NMC; er zijn geen Bruno-verzoeken voor.
  {
    id: 'contactherstel-starten', tab: 'contactherstel', titel: 'Contactherstel starten',
    uitleg: 'De NMC zet de aanvraag door naar de CHS. Alleen voor een notificatie die deze dienstverlener zelf verstuurde; de laatst verstuurde notificatie is ingevuld. Het contactherstel-id uit het antwoord wordt onthouden.',
    methode: 'POST', pad: `${api}/contactherstellen`, route: 'dienstverlener', verwacht: 202,
    body: contactherstelStart('KVK', '68750110', 'donald@testbv.nl'), onthoudt: ['contactherstelId'],
  },
  {
    id: 'contactherstel-zonder-profiel', tab: 'contactherstel', titel: 'Starten voor een partij zonder profiel',
    uitleg: 'De CHS kent geen profiel voor deze partij en antwoordt 404; de NMC maakt daar 400 van.',
    methode: 'POST', pad: `${api}/contactherstellen`, route: 'dienstverlener', verwacht: 400,
    body: contactherstelStart('BSN', '999996915', 'starten-niet-gevonden@example.nl'),
  },
  {
    id: 'contactherstel-opvragen', tab: 'contactherstel', titel: 'Status opvragen',
    uitleg: 'Vraagt de status van het contactherstel op.', methode: 'GET', pad: `${api}/contactherstellen/{contactherstelId}`, route: 'dienstverlener', verwacht: 200,
    invulvelden: contactherstelVeld, nogNietVerwerkt: true,
  },
  {
    id: 'contactherstel-afronden', tab: 'contactherstel', titel: 'Afronden',
    uitleg: 'Meldt dat het contact hersteld is.',
    methode: 'PATCH', pad: `${api}/contactherstellen/{contactherstelId}`, route: 'dienstverlener', verwacht: 200,
    body: json({ status: 'afgerond' }), invulvelden: contactherstelVeld, nogNietVerwerkt: true,
  },
  {
    id: 'contactherstel-intrekken', tab: 'contactherstel', titel: 'Intrekken',
    uitleg: 'Meldt dat contactherstel niet meer nodig is.',
    methode: 'PATCH', pad: `${api}/contactherstellen/{contactherstelId}`, route: 'dienstverlener', verwacht: 200,
    body: json({ status: 'ingetrokken' }), invulvelden: contactherstelVeld, nogNietVerwerkt: true,
  },
  {
    id: 'chs-callback-zonder-token', tab: 'contactherstel', titel: 'CHS-terugmelding zonder token',
    uitleg: 'Speelt de CHS na, rechtstreeks naar de NMC. Zonder bearer token weigert de NMC de terugmelding.',
    methode: 'POST', pad: `${api}/chs-callback`, route: 'chs', verwacht: 401,
    body: json({ contactherstelId: '00000000-0000-4000-8000-000000000000', status: 'afgeleverd' }),
  },
  {
    id: 'chs-callback', tab: 'contactherstel', titel: 'CHS-terugmelding',
    uitleg: 'Speelt de CHS na en meldt de nieuwe status van het contactherstel, met het token van de CHS. De server vult het token in.',
    methode: 'POST', pad: `${api}/chs-callback`, route: 'chs', verwacht: 204, metChsToken: true,
    body: json({ contactherstelId: '{{contactherstelId}}', status: 'afgeleverd' }), invulvelden: contactherstelVeld, nogNietVerwerkt: true,
  },
];

const profielApi = '/api/profielservice/v1';

// Aanroepen die alleen een use case doet; ze hebben geen eigen formulier. Bron: de OpenAPI-spec van
// de Profielservice.
export const useCaseAanroepen: Aanroep[] = [
  {
    id: 'contactgegeven-toevoegen', tab: 'use-cases', titel: 'Contactgegeven toevoegen',
    uitleg: 'Voegt het e-mailadres toe aan de partij. Een adres dat de partij al heeft, geeft 409.',
    methode: 'POST', pad: `${profielApi}/contactgegeven`, route: 'profielservice', verwacht: 201, body: '',
  },
  {
    id: 'partij-opvragen', tab: 'use-cases', titel: 'Partij opvragen',
    uitleg: 'Haalt het profiel van de partij op.',
    methode: 'POST', pad: `${profielApi}/partij`, route: 'profielservice', verwacht: 200, body: '',
  },
  {
    id: 'contactgegeven-verwijderen', tab: 'use-cases', titel: 'Contactgegeven verwijderen',
    uitleg: 'Haalt het e-mailadres weer weg bij de partij.',
    methode: 'DELETE', pad: `${profielApi}/contactgegeven/{contactgegevenId}`, route: 'profielservice', verwacht: 204, body: '',
  },
];
