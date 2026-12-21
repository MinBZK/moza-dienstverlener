// De testsectie met omgevingen uit NMC_TEST_URL_PATROON, tegen nagebootste previews en GitHub.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { leesConfiguratie } from '../nmc/configuratie.ts';
import { maakNmcSectie } from '../nmc/sectie.ts';
import { maakJwt, maakSleutel, startMock, startStub, webhookClaims } from './hulp.ts';

const inlog = { authorization: `Basic ${Buffer.from('fieldlab:wachtwoord-x').toString('base64')}` };
const json = { ...inlog, 'content-type': 'application/json' };
const terugmeldadres = 'https://mock.example.nl';
// Previews erven de sleutel van latest.
const sleutel = maakSleutel('gedeeld');
const eigenSleutel = maakSleutel('lokaal');
const fscToken = maakJwt({ exp: Math.floor(Date.now() / 1000) + 600 }, maakSleutel('fsc'));

type Stub = Awaited<ReturnType<typeof startStub>>;
type Mock = Awaited<ReturnType<typeof startMock>>;
let previews: Stub, lokaal: Stub, github: Stub, manager: Stub;
let mock: Mock;
let env: Record<string, string>;
// Previews die nu niet antwoorden.
const neer = new Set(['pr-9']);
// Previews die wel antwoorden, maar geen JWKS geven.
const zonderJwks = new Set<string>();

before(async () => {
  previews = await startStub((v) => {
    const deployment = v.url.split('/')[1];
    if (neer.has(deployment)) return { status: 503 };
    if (v.url.endsWith('/jwks.json')) return zonderJwks.has(deployment) ? { status: 503 } : { status: 200, body: JSON.stringify({ keys: [sleutel.jwk] }) };
    if (v.url.endsWith('/notifynl-callback')) return { status: v.headers.authorization === 'Bearer callback-geheim' ? 204 : 401 };
    if (v.url.endsWith('/q/health/ready')) return { status: 200, body: '{"status":"UP"}' };
    return { status: 202, body: `{"notificatieId":"n-${deployment}"}` };
  });
  lokaal = await startStub((v) => (v.url.endsWith('/jwks.json')
    ? { status: 200, body: JSON.stringify({ keys: [eigenSleutel.jwk] }) }
    : { status: 202, body: '{"notificatieId":"n-lokaal"}' }));
  github = await startStub(() => ({
    status: 200,
    body: JSON.stringify([
      { number: 12, title: 'Retentie', user: { type: 'User' } },
      { number: 11, title: 'Bump', user: { type: 'Bot' } },
      { number: 9, title: 'Webhook', user: { type: 'User' } },
    ]),
  }));
  manager = await startStub(() => ({ status: 200, body: JSON.stringify({ access_token: fscToken }) }));
  env = {
    WACHTWOORD: 'wachtwoord-x',
    TERUGMELDADRES: terugmeldadres,
    NMC_TEST_URL_PATROON: `${previews.url}/<deployment>`,
    NMC_TEST_GITHUB_API: github.url,
    NMC_TEST_OMGEVINGEN: JSON.stringify([{ id: 'lokaal', naam: 'Lokaal', nmcUrl: lokaal.url }]),
    NMC_TEST_VERBINDING: 'direct-met-token',
    NMC_TEST_FSC: JSON.stringify({ managerUrl: manager.url, outwayUrl: lokaal.url, outwayOin: '00000000000000002000' }),
    NMC_TEST_GRANT_HASH: '$1$3$grant-geheim',
    NMC_TEST_CALLBACK_TOKEN: 'callback-geheim',
  };
  mock = await startMock(env);
  assert.ok(mock.draait, mock.log());
});
after(async () => {
  for (const s of [previews, lokaal, github, manager]) s.stop();
  await mock.stop();
});

