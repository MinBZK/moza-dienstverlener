// Configuratie van de NMC-testsectie. Alles komt uit omgevingsvariabelen; zonder
// NMC_TEST_OMGEVINGEN staat de sectie uit.

import { readFileSync } from 'node:fs';

export const verbindingen = ['direct', 'direct-met-token', 'inway', 'outway'] as const;
export type Verbinding = (typeof verbindingen)[number];

type FscAdressen = { managerUrl: string; inwayUrl: string; outwayUrl: string; outwayOin: string };

export type Omgeving = {
  id: string;
  naam: string;
  nmcUrl: string;
  // Hoe de aanroepen van de dienstverlener (tabs 1 tot en met 3) bij de NMC komen.
  verbinding: Verbinding;
  fsc: FscAdressen;
  callbackToken: string;
  grantHash: string;
  outwayGrantHash: string;
};

export type Tls = { cert?: string; key?: string; ca?: string };

export type Configuratie = { omgevingen: Omgeving[]; webhookUrl: string; tls: Tls };

type Env = Record<string, string | undefined>;

// De variabele met een geheim van een omgeving, bijvoorbeeld NMC_TEST_GRANT_HASH_PR_135.
export function geheimNaam(soort: 'CALLBACK_TOKEN' | 'GRANT_HASH' | 'OUTWAY_GRANT_HASH', id: string): string {
  return `NMC_TEST_${soort}_${id.toUpperCase().replaceAll('-', '_')}`;
}

function leesUrl(waarde: unknown, veld: string, id: string): string {
  if (waarde === undefined || waarde === '') return '';
  const url = typeof waarde === 'string' && URL.canParse(waarde) ? new URL(waarde) : undefined;
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(`NMC_TEST_OMGEVINGEN: ${veld} van ${id} is geen bruikbaar http(s)-adres.`);
  }
  return url.href.replace(/\/+$/, '');
}

// Wat er ontbreekt om een verbinding te gebruiken, of undefined als alles er is.
export function ontbreektVoor(o: Omgeving, verbinding: Verbinding): string | undefined {
  const nodig: Record<Verbinding, [string, string][]> = {
    direct: [],
    'direct-met-token': tokenGegevens(o),
    inway: [['fsc.inwayUrl', o.fsc.inwayUrl], ...tokenGegevens(o)],
    outway: [
      ['fsc.outwayUrl', o.fsc.outwayUrl],
      [geheimNaam('OUTWAY_GRANT_HASH', o.id), o.outwayGrantHash],
    ],
  };
  const leeg = nodig[verbinding].filter(([, waarde]) => !waarde).map(([naam]) => naam);
  return leeg.length ? leeg.join(', ') : undefined;
}

function tokenGegevens(o: Omgeving): [string, string][] {
  return [
    ['fsc.managerUrl', o.fsc.managerUrl],
    ['fsc.outwayOin', o.fsc.outwayOin],
    [geheimNaam('GRANT_HASH', o.id), o.grantHash],
  ];
}

function leesOmgeving(bron: Record<string, unknown>, env: Env): Omgeving {
  const id = String(bron?.id ?? '');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
    throw new Error(`NMC_TEST_OMGEVINGEN: het id "${id}" mag alleen kleine letters, cijfers en streepjes hebben.`);
  }
  const verbinding = (bron.verbinding ?? 'direct') as Verbinding;
  if (!verbindingen.includes(verbinding)) {
    throw new Error(`NMC_TEST_OMGEVINGEN: verbinding van ${id} is geen van ${verbindingen.join(', ')}.`);
  }
  const fsc = (bron.fsc ?? {}) as Record<string, unknown>;
  const grantHash = env[geheimNaam('GRANT_HASH', id)] ?? '';
  const omgeving: Omgeving = {
    id,
    naam: String(bron.naam || id),
    nmcUrl: leesUrl(bron.nmcUrl, 'nmcUrl', id),
    verbinding,
    fsc: {
      managerUrl: leesUrl(fsc.managerUrl, 'fsc.managerUrl', id),
      inwayUrl: leesUrl(fsc.inwayUrl, 'fsc.inwayUrl', id),
      outwayUrl: leesUrl(fsc.outwayUrl, 'fsc.outwayUrl', id),
      outwayOin: String(fsc.outwayOin ?? ''),
    },
    callbackToken: env[geheimNaam('CALLBACK_TOKEN', id)] ?? '',
    grantHash,
    outwayGrantHash: env[geheimNaam('OUTWAY_GRANT_HASH', id)] || grantHash,
  };
  if (!omgeving.nmcUrl) throw new Error(`NMC_TEST_OMGEVINGEN: nmcUrl van ${id} ontbreekt.`);
  const mist = ontbreektVoor(omgeving, verbinding);
  if (mist) throw new Error(`NMC_TEST_OMGEVINGEN: ${id} gebruikt verbinding ${verbinding}, maar er ontbreekt: ${mist}.`);
  return omgeving;
}

// Een PEM mag in de variabele zelf staan, of in een bestand waar de variabele naar wijst.
function leesPem(env: Env, naam: string): string | undefined {
  const waarde = env[naam];
  if (!waarde) return undefined;
  if (waarde.includes('-----BEGIN')) return waarde;
  try {
    return readFileSync(waarde, 'utf8');
  } catch {
    // Zonder de oorspronkelijke fout: daar staat de waarde in, en dat kan de sleutel zelf zijn.
    throw new Error(`${naam} is geen PEM en ook geen pad naar een leesbaar bestand.`);
  }
}

export function leesConfiguratie(env: Env): Configuratie | undefined {
  if (!env.NMC_TEST_OMGEVINGEN) return undefined;
  if (!env.WACHTWOORD) {
    throw new Error('WACHTWOORD is verplicht als NMC_TEST_OMGEVINGEN is gezet: de testsectie kan echte notificaties versturen.');
  }
  const terugmeldadres = leesUrl(env.TERUGMELDADRES, 'TERUGMELDADRES', 'de mock');
  if (!terugmeldadres) {
    throw new Error('TERUGMELDADRES is verplicht als NMC_TEST_OMGEVINGEN is gezet: de handtekening van een webhook geldt voor dat adres.');
  }

  let lijst: unknown;
  try {
    lijst = JSON.parse(env.NMC_TEST_OMGEVINGEN);
  } catch {
    throw new Error('NMC_TEST_OMGEVINGEN is geen geldige JSON.');
  }
  if (!Array.isArray(lijst) || lijst.length === 0) throw new Error('NMC_TEST_OMGEVINGEN hoort een lijst met minstens één omgeving te zijn.');
  const omgevingen = lijst.map((o) => leesOmgeving(o as Record<string, unknown>, env));
  const dubbel = omgevingen.find((o, i) => omgevingen.findIndex((p) => p.id === o.id) !== i);
  if (dubbel) throw new Error(`NMC_TEST_OMGEVINGEN: het id ${dubbel.id} komt twee keer voor.`);

  const tls = { cert: leesPem(env, 'NMC_TEST_FSC_CERT'), key: leesPem(env, 'NMC_TEST_FSC_KEY'), ca: leesPem(env, 'NMC_TEST_FSC_CA') };
  if (Boolean(tls.cert) !== Boolean(tls.key)) throw new Error('NMC_TEST_FSC_CERT en NMC_TEST_FSC_KEY horen bij elkaar: zet beide of geen van beide.');

  return { omgevingen, webhookUrl: `${terugmeldadres}/events`, tls };
}
