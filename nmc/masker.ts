// Schermt persoonsgegevens en geheimen af, voor het log en voor antwoorden die naar de browser gaan.

const afgeschermd = '•••';

// Alleen velden die hier staan komen leesbaar in het log; van elk ander veld alleen de naam.
const leesbareVelden = new Set([
  'identificatieType', 'berichtType', 'notificatieId', 'cursor', 'events',
  'specversion', 'id', 'type', 'source', 'subject', 'time', 'datacontenttype', 'sequence', 'sequencetype',
  'data', 'vorigeStatus', 'nieuweStatus', 'reden', 'versie',
  'reference', 'status', 'notification_type', 'created_at', 'sent_at', 'completed_at',
  'title', 'detail', 'instance', 'violations', 'field', 'in', 'message',
  'keys', 'kty', 'use', 'alg', 'kid', 'token_type', 'expires_in', 'grant_type', 'code', 'error',
  'contactherstelId', 'alLopend', 'berichtsoort', 'notificatieStatus',
]);

// UUID's, datums en tijden: die lijken op een nummer in groepen, maar blijven leesbaar.
const leesbaarPatroon = new RegExp(
  '((?<![0-9a-z])[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![0-9a-z])'
  + '|(?<!\\d)(?:19|20)\\d\\d-[01]\\d-[0-3]\\d(?:[T ]\\d\\d:\\d\\d(?::\\d\\d(?:\\.\\d{1,9})?)?(?:Z|[+-]\\d\\d:?\\d\\d)?)?(?!\\d))',
  'i',
);

// Cijfers, eventueel in groepen en vast aan een woord. Een groep heeft ten hoogste 15 cijfers: een
// sequence van een event is langer. Letters en cijfers door elkaar (een cursor) tellen niet mee.
const nummerPatroon = /(?<![a-z0-9])([a-z]*)(\d{1,15}(?!\d)(?:[ ()-]{1,3}\d{1,15}(?!\d))*)(?![a-z]*\d)/gi;

function zonderNummers(tekst: string): string {
  // Een BSN, KVK- of telefoonnummer heeft minstens 8 cijfers.
  return tekst.replace(nummerPatroon, (gevonden, woord: string, nummer: string) =>
    (nummer.replace(/\D/g, '').length >= 8 ? `${woord}${afgeschermd}` : gevonden));
}

export function tekstVoorLog(tekst: string): string {
  return tekst
    // Alleen vanaf het begin van een woord zoeken, anders loopt de tijd kwadratisch op met de lengte.
    .replace(/(?<![^\s@=&?/"'<>])[^\s@=&?/"'<>]+(@|%40)[^\s&"'<>]+/gi, afgeschermd)
    // Door de haakjes in het patroon staan de leesbare stukken op de oneven plekken.
    .split(leesbaarPatroon)
    .map((deel, i) => (i % 2 ? deel : zonderNummers(deel)))
    .join('');
}

function waardeVoorLog(waarde: unknown, leesbaar: boolean): unknown {
  if (Array.isArray(waarde)) return waarde.map((w) => waardeVoorLog(w, leesbaar));
  if (waarde && typeof waarde === 'object') {
    return Object.fromEntries(
      Object.entries(waarde).map(([naam, w]) => [
        tekstVoorLog(naam),
        // Templatevariabelen mogen elke naam hebben, ook die van een leesbaar veld.
        waardeVoorLog(naam === 'berichtgegevens' ? maskeerAlles(w) : w, leesbareVelden.has(naam) || naam === 'berichtgegevens'),
      ]),
    );
  }
  if (waarde === null || typeof waarde === 'boolean') return waarde;
  if (!leesbaar) return afgeschermd;
  const tekst = tekstVoorLog(String(waarde));
  return tekst === String(waarde) ? waarde : tekst;
}

function maskeerAlles(waarde: unknown): unknown {
  return waarde && typeof waarde === 'object' ? `(${Object.keys(waarde).length} velden)` : afgeschermd;
}

export function bodyVoorLog(tekst: string): unknown {
  if (!tekst) return undefined;
  try {
    return waardeVoorLog(JSON.parse(tekst), false);
  } catch {
    return `(geen JSON, ${tekst.length} tekens)`;
  }
}

// Haalt bekende geheimen, JWT's en tokenvelden uit een antwoord.
export function zonderGeheimen(tekst: string, geheimen: string[]): string {
  let schoon = tekst;
  for (const geheim of geheimen) {
    if (geheim) schoon = schoon.replaceAll(geheim, '(afgeschermd)').replaceAll(encodeURIComponent(geheim), '(afgeschermd)');
  }
  return schoon
    // Het optionele deel slaat een woord zonder JWT in een keer over; anders loopt de tijd kwadratisch op.
    .replace(/eyJ[\w-]+(\.[\w-]+\.[\w-]*)?/g, (gevonden, rest) => (rest ? '(afgeschermd)' : gevonden))
    .replace(/("(?:access|refresh|id)_token"\s*:\s*)"(?:[^"\\]|\\.)*"/g, '$1"(afgeschermd)"');
}
