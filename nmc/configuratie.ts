// Configuratie van de NMC-testsectie. Alles komt uit omgevingsvariabelen; zonder
// NMC_TEST_OMGEVINGEN en NMC_TEST_URL_PATROON staat de sectie uit.

import { readFileSync } from 'node:fs';

export const verbindingen = ['direct', 'direct-met-token', 'inway', 'outway'] as const;
export type Verbinding = (typeof verbindingen)[number];

type FscAdressen = { managerUrl: string; inwayUrl: string; outwayUrl: string; outwayOin: string };

export type Omgeving = {
  id: string;
  naam: string;
  nmcUrl: string;
  // Leeg als er voor deze omgeving geen Profielservice is ingesteld.
  profielUrl: string;
  // Hoe de aanroepen van de dienstverlener (tabs 1 tot en met 3) bij de NMC komen.
  verbinding: Verbinding;
  fsc: FscAdressen;
  callbackToken: string;
  // Leeg als er voor deze omgeving geen token van de CHS is ingesteld.
  chsCallbackToken: string;
  grantHash: string;
  // De grant-hash is van alle omgevingen uit het patroon samen, niet van deze alleen.
  grantGedeeld: boolean;
  outwayGrantHash: string;
};

export type Tls = { cert?: string; key?: string; ca?: string };

// Waar de lijst met latest en de pull requests vandaan komt.
export type Lijstbron = { githubUrl: string; maakOmgeving: (deployment: string, naam: string) => Omgeving };

export type Configuratie = { omgevingen: Omgeving[]; lijst?: Lijstbron; webhookUrl: string; tls: Tls; geheimen: string[] };

type Env = Record<string, string | undefined>;

// De variabele met een geheim van een omgeving, bijvoorbeeld NMC_TEST_GRANT_HASH_PR_135.
export function geheimNaam(soort: 'CALLBACK_TOKEN' | 'CHS_CALLBACK_TOKEN' | 'GRANT_HASH' | 'OUTWAY_GRANT_HASH', id: string): string {
  return `NMC_TEST_${soort}_${id.toUpperCase().replaceAll('-', '_')}`;
}

function leesUrl(waarde: unknown, veld: string, id: string, bron = 'NMC_TEST_OMGEVINGEN'): string {
  if (waarde === undefined || waarde === '') return '';
  const url = typeof waarde === 'string' && URL.canParse(waarde) ? new URL(waarde) : undefined;
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(`${bron}: ${veld} van ${id} is geen bruikbaar http(s)-adres.`);
  }
  return url.href.replace(/\/+$/, '');
}