async function lever(doel: { url: string }, subject: string, s = sleutel): Promise<number> {
  const body = JSON.stringify([{ id: `e-${subject}`, subject, data: { nieuweStatus: 'bezorgd' } }]);
  const a = await fetch(`${doel.url}/events`, {
    method: 'POST', body,
    headers: { 'nmc-cursor': 'c1', authorization: `Bearer ${maakJwt(webhookClaims(`${terugmeldadres}/events`, body, 'c1'), s)}` },
  });
  return a.status;
}
async function roepAan(omgeving: string, aanroep: string, body = '{}') {
  const a = await fetch(`${mock.url}/api/nmc-test/aanroep`, { method: 'POST', headers: json, body: JSON.stringify({ omgeving, aanroep, body }) });
  const tekst = await a.text();
  return { status: a.status, tekst, uitkomst: JSON.parse(tekst) };
}

test('een levering direct na het starten klopt ook: de lijst wordt dan eerst opgehaald', async () => {
  const eigen = await startMock(env);
  try {
    assert.equal(await lever(eigen, 'n-1'), 204);
    const [event] = await (await fetch(`${eigen.url}/api/nmc-test/webhook`, { headers: inlog })).json();
    assert.deepEqual(event.omgevingen, ['latest', 'PR 12: Retentie']);
  } finally {
    await eigen.stop();
  }
});

test('de configuratie geeft latest, de pull requests en de eigen omgevingen, zonder geheimen', async () => {
  const tekst = await (await fetch(`${mock.url}/api/nmc-test/configuratie`, { headers: inlog })).text();
  const c = JSON.parse(tekst);
  assert.deepEqual(c.omgevingen, [
    { id: 'latest', naam: 'latest', nmcUrl: `${previews.url}/latest`, verbinding: 'direct-met-token', beschikbaar: true, ontbreekt: { 'chs-callback': 'NMC_TEST_CHS_CALLBACK_TOKEN_LATEST' } },
    { id: 'pr-12', naam: 'PR 12: Retentie', nmcUrl: `${previews.url}/pr-12`, verbinding: 'direct-met-token', beschikbaar: true, ontbreekt: { 'chs-callback': 'NMC_TEST_CHS_CALLBACK_TOKEN_PR_12' } },
    { id: 'pr-9', naam: 'PR 9: Webhook', nmcUrl: `${previews.url}/pr-9`, verbinding: 'direct-met-token', beschikbaar: false, ontbreekt: { 'chs-callback': 'NMC_TEST_CHS_CALLBACK_TOKEN_PR_9' } },
    { id: 'lokaal', naam: 'Lokaal', nmcUrl: lokaal.url, verbinding: 'direct', ontbreekt: { 'chs-callback': 'NMC_TEST_CHS_CALLBACK_TOKEN_LOKAAL' } },
  ]);
  assert.ok(c.lijst.opgehaaldOp);
  assert.equal(c.lijst.fout, undefined);
  assert.doesNotMatch(tekst, /geheim/);
});

test('de lijst is te verversen zonder herstart', async () => {
  const a = await fetch(`${mock.url}/api/nmc-test/omgevingen/verversen`, { method: 'POST', headers: json });
  assert.equal(a.status, 200);
  const { omgevingen, lijst } = await a.json();
  assert.equal(omgevingen.length, 4);
  assert.ok(lijst.opgehaaldOp);
});

test('een aanroep gaat naar het adres uit het patroon, met het gedeelde FSC-token en callback-token', async () => {
  const { uitkomst, tekst } = await roepAan('pr-12', 'decentraal');
  const v = previews.ontvangen.at(-1)!;
  assert.equal(v.url, '/pr-12/api/nmc/v1/decentraal/notificaties');
  assert.equal(v.headers['fsc-authorization'], `Bearer ${fscToken}`);
  assert.equal(uitkomst.zoalsVerwacht, true);
  const callback = await roepAan('pr-12', 'callback-delivered');
  assert.equal(callback.uitkomst.antwoord.status, 204);
  assert.doesNotMatch(tekst + callback.tekst + mock.log(), /geheim|eyJ/);
});

test('een andere naam, een onbekende pull request en een preview die niet antwoordt worden geweigerd', async () => {
  const eerder = previews.ontvangen.length;
  for (const id of ['stable', 'pr-999', 'pr-11', 'latest.kwaad.nl/', 'pr-1/../x']) assert.equal((await roepAan(id, 'decentraal')).status, 400, id);
  const { status, uitkomst } = await roepAan('pr-9', 'decentraal');
  assert.equal(status, 409);
  assert.match(uitkomst.fout, /PR 9/);
  assert.equal(previews.ontvangen.length, eerder);
});

