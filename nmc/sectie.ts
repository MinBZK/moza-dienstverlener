// De serverkant van de NMC-testsectie: voert de aanroepen uit, ontvangt de webhook en schrijft het log.

import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { aanroepen, fscTokenBody, tabs, useCaseAanroepen, zoalsVerwacht, type Aanroep, type Route } from './aanroepen.ts';
import { geheimNaam, ontbreektVoor, type Configuratie, type Omgeving, type Verbinding } from './configuratie.ts';
import { maakTokens, tokenBody, transactieId } from './fsc.ts';
import { bodyVoorLog, tekstVoorLog, zonderGeheimen } from './masker.ts';
import { maakOmgevingslijst, type Keuze } from './omgevingslijst.ts';
import { foutTekst, verstuur, type Antwoord } from './verstuur.ts';
import { maakWebhookcontrole, type Jwks } from './webhook.ts';

const maxEvents = 500;
// De NMC neemt zelf ten hoogste 1 MB aan; iets meer, zodat de 413 ook te testen is.
const maxInvoer = 2 * 1024 * 1024;
const maxLevering = 1024 * 1024;
const relevanteHeaders = [
  'content-type', 'location', 'api-version', 'cache-control', 'retry-after', 'www-authenticate',
  'fsc-error-code', 'fsc-transaction-id',
];
const verborgen = '(afgeschermd)';
// Per stap van de JWKS voor de webhook: token en JWKS blijven zo samen onder de 10 seconden die de
// NMC op het antwoord wacht.
const jwksStapMs = 4_000;
// Zo lang wacht een levering op een verouderde omgevingenlijst; past ook nog binnen die 10 seconden.
const lijstStapMs = 1_500;
const maxHerkomst = 1000;

export type OntvangenEvent = {
  ontvangenOp: string;
  omgevingen: string[];
  cursor: string;
  dubbel: boolean;
  event: Record<string, unknown>;
};

export type Uitkomst = {
  verzoek: { methode: string; url: string; headers: Record<string, string>; body?: string };
  antwoord?: Antwoord;
  fout?: string;
  duurMs: number;
  verwacht: number;
  zoalsVerwacht: boolean;
  // De NMC antwoordde 501 op een aanroep die ze nog niet verwerkt.
  nogNietVerwerkt?: boolean;
};

function log(regel: Record<string, unknown>): void {
  console.log(JSON.stringify({ tijd: new Date().toISOString(), ...regel }));
}

function stuurJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(body));
}

// Leest de body tot een grens; undefined als hij groter is.
async function leesBegrensd(req: IncomingMessage, grens: number): Promise<Buffer | undefined> {
  const delen: Buffer[] = [];
  let lengte = 0;
  for await (const deel of req) {
    lengte += (deel as Buffer).length;
    if (lengte <= grens) delen.push(deel as Buffer);
  }
  return lengte > grens ? undefined : Buffer.concat(delen);
}

type Invoer = { body?: unknown; query?: unknown; padwaarden?: unknown };

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Het pad met de meegegeven ids, of undefined als er een ontbreekt of geen UUID is.
function vulPadIn(a: Aanroep, invoer: Invoer): string | undefined {
  let compleet = true;
  const pad = a.pad.replace(/\{(\w+)\}/g, (_, naam: string) => {
    const waarde = String((invoer.padwaarden as Record<string, unknown> | undefined)?.[naam]);
    compleet &&= uuid.test(waarde);
    return waarde;
  });
  return compleet ? pad : undefined;
}