// Wat er ontbreekt om een verbinding te gebruiken, of undefined als alles er is.
export function ontbreektVoor(o: Omgeving, verbinding: Verbinding): string | undefined {
  const nodig: Record<Verbinding, [string, string][]> = {
    direct: [],
    'direct-met-token': tokenGegevens(o),
    // Het contract bepaalt bij welke NMC de inway uitkomt, dus een gedeelde grant-hash volstaat niet.
    inway: [['fsc.inwayUrl', o.fsc.inwayUrl], ...tokenGegevens(o.grantGedeeld ? { ...o, grantHash: '' } : o)],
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

type Gedeeld = { callbackToken: string; chsCallbackToken: string; grantHash: string };

function leesOmgeving(bron: Record<string, unknown>, env: Env, variabele = 'NMC_TEST_OMGEVINGEN', gedeeld: Gedeeld = { callbackToken: '', chsCallbackToken: '', grantHash: '' }): Omgeving {
  const id = String(bron?.id ?? '');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
    throw new Error(`${variabele}: het id "${id}" mag alleen kleine letters, cijfers en streepjes hebben.`);
  }
  const verbinding = (bron.verbinding ?? 'direct') as Verbinding;
  if (!verbindingen.includes(verbinding)) {
    throw new Error(`${variabele}: verbinding van ${id} is geen van ${verbindingen.join(', ')}.`);
  }
  const fsc = (bron.fsc ?? {}) as Record<string, unknown>;
  const eigenGrantHash = env[geheimNaam('GRANT_HASH', id)] ?? '';
  const omgeving: Omgeving = {
    id,
    naam: String(bron.naam || id),
    nmcUrl: leesUrl(bron.nmcUrl, 'nmcUrl', id, variabele),
    profielUrl: leesUrl(bron.profielUrl, 'profielUrl', id, variabele),
    verbinding,
    fsc: {
      managerUrl: leesUrl(fsc.managerUrl, 'fsc.managerUrl', id, variabele),
      inwayUrl: leesUrl(fsc.inwayUrl, 'fsc.inwayUrl', id, variabele),
      outwayUrl: leesUrl(fsc.outwayUrl, 'fsc.outwayUrl', id, variabele),
      outwayOin: String(fsc.outwayOin ?? ''),
    },
    callbackToken: env[geheimNaam('CALLBACK_TOKEN', id)] || gedeeld.callbackToken,
    chsCallbackToken: env[geheimNaam('CHS_CALLBACK_TOKEN', id)] || gedeeld.chsCallbackToken,
    grantHash: eigenGrantHash || gedeeld.grantHash,
    grantGedeeld: !eigenGrantHash && Boolean(gedeeld.grantHash),
    outwayGrantHash: env[geheimNaam('OUTWAY_GRANT_HASH', id)] || eigenGrantHash,
  };
  if (!omgeving.nmcUrl) throw new Error(`${variabele}: nmcUrl van ${id} ontbreekt.`);
  return omgeving;
}

function eisVolledig(o: Omgeving, variabele: string): void {
  const mist = ontbreektVoor(o, o.verbinding);
  if (mist) throw new Error(`${variabele}: ${o.id} gebruikt verbinding ${o.verbinding}, maar er ontbreekt: ${mist}.`);
}

function leesLijstbron(env: Env): Lijstbron | undefined {
  const patroon = env.NMC_TEST_URL_PATROON;
  if (!patroon) return undefined;
  const naam = 'NMC_TEST_URL_PATROON';
  if (patroon.split('<deployment>').length !== 2) throw new Error(`${naam} hoort precies één keer <deployment> te bevatten.`);
  let fsc: unknown;
  try {
    fsc = JSON.parse(env.NMC_TEST_FSC || '{}');
  } catch {
    throw new Error('NMC_TEST_FSC is geen geldige JSON.');
  }
  const gedeeld = {
    callbackToken: env.NMC_TEST_CALLBACK_TOKEN ?? '',
    chsCallbackToken: env.NMC_TEST_CHS_CALLBACK_TOKEN ?? '',
    grantHash: env.NMC_TEST_GRANT_HASH ?? '',
  };
  const profielUrl = leesUrl(env.NMC_TEST_PROFIEL_URL, 'het adres', 'de Profielservice', 'NMC_TEST_PROFIEL_URL');
  const maakOmgeving = (deployment: string, titel: string): Omgeving => {
    if (!/^(latest|pr-[1-9]\d*)$/.test(deployment)) throw new Error(`"${deployment}" is geen bekende naam voor een deployment.`);
    const nmcUrl = patroon.replace('<deployment>', deployment);
    return leesOmgeving({ id: deployment, naam: titel, nmcUrl, profielUrl, verbinding: env.NMC_TEST_VERBINDING || undefined, fsc }, env, naam, gedeeld);
  };
  // Fouten in de instellingen komen zo bij het starten naar voren.
  eisVolledig(maakOmgeving('latest', 'latest'), naam);
  return { githubUrl: leesUrl(env.NMC_TEST_GITHUB_API || 'https://api.github.com', 'het adres', 'GitHub', 'NMC_TEST_GITHUB_API'), maakOmgeving };
}

function leesOmgevingen(env: Env): Omgeving[] {
  if (!env.NMC_TEST_OMGEVINGEN) return [];
  let lijst: unknown;
  try {
    lijst = JSON.parse(env.NMC_TEST_OMGEVINGEN);
  } catch {
    throw new Error('NMC_TEST_OMGEVINGEN is geen geldige JSON.');
  }
  if (!Array.isArray(lijst) || lijst.length === 0) throw new Error('NMC_TEST_OMGEVINGEN hoort een lijst met minstens één omgeving te zijn.');
  const omgevingen = lijst.map((o) => leesOmgeving(o as Record<string, unknown>, env));
  for (const o of omgevingen) eisVolledig(o, 'NMC_TEST_OMGEVINGEN');
  const dubbel = omgevingen.find((o, i) => omgevingen.findIndex((p) => p.id === o.id) !== i);
  if (dubbel) throw new Error(`NMC_TEST_OMGEVINGEN: het id ${dubbel.id} komt twee keer voor.`);
  return omgevingen;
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
  if (!env.NMC_TEST_OMGEVINGEN && !env.NMC_TEST_URL_PATROON) return undefined;
  if (!env.WACHTWOORD) {
    throw new Error('WACHTWOORD is verplicht als de NMC-testsectie aan staat: die kan echte notificaties versturen.');
  }
  const terugmeldadres = leesUrl(env.TERUGMELDADRES, 'TERUGMELDADRES', 'de mock');
  if (!terugmeldadres) {
    throw new Error('TERUGMELDADRES is verplicht als de NMC-testsectie aan staat: de handtekening van een webhook geldt voor dat adres.');
  }

  const omgevingen = leesOmgevingen(env);
  const lijst = leesLijstbron(env);

  const tls = { cert: leesPem(env, 'NMC_TEST_FSC_CERT'), key: leesPem(env, 'NMC_TEST_FSC_KEY'), ca: leesPem(env, 'NMC_TEST_FSC_CA') };
  if (Boolean(tls.cert) !== Boolean(tls.key)) throw new Error('NMC_TEST_FSC_CERT en NMC_TEST_FSC_KEY horen bij elkaar: zet beide of geen van beide.');

  const geheimen = Object.entries(env)
    .filter(([naam, waarde]) => waarde && /^NMC_TEST_((CHS_)?CALLBACK_TOKEN|(OUTWAY_)?GRANT_HASH)(_|$)/.test(naam))
    .map(([, waarde]) => waarde!);
  return { omgevingen, lijst, webhookUrl: `${terugmeldadres}/events`, tls, geheimen };
}
