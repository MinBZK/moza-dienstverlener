// FSC: toegangstoken ophalen bij de manager en bewaren tot vlak voor het verloopt.

import { randomBytes } from 'node:crypto';
import { fscTokenBody } from './aanroepen.ts';
import type { Omgeving, Tls } from './configuratie.ts';
import { foutTekst, verstuur, type Antwoord } from './verstuur.ts';

export function tokenBody(sjabloon: string, o: Omgeving): string {
  return sjabloon
    .replaceAll('{{grantHash}}', () => encodeURIComponent(o.grantHash))
    .replaceAll('{{outwayOin}}', () => encodeURIComponent(o.fsc.outwayOin));
}

export type Tokenaanroep = { methode: string; url: string; status?: number; fout?: string; duurMs: number };

// Ververst een token zo lang voor het verloopt, zodat het onderweg niet verloopt.
const margeMs = 30_000;

// Bewaart per omgeving het laatste token, tot vlak voor het verloopt.
export function maakTokens(klok: () => number = Date.now) {
  const tokens = new Map<string, { token: string; verloopt: number }>();

  // Bewaart het token uit een antwoord van de manager. Zonder leesbare exp wordt het niet bewaard.
  function bewaar(o: Omgeving, antwoord: Antwoord): string {
    if (antwoord.status !== 200) throw new Error(`FSC-token ophalen mislukte: de manager antwoordde ${antwoord.status}`);
    let token: unknown;
    let exp = 0;
    try {
      token = (JSON.parse(antwoord.body) as { access_token?: unknown }).access_token;
      exp = Number(JSON.parse(Buffer.from(String(token).split('.')[1] ?? '', 'base64url').toString()).exp) || 0;
    } catch {
      // geen JSON of geen JWT: hieronder afgehandeld
    }
    if (typeof token !== 'string' || !token) throw new Error('FSC-token ophalen mislukte: geen access_token in het antwoord');
    tokens.set(o.id, { token, verloopt: exp * 1000 });
    return token;
  }

  // Meldt elke aanroep naar de manager, ook een mislukte; een bewaard token geeft geen aanroep.
  async function haal(o: Omgeving, tls: Tls, meld: (aanroep: Tokenaanroep) => void, timeoutMs?: number): Promise<string> {
    const bewaard = tokens.get(o.id);
    if (bewaard && bewaard.verloopt - klok() > margeMs) return bewaard.token;
    const methode = 'POST';
    const url = `${o.fsc.managerUrl}/v1/token`;
    const begin = performance.now();
    let status: number | undefined;
    let fout: string | undefined;
    try {
      const antwoord = await verstuur(url, {
        methode,
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: tokenBody(fscTokenBody, o),
        tls,
        timeoutMs,
      });
      status = antwoord.status;
      return bewaar(o, antwoord);
    } catch (e) {
      fout = foutTekst(e);
      throw e;
    } finally {
      meld({ methode, url, status, fout, duurMs: Math.round(performance.now() - begin) });
    }
  }

  return { bewaar, haal };
}

// OpenFSC eist een UUID v7 als Fsc-Transaction-Id.
export function transactieId(): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(Date.now(), 0, 6);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
