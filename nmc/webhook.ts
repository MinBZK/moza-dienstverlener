// Controleert de JWT op een webhook-levering van de NMC, volgens de callback `webhook` in de
// OpenAPI-spec: RS256, met een sleutel uit de JWKS, voor dit adres, deze body en deze cursor.

import { createHash, createPublicKey, timingSafeEqual, verify, type JsonWebKey } from 'node:crypto';

type Jwk = JsonWebKey & { kid?: string };
export type Jwks = { keys: Jwk[]; maxAge: number };
export type Levering = { authorization: string | undefined; cursor: string | undefined; body: Buffer };
export type Controle = { ok: true; omgevingen: string[]; kid: string } | { ok: false; reden: string; tijdelijk?: boolean };

const uitgever = 'https://mijnoverheidzakelijk.nl/nmc';
const klokmargeS = 30;
// Iedereen kan /events aanroepen; dit begrenst hoe vaak dat een aanroep naar de NMC oplevert.
const wachttijdMs = 30_000;

type Jwt = { kid: string; claims: Record<string, unknown>; ondertekend: Buffer; handtekening: Buffer };

// Geeft de ontlede JWT, of de reden waarom dat niet kan.
function ontleed(authorization: string | undefined): Jwt | string {
  const token = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/i.exec(authorization ?? '');
  if (!token) return 'geen bearer-JWT';
  const [, kop, inhoud, handtekening] = token;
  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(kop, 'base64url').toString()) ?? {};
    claims = JSON.parse(Buffer.from(inhoud, 'base64url').toString()) ?? {};
  } catch {
    return 'de JWT is niet te ontleden';
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return 'geen RS256 met een kid';
  return { kid: header.kid, claims, ondertekend: Buffer.from(`${kop}.${inhoud}`), handtekening: Buffer.from(handtekening, 'base64url') };
}

function ondertekendMet(jwk: Jwk, { ondertekend, handtekening }: Jwt): boolean {
  try {
    const sleutel = createPublicKey({ key: jwk, format: 'jwk' });
    return sleutel.asymmetricKeyType === 'rsa' && verify('sha256', ondertekend, sleutel, handtekening);
  } catch {
    return false;
  }
}

function hashKlopt(claim: unknown, body: Buffer): boolean {
  const hash = Buffer.from(createHash('sha256').update(body).digest('base64url'));
  const verwacht = Buffer.from(String(claim ?? ''));
  return hash.length === verwacht.length && timingSafeEqual(hash, verwacht);
}

// De reden waarom de claims niet bij deze levering horen, of undefined als ze kloppen.
function claimfout(claims: Jwt['claims'], { cursor, body }: Levering, webhookUrl: string, nuS: number): string | undefined {
  if (claims.iss !== uitgever) return 'iss klopt niet';
  if (claims.aud !== webhookUrl && !(Array.isArray(claims.aud) && claims.aud.includes(webhookUrl))) return 'aud is niet het adres van deze mock';
  if (typeof claims.exp !== 'number' || claims.exp + klokmargeS < nuS) return 'de JWT is verlopen';
  if (!hashKlopt(claims.body_sha256, body)) return 'body_sha256 klopt niet';
  if (!cursor || claims.cursor !== cursor) return 'de cursor klopt niet';
  return undefined;
}

export function maakWebhookcontrole(
  webhookUrl: string,
  huidigeOmgevingen: () => string[],
  haalJwks: (omgeving: string) => Promise<Jwks>,
  klok: () => number = Date.now,
): (levering: Levering) => Promise<Controle> {
  const bewaard = new Map<string, { keys: Jwk[]; verloopt: number }>();
  const laatstGeprobeerd = new Map<string, number>();
  const bezig = new Map<string, Promise<void>>();

  function ververs(omgeving: string): Promise<void> {
    const lopend = bezig.get(omgeving);
    if (lopend) return lopend;
    if (klok() - (laatstGeprobeerd.get(omgeving) ?? -Infinity) < wachttijdMs) return Promise.resolve();
    laatstGeprobeerd.set(omgeving, klok());
    const poging = haalJwks(omgeving)
      .then(({ keys, maxAge }) => void bewaard.set(omgeving, { keys, verloopt: klok() + maxAge * 1000 }))
      .catch(() => {})
      .finally(() => bezig.delete(omgeving));
    bezig.set(omgeving, poging);
    return poging;
  }

  const geldig = (omgeving: string) => (bewaard.get(omgeving)?.verloopt ?? 0) > klok();
  const metKid = (omgevingen: string[], kid: string) =>
    omgevingen.flatMap((omgeving) => (geldig(omgeving) ? bewaard.get(omgeving)!.keys.filter((k) => k.kid === kid).map((jwk) => ({ omgeving, jwk })) : []));

  return async (levering) => {
    const jwt = ontleed(levering.authorization);
    if (typeof jwt === 'string') return { ok: false, reden: jwt };
    const { kid } = jwt;
    const omgevingen = huidigeOmgevingen();

    // Eén ronde, zodat de wachttijden van traag antwoordende omgevingen niet optellen.
    const bekend = metKid(omgevingen, kid).length > 0;
    await Promise.all(omgevingen.filter((o) => !bekend || !geldig(o)).map(ververs));
    const kandidaten = metKid(omgevingen, kid);
    if (kandidaten.length === 0) {
      const tijdelijk = !omgevingen.some(geldig);
      return { ok: false, reden: tijdelijk ? 'de JWKS is niet op te halen' : 'onbekende kid', tijdelijk };
    }

    const van = kandidaten.filter(({ jwk }) => ondertekendMet(jwk, jwt));
    if (van.length === 0) return { ok: false, reden: 'de handtekening klopt niet' };

    const fout = claimfout(jwt.claims, levering, webhookUrl, klok() / 1000);
    if (fout) return { ok: false, reden: fout };
    return { ok: true, omgevingen: [...new Set(van.map((k) => k.omgeving))], kid };
  };
}
