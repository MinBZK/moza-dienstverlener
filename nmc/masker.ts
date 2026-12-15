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
]);

export function tekstVoorLog(tekst: string): string {
  return tekst
    // Alleen vanaf het begin van een woord zoeken, anders loopt de tijd kwadratisch op met de lengte.
    .replace(/(?<![^\s@=&?/"'<>])[^\s@=&?/"'<>]+(@|%40)[^\s&"'<>]+/gi, afgeschermd)
    // BSN, KVK- of telefoonnummer; een sequence van een event is langer.
    .replace(/(?<![\w-])(?:0\d{1,3}-\d{6,8}|\d{8,15})(?![\w-])/g, afgeschermd);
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