test('de outway weigert zonder eigen grant-hash voor deze omgeving', async () => {
  const { status, uitkomst } = await roepAan('pr-12', 'fsc-outway');
  assert.equal(status, 409);
  assert.match(uitkomst.fout, /NMC_TEST_OUTWAY_GRANT_HASH_PR_12/);
});

test('een event noemt de omgeving waar de notificatie heen ging, ook als previews dezelfde sleutel hebben', async () => {
  await roepAan('pr-12', 'decentraal');
  assert.equal(await lever(mock, 'n-pr-12'), 204);
  assert.equal(await lever(mock, 'n-onbekend'), 204);
  assert.equal(await lever(mock, 'n-pr-12', eigenSleutel), 204);
  assert.equal(await lever(mock, 'n-x', maakSleutel('vreemd')), 401);
  const events = await (await fetch(`${mock.url}/api/nmc-test/webhook`, { headers: inlog })).json();
  assert.deepEqual(events.map((e: { omgevingen: string[] }) => e.omgevingen), [
    ['Lokaal'],
    ['latest', 'PR 12: Retentie'],
    ['PR 12: Retentie'],
  ]);
});

test('zonder GitHub werkt latest en zegt de configuratie wat er mis is', async () => {
  const dicht = await startStub(() => ({ status: 200 }));
  dicht.stop();
  const eigen = await startMock({ ...env, NMC_TEST_GITHUB_API: dicht.url });
  try {
    const c = await (await fetch(`${eigen.url}/api/nmc-test/configuratie`, { headers: inlog })).json();
    assert.deepEqual(c.omgevingen.map((o: { id: string }) => o.id), ['latest', 'lokaal']);
    assert.match(c.lijst.fout, /ECONNREFUSED/);
    assert.equal(c.lijst.opgehaaldOp, undefined);
    const a = await fetch(`${eigen.url}/api/nmc-test/aanroep`, { method: 'POST', headers: json, body: '{"omgeving":"latest","aanroep":"decentraal","body":"{}"}' });
    assert.equal((await a.json()).antwoord.status, 202);
  } finally {
    await eigen.stop();
  }
});

test('een eigen omgeving met hetzelfde id gaat voor op die uit het patroon', async () => {
  const eigen = await startMock({ ...env, NMC_TEST_OMGEVINGEN: JSON.stringify([{ id: 'pr-9', naam: 'Eigen 9', nmcUrl: lokaal.url }]) });
  try {
    const c = await (await fetch(`${eigen.url}/api/nmc-test/configuratie`, { headers: inlog })).json();
    assert.deepEqual(c.omgevingen.map((o: { naam: string }) => o.naam), ['latest', 'PR 12: Retentie', 'Eigen 9']);
  } finally {
    await eigen.stop();
  }
});

test('verversen met de hand laat een preview zien die net is gestart', async () => {
  const eigen = await startMock(env);
  const ververs = async () => {
    const a = await fetch(`${eigen.url}/api/nmc-test/omgevingen/verversen`, { method: 'POST', headers: json });
    const { omgevingen } = await a.json();
    return omgevingen.find((o: { id: string }) => o.id === 'pr-9').beschikbaar;
  };
  try {
    assert.equal(await ververs(), false);
    neer.delete('pr-9');
    assert.equal(await ververs(), true);
  } finally {
    neer.add('pr-9');
    await eigen.stop();
  }
});

test('de inway werkt voor een pull request met een eigen grant-hash', async () => {
  const eigen = await startMock({
    ...env,
    NMC_TEST_FSC: JSON.stringify({ managerUrl: manager.url, inwayUrl: lokaal.url, outwayOin: '00000000000000002000' }),
    NMC_TEST_GRANT_HASH_PR_12: '$1$3$eigen-grant',
  });
  try {
    await fetch(`${eigen.url}/api/nmc-test/configuratie`, { headers: inlog });
    const a = await fetch(`${eigen.url}/api/nmc-test/aanroep`, { method: 'POST', headers: json, body: '{"omgeving":"pr-12","aanroep":"fsc-inway","body":"{}"}' });
    assert.equal(a.status, 200, await a.clone().text());
    assert.match(manager.ontvangen.at(-1)!.body, /eigen-grant/);
    const v = lokaal.ontvangen.at(-1)!;
    assert.equal(v.headers['fsc-authorization'], `Bearer ${fscToken}`);
    assert.ok(v.headers['fsc-transaction-id']);
  } finally {
    await eigen.stop();
  }
});

