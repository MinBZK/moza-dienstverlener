import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:https';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { AddressInfo } from 'node:net';
import type { TLSSocket } from 'node:tls';
import { verstuur } from '../nmc/verstuur.ts';

// Certificaten per testrun, zodat er geen sleutel in de repository staat.
let map: string, server: Server, url: string;
const lees = (naam: string) => readFileSync(join(map, naam), 'utf8');

before(async () => {
  map = mkdtempSync(join(tmpdir(), 'nmc-mtls-'));
  writeFileSync(join(map, 'req.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ca]\nbasicConstraints=critical,CA:TRUE\n[blad]\nsubjectAltName=IP:127.0.0.1\n');
  const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: map, stdio: 'ignore' });
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-subj', '/CN=test-ca', '-days', '1', '-config', 'req.cnf', '-extensions', 'ca');
  openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'blad.key', '-out', 'blad.csr', '-subj', '/CN=blad', '-config', 'req.cnf');
  openssl('x509', '-req', '-in', 'blad.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-set_serial', '2', '-days', '1', '-out', 'blad.crt', '-extfile', 'req.cnf', '-extensions', 'blad');
  server = createServer({ cert: lees('blad.crt'), key: lees('blad.key'), ca: lees('ca.crt'), requestCert: true, rejectUnauthorized: true }, (req, res) => {
    res.end((req.socket as TLSSocket).getPeerCertificate().subject.CN);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = `https://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
after(() => {
  server?.close();
  rmSync(map, { recursive: true, force: true });
});

test('het clientcertificaat gaat mee naar de manager en de inway', async () => {
  const antwoord = await verstuur(url, { tls: { cert: lees('blad.crt'), key: lees('blad.key'), ca: lees('ca.crt') } });
  assert.deepEqual([antwoord.status, antwoord.body], [200, 'blad']);
});

test('zonder clientcertificaat of met een onbekende CA komt er geen verbinding', async () => {
  await assert.rejects(verstuur(url, { tls: { ca: lees('ca.crt') } }));
  await assert.rejects(verstuur(url, { tls: { cert: lees('blad.crt'), key: lees('blad.key') } }));
});
