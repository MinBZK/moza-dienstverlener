// Eén HTTP-aanroep, met een clientcertificaat als dat nodig is. Volgt geen redirects, zodat een
// token nooit naar een ander adres gaat dan het ingestelde.

import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Tls } from './configuratie.ts';

export type Antwoord = { status: number; headers: Record<string, string>; body: string };

const maxAntwoord = 5 * 1024 * 1024;

export function verstuur(
  url: string,
  opties: { methode?: string; headers?: Record<string, string>; body?: string; tls?: Tls; timeoutMs?: number } = {},
): Promise<Antwoord> {
  return new Promise((klaar, mislukt) => {
    const isHttps = url.startsWith('https:');
    const body = opties.body === undefined ? undefined : Buffer.from(opties.body);
    const req = (isHttps ? httpsRequest : httpRequest)(
      url,
      {
        method: opties.methode ?? 'GET',
        headers: { ...opties.headers, ...(body ? { 'content-length': String(body.length) } : {}) },
        signal: AbortSignal.timeout(opties.timeoutMs ?? 15_000),
        ...(isHttps ? opties.tls : {}),
      },
      (res) => {
        const delen: Buffer[] = [];
        let lengte = 0;
        res.on('data', (deel: Buffer) => {
          lengte += deel.length;
          if (lengte > maxAntwoord) req.destroy(new Error('het antwoord is groter dan 5 MB'));
          else delen.push(deel);
        });
        res.on('error', mislukt);
        res.on('end', () => {
          const headers = Object.fromEntries(Object.entries(res.headers).map(([naam, w]) => [naam, String(w)]));
          klaar({ status: res.statusCode ?? 0, headers, body: Buffer.concat(delen).toString('utf8') });
        });
      },
    );
    req.on('error', mislukt);
    req.end(body);
  });
}

export function foutTekst(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return 'geen antwoord binnen de tijd';
  // Bij meerdere adressen per hostnaam zit de oorzaak in een AggregateError zonder eigen tekst.
  return e.message || String((e as NodeJS.ErrnoException).code ?? e.name);
}