// Het deel van het verzoek dat niet van de verbinding afhangt.
function stelSamen(o: Omgeving, a: Aanroep, invoer: Invoer): { pad: string; headers: Record<string, string>; body?: string } {
  const query = new URLSearchParams();
  for (const naam of Object.keys(a.query ?? {})) {
    const waarde = (invoer.query as Record<string, unknown> | undefined)?.[naam];
    if (typeof waarde === 'string' && waarde) query.set(naam, waarde);
  }
  const body = a.body === undefined || typeof invoer.body !== 'string' ? undefined : invoer.body;
  return {
    pad: `${vulPadIn(a, invoer)}${query.size ? `?${query}` : ''}`,
    body,
    headers: {
      Accept: 'application/json, application/problem+json',
      ...(body === undefined ? {} : { 'Content-Type': a.contentType ?? 'application/json' }),
      ...(a.metCallbackToken ? { Authorization: `Bearer ${o.callbackToken}` } : {}),
      ...(a.metChsToken ? { Authorization: `Bearer ${o.chsCallbackToken}` } : {}),
      ...a.headers,
      traceparent: `00-${randomBytes(16).toString('hex')}-${randomBytes(8).toString('hex')}-01`,
    },
  };
}

function toonbareHeader(naam: string, waarde: string): string {
  if (/authorization$/i.test(naam)) return `Bearer ${verborgen}`;
  return naam === 'Fsc-Grant-Hash' ? verborgen : waarde;
}

const toonbareHeaders = (headers: Record<string, string>) =>
  Object.fromEntries(Object.entries(headers).map(([naam, w]) => [naam, toonbareHeader(naam, w)]));

const toonbaarAntwoord = (ruw: Antwoord, geheimen: string[]): Antwoord => ({
  status: ruw.status,
  headers: Object.fromEntries(relevanteHeaders.filter((h) => ruw.headers[h]).map((h) => [h, zonderGeheimen(ruw.headers[h], geheimen)])),
  body: zonderGeheimen(ruw.body, geheimen),
});