test('een event krijgt niet de naam van latest als de preview waar de notificatie heen ging even niet antwoordt', async () => {
  const eigen = await startMock(env);
  try {
    await fetch(`${eigen.url}/api/nmc-test/configuratie`, { headers: inlog });
    const a = await fetch(`${eigen.url}/api/nmc-test/aanroep`, { method: 'POST', headers: json, body: '{"omgeving":"pr-12","aanroep":"decentraal","body":"{}"}' });
    assert.equal((await a.json()).antwoord.status, 202);
    neer.add('pr-12');
    await fetch(`${eigen.url}/api/nmc-test/omgevingen/verversen`, { method: 'POST', headers: json });
    assert.equal(await lever(eigen, 'n-pr-12'), 204);
    const [event] = await (await fetch(`${eigen.url}/api/nmc-test/webhook`, { headers: inlog })).json();
    assert.deepEqual(event.omgevingen, ['PR 12: Retentie']);
  } finally {
    neer.delete('pr-12');
    await eigen.stop();
  }
});

test('een event krijgt niet de naam van latest als de JWKS van de preview niet op te halen is', async () => {
  const eigen = await startMock(env);
  zonderJwks.add('pr-12');
  try {
    await fetch(`${eigen.url}/api/nmc-test/configuratie`, { headers: inlog });
    const a = await fetch(`${eigen.url}/api/nmc-test/aanroep`, { method: 'POST', headers: json, body: '{"omgeving":"pr-12","aanroep":"decentraal","body":"{}"}' });
    assert.equal((await a.json()).antwoord.status, 202);
    assert.equal(await lever(eigen, 'n-pr-12'), 204);
    const [event] = await (await fetch(`${eigen.url}/api/nmc-test/webhook`, { headers: inlog })).json();
    assert.deepEqual(event.omgevingen, ['PR 12: Retentie']);
  } finally {
    zonderJwks.delete('pr-12');
    await eigen.stop();
  }
});

// In dit proces, zodat de klok voorbij de wachttijd voor GitHub kan.
test('een event noemt het id van de pull request als die intussen gesloten is', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.mock.method(console, 'log', () => {});
  let pulls = [{ number: 12, title: 'Retentie', user: { type: 'User' } }];
  const eigenGithub = await startStub(() => ({ status: 200, body: JSON.stringify(pulls) }));
  const config = leesConfiguratie({
    WACHTWOORD: 'wachtwoord-x',
    TERUGMELDADRES: terugmeldadres,
    NMC_TEST_URL_PATROON: `${previews.url}/<deployment>`,
    NMC_TEST_GITHUB_API: eigenGithub.url,
  })!;
  const sectie = maakNmcSectie(config, 0, () => {});
  const server = createServer((req, res) => void sectie.verwerk(req, res, req.url!)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await fetch(`${url}/api/nmc-test/configuratie`);
    const a = await fetch(`${url}/api/nmc-test/aanroep`, { method: 'POST', headers: json, body: '{"omgeving":"pr-12","aanroep":"decentraal","body":"{}"}' });
    assert.equal((await a.json()).antwoord.status, 202);
    pulls = [];
    t.mock.timers.tick(61_000);
    const { omgevingen } = await (await fetch(`${url}/api/nmc-test/omgevingen/verversen`, { method: 'POST' })).json();
    assert.deepEqual(omgevingen.map((o: { id: string }) => o.id), ['latest']);
    assert.equal(await lever({ url }, 'n-pr-12'), 204);
    const [event] = await (await fetch(`${url}/api/nmc-test/webhook`)).json();
    assert.deepEqual(event.omgevingen, ['pr-12']);
  } finally {
    server.close();
    eigenGithub.stop();
  }
});
