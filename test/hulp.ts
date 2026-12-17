import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';

const b64 = (w: unknown) => Buffer.from(JSON.stringify(w)).toString('base64url');

export function maakSleutel(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } };
}

export function maakJwt(claims: object, sleutel: { kid: string; privateKey: KeyObject }, header: object = {}): string {
  const deel = `${b64({ alg: 'RS256', kid: sleutel.kid, ...header })}.${b64(claims)}`;
  return `${deel}.${sign('sha256', Buffer.from(deel), sleutel.privateKey).toString('base64url')}`;
}

// De claims zoals de NMC ze zet (WebhookSleutel.onderteken).
export function webhookClaims(url: string, body: string, cursor: string, extra: object = {}) {
  const nu = Math.floor(Date.now() / 1000);
  return {
    iss: 'https://mijnoverheidzakelijk.nl/nmc', aud: url, jti: randomUUID(), iat: nu, exp: nu + 300,
    body_sha256: createHash('sha256').update(body).digest('base64url'), cursor, ...extra,
  };
}

export type Ontvangen = { methode: string; url: string; headers: IncomingHttpHeaders; body: string };

// Een dienst die alles onthoudt wat binnenkomt en het antwoord van `antwoord` teruggeeft.
export async function startStub(antwoord: (v: Ontvangen) => { status: number; headers?: Record<string, string>; body?: string }) {
  const ontvangen: Ontvangen[] = [];
  const server: Server = createServer(async (req, res) => {
    let body = '';
    for await (const deel of req) body += deel;
    const v = { methode: req.method!, url: req.url!, headers: req.headers, body };
    ontvangen.push(v);
    const a = antwoord(v);
    res.writeHead(a.status, a.headers ?? { 'content-type': 'application/json' }).end(a.body ?? '');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ontvangen, stop: () => server.close() };
}

export async function vrijePoort(): Promise<number> {
  const s = createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address() as AddressInfo;
  s.close();
  return port;
}

export async function startMock(env: Record<string, string>, opties: string[] = []) {
  const poort = await vrijePoort();
  let log = '';
  const proces: ChildProcess = spawn(process.execPath, [join(import.meta.dirname, '..', 'server.ts'), ...opties], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, POORT: String(poort), HOST: '127.0.0.1', INSTELLINGEN_BESTAND: join(import.meta.dirname, 'bestaat-niet.json'), ...env } as NodeJS.ProcessEnv,
  });
  proces.stdout!.on('data', (d) => (log += d));
  proces.stderr!.on('data', (d) => (log += d));
  const einde = once(proces, 'exit');
  const gestart = (async () => {
    while (!log.includes('draait op') && proces.exitCode === null) await new Promise((r) => setTimeout(r, 50));
    return log.includes('draait op');
  })();
  const draait = await Promise.race([gestart, einde.then(() => false)]);
  return {
    url: `http://127.0.0.1:${poort}`, poort, draait, log: () => log,
    stop: async () => { proces.kill(); await einde; },
  };
}