export function maakNmcSectie(config: Configuratie, poort: number, bijStatusmelding: (body: unknown) => void) {
  const { geheimen } = config;
  const lijst = config.lijst && maakOmgevingslijst(config.lijst, (regel) => log({ ...regel, url: tekstVoorLog(String(regel.url)) }));
  const events: OntvangenEvent[] = [];
  const tokens = maakTokens();
  // Naar welke omgeving een notificatie ging. Previews erven de sleutel van latest, dus de
  // handtekening alleen wijst niet altijd één omgeving aan.
  const herkomst = new Map<string, string>();

  // latest en de pull requests, daarna de eigen omgevingen; met hetzelfde id gaat de eigen voor.
  function keuzes(): Keuze[] {
    const eigen = config.omgevingen.map((omgeving) => ({ omgeving, beschikbaar: true }));
    const uitLijst = lijst?.keuzes() ?? [];
    return [...uitLijst.filter((k) => !eigen.some((e) => e.omgeving.id === k.omgeving.id)), ...eigen];
  }
  const isEigen = (id: string) => config.omgevingen.some((o) => o.id === id);
  const zoek = (id: string) => keuzes().find((k) => k.omgeving.id === id);

  // Wat er per aanroep met het CHS-token ontbreekt, zodat het scherm dat toont in plaats van te versturen.
  function ontbreektOpScherm(o: Omgeving): { ontbreekt?: Record<string, string> } {
    const mist = aanroepen.filter((a) => a.metChsToken).map((a) => [a.id, ontbreekt(o, a)]).filter(([, w]) => w);
    return mist.length ? { ontbreekt: Object.fromEntries(mist) } : {};
  }

  const voorScherm = () => ({
    omgevingen: keuzes().map(({ omgeving, beschikbaar }) => {
      const { id, naam, nmcUrl, profielUrl, verbinding } = omgeving;
      return {
        id, naam, nmcUrl, verbinding, ...(profielUrl ? { profielUrl } : {}), ...(isEigen(id) ? {} : { beschikbaar }), ...ontbreektOpScherm(omgeving),
      };
    }),
    lijst: lijst?.stand(),
  });

  function onthoudHerkomst(omgeving: string, body: string): void {
    try {
      const { notificatieId } = JSON.parse(body) as { notificatieId?: unknown };
      if (typeof notificatieId !== 'string') return;
      herkomst.delete(notificatieId);
      herkomst.set(notificatieId, omgeving);
      if (herkomst.size > maxHerkomst) herkomst.delete(herkomst.keys().next().value!);
    } catch {
      // geen JSON: geen notificatie om te onthouden
    }
  }

  // De omgevingen bij een event. Met de sleutel van latest telt de onthouden omgeving, ook als die nu
  // niet antwoordt of uit de lijst is; alleen een eigen omgeving met een eigen sleutel gaat daarvoor.
  function omgevingenVan(subject: string, ondertekenaars: string[]): string[] {
    const bekend = herkomst.get(subject);
    if (bekend === undefined) return ondertekenaars;
    return ondertekenaars.includes(bekend) || !ondertekenaars.every(isEigen) ? [bekend] : ondertekenaars;
  }

  // Adres en headers per manier om bij de NMC te komen.
  async function viaVerbinding(o: Omgeving, verbinding: Verbinding, timeoutMs?: number): Promise<{ basis: string; headers: Record<string, string>; metTls: boolean }> {
    if (verbinding === 'direct') return { basis: o.nmcUrl, headers: {}, metTls: false };
    if (verbinding === 'outway') return { basis: o.fsc.outwayUrl, headers: { 'Fsc-Grant-Hash': o.outwayGrantHash }, metTls: false };
    const fscToken = await tokens.haal(o, config.tls, (aanroep) => {
      log({ richting: 'uit', omgeving: o.id, aanroep: 'token-voor-aanroep', ...aanroep, fout: aanroep.fout && zonderGeheimen(aanroep.fout, geheimen) });
    }, timeoutMs);
    const token = { 'Fsc-Authorization': `Bearer ${fscToken}` };
    if (verbinding === 'direct-met-token') return { basis: o.nmcUrl, headers: token, metTls: false };
    return { basis: o.fsc.inwayUrl, headers: { ...token, 'Fsc-Transaction-Id': transactieId() }, metTls: true };
  }

  async function bestemming(o: Omgeving, route: Route, timeoutMs?: number) {
    if (route === 'mock') return { basis: `http://127.0.0.1:${poort}`, headers: {}, metTls: false };
    if (route === 'notifynl' || route === 'chs') return { basis: o.nmcUrl, headers: {}, metTls: false };
    // Zonder token of grant-hash: die horen bij het contract met de NMC.
    if (route === 'profielservice') return { basis: o.profielUrl, headers: {}, metTls: false };
    if (route === 'manager') return { basis: o.fsc.managerUrl, headers: {}, metTls: true };
    return viaVerbinding(o, route === 'dienstverlener' ? o.verbinding : route, timeoutMs);
  }

  function ontbreekt(o: Omgeving, a: Aanroep): string | undefined {
    if (a.metCallbackToken && !o.callbackToken) return geheimNaam('CALLBACK_TOKEN', o.id);
    if (a.metChsToken && !o.chsCallbackToken) return geheimNaam('CHS_CALLBACK_TOKEN', o.id);
    if (a.route === 'profielservice') return o.profielUrl ? undefined : 'profielUrl';
    if (a.route === 'manager') return ontbreektVoor(o, 'direct-met-token');
    if (a.route === 'inway' || a.route === 'outway') return ontbreektVoor(o, a.route);
    if (a.route === 'dienstverlener') return ontbreektVoor(o, o.verbinding);
    return undefined;
  }

  async function voerUit(o: Omgeving, a: Aanroep, invoer: Invoer): Promise<Uitkomst> {
    const { pad, headers: eigenHeaders, body } = stelSamen(o, a, invoer);
    const verzoek: Uitkomst['verzoek'] = { methode: a.methode, url: pad, headers: {}, body };
    let antwoord: Antwoord | undefined;
    let fout: string | undefined;
    let begin = performance.now();
    try {
      const doel = await bestemming(o, a.route);
      const headers = { ...eigenHeaders, ...doel.headers };
      verzoek.url = `${doel.basis}${pad}`;
      verzoek.headers = toonbareHeaders(headers);
      begin = performance.now();
      const ruw = await verstuur(verzoek.url, {
        methode: a.methode,
        headers,
        body: body !== undefined && a.route === 'manager' ? tokenBody(body, o) : body,
        tls: doel.metTls ? config.tls : undefined,
      });
      // Alleen een token voor de ingestelde grant is bruikbaar voor de andere aanroepen.
      if (a.route === 'manager' && ruw.status === 200 && body === fscTokenBody) tokens.bewaar(o, ruw);
      if (ruw.status === 202) onthoudHerkomst(o.id, ruw.body);
      antwoord = toonbaarAntwoord(ruw, geheimen);
    } catch (e) {
      fout = zonderGeheimen(foutTekst(e), geheimen);
    }
    const duurMs = Math.round(performance.now() - begin);
    log({
      richting: 'uit', omgeving: o.id, aanroep: a.id, methode: a.methode, url: tekstVoorLog(verzoek.url), status: antwoord?.status, fout, duurMs,
      verzoek: bodyVoorLog(body ?? ''), antwoord: bodyVoorLog(antwoord?.body ?? ''),
    });
    const nogNietVerwerkt = a.nogNietVerwerkt && antwoord?.status === 501 ? { nogNietVerwerkt: true } : {};
    return { verzoek, antwoord, fout, duurMs, verwacht: a.verwacht, zoalsVerwacht: zoalsVerwacht(a, antwoord?.status), ...nogNietVerwerkt };
  }

  async function haalJwks(id: string): Promise<Jwks> {
    const o = zoek(id)!.omgeving;
    const a = aanroepen.find((x) => x.id === 'jwks')!;
    let status: number | undefined;
    let fout: string | undefined;
    try {
      const doel = await bestemming(o, a.route, jwksStapMs);
      const antwoord = await verstuur(`${doel.basis}${a.pad}`, { headers: { accept: 'application/json', ...doel.headers }, tls: doel.metTls ? config.tls : undefined, timeoutMs: jwksStapMs });
      status = antwoord.status;
      if (status !== 200) throw new Error(`de JWKS gaf ${status}`);
      const { keys } = JSON.parse(antwoord.body) as { keys?: Jwks['keys'] };
      if (!Array.isArray(keys)) throw new Error('de JWKS heeft geen keys');
      const maxAge = Number(/max-age=(\d+)/.exec(antwoord.headers['cache-control'] ?? '')?.[1] ?? 300);
      return { keys, maxAge: Math.min(maxAge, 3600) };
    } catch (e) {
      fout = zonderGeheimen(foutTekst(e), geheimen);
      throw e;
    } finally {
      log({ richting: 'uit', omgeving: id, aanroep: 'jwks-voor-webhook', methode: 'GET', url: a.pad, status, fout });
    }
  }

  const controleer = maakWebhookcontrole(config.webhookUrl, () => keuzes().filter((k) => k.beschikbaar).map((k) => k.omgeving.id), haalJwks);

  async function ontvangLevering(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const antwoord = (status: number, regel: Record<string, unknown>) => {
      log({ richting: 'in', methode: 'POST', url: '/events', status, ...regel });
      res.writeHead(status).end();
    };
    const body = await leesBegrensd(req, maxLevering);
    if (!body) return antwoord(413, { reden: 'groter dan 1 MB' });
    if (lijst) await Promise.race([lijst.ververs(), new Promise((klaar) => setTimeout(klaar, lijstStapMs))]);
    const cursor = req.headers['nmc-cursor'];
    const controle = await controleer({ authorization: req.headers.authorization, cursor: typeof cursor === 'string' ? cursor : undefined, body });
    if (!controle.ok) return antwoord(controle.tijdelijk ? 503 : 401, { reden: controle.reden });

    let batch: unknown;
    try {
      batch = JSON.parse(body.toString('utf8'));
    } catch {
      // geen JSON: hieronder geweigerd
    }
    if (!Array.isArray(batch) || !batch.every((e) => e && typeof e === 'object')) {
      return antwoord(400, { reden: 'geen CloudEvents-batch' });
    }
    const ontvangenOp = new Date().toISOString();
    const namen = new Map(keuzes().map((k) => [k.omgeving.id, k.omgeving.naam]));
    for (const event of batch as Record<string, unknown>[]) {
      const van = omgevingenVan(String(event.subject), controle.omgevingen);
      const dubbel = events.some((e) => e.event.id === event.id);
      events.unshift({ ontvangenOp, omgevingen: van.map((id) => namen.get(id) ?? id), cursor: String(cursor), dubbel, event });
    }
    events.length = Math.min(events.length, maxEvents);
    bijStatusmelding(batch);
    antwoord(204, { omgevingen: controle.omgevingen, kid: controle.kid, cursor, verzoek: bodyVoorLog(body.toString('utf8')) });
  }

  async function verwerk(req: IncomingMessage, res: ServerResponse, pad: string): Promise<boolean> {
    if (pad === '/events' && req.method === 'POST') {
      await ontvangLevering(req, res);
      return true;
    }
    if (pad === '/api/nmc-test/configuratie' && req.method === 'GET') {
      await lijst?.ververs();
      stuurJson(res, 200, { ...voorScherm(), webhookUrl: config.webhookUrl, tabs, aanroepen });
      return true;
    }
    if (pad === '/api/nmc-test/omgevingen/verversen' && req.method === 'POST') {
      await lijst?.ververs(true);
      stuurJson(res, 200, voorScherm());
      return true;
    }
    if (pad === '/api/nmc-test/webhook' && req.method === 'GET') {
      stuurJson(res, 200, events);
      return true;
    }
    if (pad === '/api/nmc-test/aanroep' && req.method === 'POST') {
      // Een andere site kan dit content-type niet zonder CORS-toestemming sturen; de browser zou
      // anders de bewaarde inlog meesturen.
      if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
        stuurJson(res, 415, { fout: 'Stuur application/json.' });
        return true;
      }
      const tekst = await leesBegrensd(req, maxInvoer);
      if (!tekst) {
        stuurJson(res, 413, { fout: 'De aanroep is groter dan 2 MB.' });
        return true;
      }
      let invoer: Record<string, unknown> = {};
      try {
        invoer = JSON.parse(tekst.toString('utf8')) ?? {};
      } catch {
        // geen JSON: de omgeving is dan onbekend
      }
      const keuze = zoek(String(invoer.omgeving));
      const aanroep = [...aanroepen, ...useCaseAanroepen].find((a) => a.id === invoer.aanroep);
      if (!keuze || !aanroep) {
        stuurJson(res, 400, { fout: 'Onbekende omgeving of aanroep.' });
        return true;
      }
      if (vulPadIn(aanroep, invoer) === undefined) {
        stuurJson(res, 400, { fout: 'Een id in het pad ontbreekt of is geen UUID.' });
        return true;
      }
      const { omgeving } = keuze;
      if (!keuze.beschikbaar) {
        stuurJson(res, 409, { fout: `De preview van ${omgeving.naam} antwoordt niet. Ververs de lijst als hij net is gestart.` });
        return true;
      }
      const mist = ontbreekt(omgeving, aanroep);
      if (mist) {
        stuurJson(res, 409, { fout: `Voor ${omgeving.naam} ontbreekt op de server: ${mist}.` });
        return true;
      }
      stuurJson(res, 200, await voerUit(omgeving, aanroep, invoer));
      return true;
    }
    return false;
  }

  return { verwerk };
}
