import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { maakJwt, maakSleutel, startMock, startStub, webhookClaims } from './hulp.ts';

const inlog = { authorization: `Basic ${Buffer.from('fieldlab:wachtwoord-x').toString('base64')}` };
const sleutel = maakSleutel('k1');
const fscToken = maakJwt({ exp: Math.floor(Date.now() / 1000) + 600 }, maakSleutel('fsc'));
const notificatie = '{"emailAdres":"donald@testbv.nl","berichtType":"Demo template","berichtgegevens":{"voornaam":"Donald"}}';
const aangenomen = { status: 202, headers: { 'content-type': 'application/json', 'api-version': '0.3.0', 'x-intern': 'nee' }, body: '{"notificatieId":"n-1"}' };
const terugmeldadres = 'https://mock.example.nl';
const contactherstel = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const startbody = '{"identificatieType":"KVK","identificatieNummer":"68750110","emailAdres":"donald@testbv.nl","notificatieId":"0f9e8d7c-6b5a-4c3d-8e1f-2a3b4c5d6e7f","berichtsoort":"kennisgeving","notificatieStatus":"niet-bezorgbaar"}';

type Stub = Awaited<ReturnType<typeof startStub>>;
let nmc: Stub, manager: Stub, inway: Stub, outway: Stub, dicht: Stub;
let mock: Awaited<ReturnType<typeof startMock>>;

before(async () => {
  nmc = await startStub((v) => {
    if (v.url.endsWith('/jwks.json')) return { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'private, max-age=3600' }, body: JSON.stringify({ keys: [sleutel.jwk] }) };
    if (v.url.endsWith('/chs-callback')) return { status: v.headers.authorization === 'Bearer chs-geheim' ? 501 : 401, body: '{"status":501}' };
    if (v.url.startsWith('/api/nmc/v1/contactherstellen/')) return { status: 501, body: '{"title":"Niet geïmplementeerd","status":501}' };
    if (v.url === '/api/nmc/v1/contactherstellen') {
      return JSON.parse(v.body).identificatieNummer === '999996915'
        ? { status: 400, body: '{"status":400}' }
        : { status: 202, body: `{"contactherstelId":"${contactherstel}","alLopend":false}` };
    }
    if (v.url.endsWith('/notifynl-callback')) return { status: v.headers.authorization === 'Bearer callback-geheim' ? 204 : 401 };
    if (v.url.includes('cursor=onzin')) return { status: 400, body: '{"title":"Ongeldig","status":400}' };
    if (v.url.includes('/events')) return { status: 200, body: '{"events":[],"cursor":"c1"}' };
    return aangenomen;
  });
  manager = await startStub(() => ({ status: 200, body: JSON.stringify({ access_token: fscToken, token_type: 'bearer' }) }));
  inway = await startStub(() => aangenomen);
  outway = await startStub(() => aangenomen);
  dicht = await startStub(() => aangenomen);
  dicht.stop();
  const fsc = { managerUrl: manager.url, inwayUrl: inway.url, outwayUrl: outway.url, outwayOin: '00000000000000002000' };
  mock = await startMock({
    WACHTWOORD: 'wachtwoord-x',
    TERUGMELDADRES: terugmeldadres,
    NMC_TEST_OMGEVINGEN: JSON.stringify([
      { id: 'stable', naam: 'Stable', nmcUrl: nmc.url, fsc },
      { id: 'pr-135', naam: 'PR 135', nmcUrl: nmc.url, verbinding: 'direct-met-token', fsc },
      { id: 'dicht', naam: 'Dicht', nmcUrl: dicht.url },
    ]),
    NMC_TEST_CALLBACK_TOKEN_STABLE: 'callback-geheim',
    NMC_TEST_CHS_CALLBACK_TOKEN_STABLE: 'chs-geheim',
    NMC_TEST_GRANT_HASH_STABLE: '$1$3$grant-geheim',
    NMC_TEST_OUTWAY_GRANT_HASH_STABLE: '$1$3$outway-geheim',
    NMC_TEST_GRANT_HASH_PR_135: '$1$3$grant-geheim',
  });
  assert.ok(mock.draait, mock.log());
});
after(async () => {
  for (const s of [nmc, manager, inway, outway]) s.stop();
  await mock.stop();
});

async function roepAan(invoer: object, headers: Record<string, string> = {}) {
  const a = await fetch(`${mock.url}/api/nmc-test/aanroep`, {
    method: 'POST', headers: { ...inlog, 'content-type': 'application/json', ...headers }, body: JSON.stringify(invoer),
  });
  const tekst = await a.text();
  return { status: a.status, tekst, uitkomst: JSON.parse(tekst || '{}') };
}

test('zonder inlog is alleen health bereikbaar', async () => {
  for (const pad of ['/', '/nmc/notificaties', '/api/nmc-test/configuratie', '/api/nmc-test/webhook', '/api/instellingen']) {
    assert.equal((await fetch(mock.url + pad)).status, 401, pad);
  }
  const health = await fetch(`${mock.url}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'UP' });
});

test('de configuratie voor het scherm bevat omgevingen, tabs en aanroepen, en geen geheimen', async () => {
  const tekst = await (await fetch(`${mock.url}/api/nmc-test/configuratie`, { headers: inlog })).text();
  const c = JSON.parse(tekst);
  assert.deepEqual(c.omgevingen[0], { id: 'stable', naam: 'Stable', nmcUrl: nmc.url, verbinding: 'direct' });
  assert.equal(c.tabs.length, 7);
  assert.doesNotMatch(tekst, /geheim/);
});

test('een aanroep toont verzoek, status, headers, body en duur', async () => {
  const { uitkomst: u } = await roepAan({ omgeving: 'stable', aanroep: 'decentraal', body: notificatie });
  assert.equal(nmc.ontvangen.at(-1)!.body, notificatie);
  assert.equal(nmc.ontvangen.at(-1)!.headers['content-type'], 'application/json');
  assert.equal(u.verzoek.methode, 'POST');
  assert.equal(u.verzoek.url, `${nmc.url}/api/nmc/v1/decentraal/notificaties`);
  assert.equal(u.verzoek.body, notificatie);
  assert.equal(u.antwoord.status, 202);
  assert.deepEqual(u.antwoord.headers, { 'content-type': 'application/json', 'api-version': '0.3.0' });
  assert.equal(u.antwoord.body, '{"notificatieId":"n-1"}');
  assert.equal(typeof u.duurMs, 'number');
  assert.equal(u.verwacht, 202);
  assert.equal(u.zoalsVerwacht, true);
});

test('alleen bekende omgevingen, aanroepen en queryvelden', async () => {
  assert.equal((await roepAan({ omgeving: 'https://kwaad.example', aanroep: 'decentraal' })).status, 400);
  assert.equal((await roepAan({ omgeving: 'stable', aanroep: 'iets' })).status, 400);
  await roepAan({ omgeving: 'stable', aanroep: 'cursor-ongeldig', query: { cursor: 'onzin', url: 'x' } });
  assert.equal(nmc.ontvangen.at(-1)!.url, '/api/nmc/v1/notificaties/events?cursor=onzin');
});

test('een aanroep boven 2 MB krijgt 413 en gaat niet naar de NMC; net eronder wel', async () => {
  const eerder = nmc.ontvangen.length;
  const met = (opvulling: number) => roepAan({ omgeving: 'stable', aanroep: 'decentraal', body: 'x'.repeat(opvulling) });
  const leeg = JSON.stringify({ omgeving: 'stable', aanroep: 'decentraal', body: '' }).length;
  const te = await met(2 * 1024 * 1024 - leeg + 1);
  assert.equal(te.status, 413);
  assert.match(te.uitkomst.fout, /2 MB/);
  assert.equal(nmc.ontvangen.length, eerder);
  assert.equal((await met(2 * 1024 * 1024 - leeg)).status, 200);
  assert.equal(nmc.ontvangen.length, eerder + 1);
});

test('een leeg queryveld gaat niet mee', async () => {
  const { uitkomst } = await roepAan({ omgeving: 'stable', aanroep: 'wijzigingen-vervolg', query: { cursor: '', limiet: '100' } });
  assert.equal(nmc.ontvangen.at(-1)!.url, '/api/nmc/v1/notificaties/events?limiet=100');
  assert.equal(uitkomst.zoalsVerwacht, true);
});

test('een andere site kan geen aanroep versturen met de inlog van de browser', async () => {
  const eerder = nmc.ontvangen.length;
  const { status } = await roepAan({ omgeving: 'stable', aanroep: 'decentraal', body: notificatie }, { 'content-type': 'text/plain' });
  assert.equal(status, 415);
  assert.equal(nmc.ontvangen.length, eerder);
});

test('een onbereikbare omgeving geeft een fout in de uitkomst', async () => {
  const { uitkomst } = await roepAan({ omgeving: 'dicht', aanroep: 'decentraal', body: notificatie });
  assert.match(uitkomst.fout, /ECONNREFUSED/);
  assert.equal(uitkomst.zoalsVerwacht, false);
});

test('het callback-token gaat mee en blijft op de server', async () => {
  const zonder = await roepAan({ omgeving: 'stable', aanroep: 'callback-zonder-token', body: '{}' });
  assert.equal(zonder.uitkomst.antwoord.status, 401);
  const met = await roepAan({ omgeving: 'stable', aanroep: 'callback-delivered', body: '{}' });
  assert.equal(met.uitkomst.antwoord.status, 204);
  assert.doesNotMatch(met.tekst, /callback-geheim/);
  assert.equal(met.uitkomst.verzoek.headers.Authorization, 'Bearer (afgeschermd)');
  const { status, uitkomst } = await roepAan({ omgeving: 'dicht', aanroep: 'callback-delivered', body: '{}' });
  assert.equal(status, 409);
  assert.match(uitkomst.fout, /NMC_TEST_CALLBACK_TOKEN_DICHT/);
});

test('FSC-token ophalen: de server vult de grant-hash in, het token komt niet terug', async () => {
  const body = 'grant_type=client_credentials&scope={{grantHash}}&client_id={{outwayOin}}';
  const { uitkomst, tekst } = await roepAan({ omgeving: 'stable', aanroep: 'fsc-token', body });
  const v = manager.ontvangen.at(-1)!;
  assert.equal(v.url, '/v1/token');
  assert.equal(v.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(v.body)), { grant_type: 'client_credentials', scope: '$1$3$grant-geheim', client_id: '00000000000000002000' });
  assert.equal(uitkomst.antwoord.status, 200);
  assert.doesNotMatch(tekst, /eyJ|geheim/);
});

test('via de inway gaat het bewaarde token mee met een transactie-id', async () => {
  const eerder = manager.ontvangen.length;
  const { uitkomst, tekst } = await roepAan({ omgeving: 'stable', aanroep: 'fsc-inway', body: notificatie });
  const v = inway.ontvangen.at(-1)!;
  assert.equal(v.headers['fsc-authorization'], `Bearer ${fscToken}`);
  assert.match(String(v.headers['fsc-transaction-id']), /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(manager.ontvangen.length, eerder);
  assert.equal(uitkomst.zoalsVerwacht, true);
  assert.doesNotMatch(tekst, /eyJ/);
});

test('via de outway gaat alleen de grant-hash mee', async () => {
  const { tekst } = await roepAan({ omgeving: 'stable', aanroep: 'fsc-outway', body: notificatie });
  const v = outway.ontvangen.at(-1)!;
  assert.equal(v.headers['fsc-grant-hash'], '$1$3$outway-geheim');
  assert.equal(v.headers['fsc-authorization'], undefined);
  assert.doesNotMatch(tekst, /geheim/);
});

test('een omgeving met direct-met-token haalt zelf een token', async () => {
  const eerder = manager.ontvangen.length;
  await roepAan({ omgeving: 'pr-135', aanroep: 'jwks' });
  assert.equal(nmc.ontvangen.at(-1)!.headers['fsc-authorization'], `Bearer ${fscToken}`);
  assert.equal(manager.ontvangen.length, eerder + 1);
});

test('de configuratie noemt per omgeving het CHS-token dat ontbreekt, en de aanroep gaat dan niet weg', async () => {
  const c = await (await fetch(`${mock.url}/api/nmc-test/configuratie`, { headers: inlog })).json();
  const ontbreekt = Object.fromEntries(c.omgevingen.map((o: { id: string; ontbreekt?: unknown }) => [o.id, o.ontbreekt]));
  assert.deepEqual(ontbreekt, { stable: undefined, 'pr-135': { 'chs-callback': 'NMC_TEST_CHS_CALLBACK_TOKEN_PR_135' }, dicht: { 'chs-callback': 'NMC_TEST_CHS_CALLBACK_TOKEN_DICHT' } });
  const eerder = nmc.ontvangen.length;
  const { status, uitkomst } = await roepAan({ omgeving: 'pr-135', aanroep: 'chs-callback', body: '{}' });
  assert.equal(status, 409);
  assert.match(uitkomst.fout, /NMC_TEST_CHS_CALLBACK_TOKEN_PR_135/);
  assert.equal(nmc.ontvangen.length, eerder);
});

test('de CHS-terugmelding gaat rechtstreeks met het CHS-token, dat op de server blijft; 501 telt als verwacht', async () => {
  const zonder = await roepAan({ omgeving: 'stable', aanroep: 'chs-callback-zonder-token', body: '{}' });
  assert.equal(zonder.uitkomst.antwoord.status, 401);
  assert.equal(zonder.uitkomst.zoalsVerwacht, true);
  assert.equal(nmc.ontvangen.at(-1)!.headers.authorization, undefined);
  // pr-135 gaat met een FSC-token naar de NMC; de terugmelding niet.
  const met = await roepAan({ omgeving: 'stable', aanroep: 'chs-callback', body: `{"contactherstelId":"${contactherstel}","status":"afgeleverd"}` });
  assert.equal(nmc.ontvangen.at(-1)!.url, '/api/nmc/v1/chs-callback');
  assert.equal(nmc.ontvangen.at(-1)!.headers.authorization, 'Bearer chs-geheim');
  assert.equal(nmc.ontvangen.at(-1)!.headers['fsc-authorization'], undefined);
  assert.equal(met.uitkomst.antwoord.status, 501);
  assert.equal(met.uitkomst.zoalsVerwacht, true);
  assert.equal(met.uitkomst.nogNietVerwerkt, true);
  assert.equal(met.uitkomst.verzoek.headers.Authorization, 'Bearer (afgeschermd)');
  assert.doesNotMatch(met.tekst, /chs-geheim/);
});

test('contactherstel starten gaat via de verbinding van de omgeving en geeft het contactherstel-id terug', async () => {
  const { uitkomst } = await roepAan({ omgeving: 'pr-135', aanroep: 'contactherstel-starten', body: startbody });
  const ontvangen = nmc.ontvangen.at(-1)!;
  assert.equal(ontvangen.methode, 'POST');
  assert.equal(ontvangen.url, '/api/nmc/v1/contactherstellen');
  assert.equal(ontvangen.headers['fsc-authorization'], `Bearer ${fscToken}`);
  assert.equal(ontvangen.body, startbody);
  assert.equal(uitkomst.antwoord.status, 202);
  assert.equal(JSON.parse(uitkomst.antwoord.body).contactherstelId, contactherstel);
  assert.equal(uitkomst.zoalsVerwacht, true);
  assert.equal(uitkomst.nogNietVerwerkt, undefined);
  const zonderProfiel = await roepAan({ omgeving: 'stable', aanroep: 'contactherstel-zonder-profiel', body: startbody.replace('68750110', '999996915') });
  assert.equal(zonderProfiel.uitkomst.antwoord.status, 400);
  assert.equal(zonderProfiel.uitkomst.zoalsVerwacht, true);
});

test('opvragen en bijwerken zetten het contactherstel-id in het pad; zonder UUID gaat er niets weg', async () => {
  const opvragen = await roepAan({ omgeving: 'stable', aanroep: 'contactherstel-opvragen', padwaarden: { contactherstelId: contactherstel } });
  assert.equal(nmc.ontvangen.at(-1)!.methode, 'GET');
  assert.equal(nmc.ontvangen.at(-1)!.url, `/api/nmc/v1/contactherstellen/${contactherstel}`);
  assert.equal(opvragen.uitkomst.antwoord.status, 501);
  assert.equal(opvragen.uitkomst.zoalsVerwacht, true);
  assert.equal(opvragen.uitkomst.nogNietVerwerkt, true);
  const afronden = await roepAan({ omgeving: 'stable', aanroep: 'contactherstel-afronden', body: '{"status":"afgerond"}', padwaarden: { contactherstelId: contactherstel } });
  assert.equal(nmc.ontvangen.at(-1)!.methode, 'PATCH');
  assert.equal(nmc.ontvangen.at(-1)!.body, '{"status":"afgerond"}');
  assert.equal(afronden.uitkomst.zoalsVerwacht, true);
  const eerder = nmc.ontvangen.length;
  for (const padwaarden of [{}, { contactherstelId: '' }, { contactherstelId: '../events' }]) {
    assert.equal((await roepAan({ omgeving: 'stable', aanroep: 'contactherstel-intrekken', body: '{}', padwaarden })).status, 400);
  }
  assert.equal(nmc.ontvangen.length, eerder);
});

test('het log toont contactherstel zonder CHS-token, identificatienummer en e-mailadres', () => {
  const regels = mock.log().split('\n').filter((r) => r.startsWith('{')).map((r) => JSON.parse(r));
  assert.ok(regels.some((r) => r.aanroep === 'contactherstel-starten' && r.antwoord?.contactherstelId === contactherstel));
  assert.ok(regels.some((r) => r.aanroep === 'contactherstel-starten' && r.verzoek?.identificatieNummer === '•••' && r.verzoek?.emailAdres === '•••'));
  assert.ok(regels.some((r) => r.aanroep === 'chs-callback' && r.status === 501));
  assert.doesNotMatch(mock.log(), /chs-geheim|donald|68750110|999996915/);
});

test('een ondertekende levering komt in de lijst, nieuwste eerst; een andere niet', async () => {
  const lever = async (body: string, jwt?: string) =>
    (await fetch(`${mock.url}/events`, {
      method: 'POST', body,
      headers: { 'content-type': 'application/cloudevents-batch+json', 'nmc-cursor': 'c1', ...(jwt ? { authorization: `Bearer ${jwt}` } : {}) },
    })).status;
  // Een notificatie die de mock niet zelf verstuurde; alleen de sleutel zegt dan waar het event vandaan komt.
  const event = (id: string) => ({ id, subject: 'n-elders', data: { nieuweStatus: 'bezorgd', versie: 1 } });
  const geldig = (body: string) => lever(body, maakJwt(webhookClaims(`${terugmeldadres}/events`, body, 'c1'), sleutel));

  assert.equal(await lever('[{"id":"vals"}]'), 401);
  assert.equal(await geldig('{"geen":"lijst"}'), 400);
  assert.equal(await geldig(JSON.stringify([event('e1'), event('e2')])), 204);
  assert.equal(await geldig(JSON.stringify([event('e2'), event('e3')])), 204);
  assert.equal(await lever('x'.repeat(1_100_000)), 413);

  const lijst = await (await fetch(`${mock.url}/api/nmc-test/webhook`, { headers: inlog })).json();
  assert.deepEqual(lijst.map((l: { event: { id: string } }) => l.event.id), ['e3', 'e2', 'e2', 'e1']);
  assert.deepEqual(lijst.map((l: { dubbel: boolean }) => l.dubbel), [false, true, false, false]);
  assert.equal(lijst[0].cursor, 'c1');
  assert.deepEqual(lijst[0].omgevingen, ['Stable', 'PR 135']);
});

test('de testlevering met een ongeldige handtekening wordt geweigerd', async () => {
  const { uitkomst } = await roepAan({ omgeving: 'stable', aanroep: 'webhook-ongeldig', body: '[]' });
  assert.equal(uitkomst.antwoord.status, 401);
  assert.equal(uitkomst.zoalsVerwacht, true);
});

test('het log noemt uitgaand en inkomend verkeer, zonder tokens en persoonsgegevens', () => {
  const regels = mock.log().split('\n').filter((r) => r.startsWith('{')).map((r) => JSON.parse(r));
  assert.ok(regels.some((r) => r.richting === 'uit' && r.aanroep === 'decentraal' && r.status === 202));
  assert.ok(regels.some((r) => r.richting === 'uit' && r.aanroep === 'fsc-token'));
  assert.ok(regels.some((r) => r.richting === 'in' && r.status === 204));
  assert.ok(regels.some((r) => r.richting === 'in' && r.status === 401 && r.reden));
  assert.doesNotMatch(mock.log(), /geheim|eyJ|donald|Donald|wachtwoord-x/);
});

test('elke aanroep naar de manager staat in het log, ook als de server zelf een token haalt', () => {
  const regels = mock.log().split('\n').filter((r) => r.startsWith('{')).map((r) => JSON.parse(r));
  const naarManager = regels.filter((r) => r.richting === 'uit' && String(r.url).endsWith('/v1/token'));
  assert.ok(manager.ontvangen.length > 1);
  assert.equal(naarManager.length, manager.ontvangen.length);
});

test('ook een mislukte aanroep naar de manager staat in het log, zonder geheimen', async () => {
  const weigert = await startStub(() => ({ status: 400, body: '{"error":"invalid_scope"}' }));
  const omgeving = (id: string, managerUrl: string) =>
    ({ id, nmcUrl: nmc.url, verbinding: 'direct-met-token', fsc: { managerUrl, outwayOin: '00000000000000002000' } });
  const eigen = await startMock({
    WACHTWOORD: 'wachtwoord-x',
    TERUGMELDADRES: terugmeldadres,
    NMC_TEST_OMGEVINGEN: JSON.stringify([omgeving('weigert', weigert.url), omgeving('dicht', dicht.url)]),
    NMC_TEST_GRANT_HASH_WEIGERT: '$1$3$grant-geheim',
    NMC_TEST_GRANT_HASH_DICHT: '$1$3$grant-geheim',
  });
  try {
    for (const id of ['weigert', 'dicht']) {
      await fetch(`${eigen.url}/api/nmc-test/aanroep`, {
        method: 'POST', headers: { ...inlog, 'content-type': 'application/json' }, body: JSON.stringify({ omgeving: id, aanroep: 'jwks' }),
      });
    }
    const regels = eigen.log().split('\n').filter((r) => r.startsWith('{')).map((r) => JSON.parse(r));
    const naarManager = regels.filter((r) => String(r.url).endsWith('/v1/token'));
    assert.deepEqual(naarManager.map((r) => [r.richting, r.omgeving, r.url, r.status]), [
      ['uit', 'weigert', `${weigert.url}/v1/token`, 400],
      ['uit', 'dicht', `${dicht.url}/v1/token`, undefined],
    ]);
    assert.ok(naarManager.every((r) => typeof r.duurMs === 'number' && r.fout));
    assert.doesNotMatch(eigen.log(), /geheim/);
  } finally {
    weigert.stop();
    await eigen.stop();
  }
});

test('een manager die niet antwoordt houdt een levering van een andere omgeving niet op', async () => {
  const stil = createServer(() => {}).listen(0, '127.0.0.1');
  await once(stil, 'listening');
  const managerUrl = `http://127.0.0.1:${(stil.address() as AddressInfo).port}`;
  const eigen = await startMock({
    WACHTWOORD: 'wachtwoord-x',
    TERUGMELDADRES: terugmeldadres,
    NMC_TEST_OMGEVINGEN: JSON.stringify([
      { id: 'goed', nmcUrl: nmc.url },
      { id: 'stil', nmcUrl: nmc.url, verbinding: 'direct-met-token', fsc: { managerUrl, outwayOin: '00000000000000002000' } },
    ]),
    NMC_TEST_GRANT_HASH_STIL: '$1$3$grant-geheim',
  });
  try {
    const begin = performance.now();
    const { status } = await fetch(`${eigen.url}/events`, {
      method: 'POST', body: '[]',
      headers: { 'nmc-cursor': 'c1', authorization: `Bearer ${maakJwt(webhookClaims(`${terugmeldadres}/events`, '[]', 'c1'), sleutel)}` },
    });
    const duurMs = performance.now() - begin;
    assert.equal(status, 204);
    // Token en JWKS hebben elk ten hoogste de helft van de tijd; hier verloopt alleen het token.
    assert.ok(duurMs < 5_000, `duurde ${Math.round(duurMs)} ms`);
  } finally {
    await eigen.stop();
    stil.close();
  }
});

test('elke tab heeft een eigen adres', async () => {
  const dev = await startMock({ WACHTWOORD: 'wachtwoord-x' }, ['--dev']);
  try {
    for (const tab of ['notificaties', 'wijzigingen', 'webhook', 'notifynl-callback', 'fsc', 'contactherstel']) {
      const a = await fetch(`${dev.url}/nmc/${tab}`, { headers: inlog });
      assert.equal(a.status, 200, tab);
      assert.match(await a.text(), /src\/nmc\.ts/);
    }
    assert.equal((await fetch(`${dev.url}/nmc/bestaat-niet`, { headers: inlog })).status, 404);
  } finally {
    await dev.stop();
  }
});

test('zonder configuratie blijft de demo zoals hij was', async () => {
  const demo = await startMock({});
  try {
    const a = await fetch(`${demo.url}/events`, { method: 'POST', body: '{"type":"x"}' });
    assert.equal(a.status, 204);
    const logboek = await (await fetch(`${demo.url}/api/logboek`)).json();
    assert.deepEqual(logboek[0].verzoek, { methode: 'POST', url: '/events', body: { type: 'x' } });
    assert.equal((await fetch(`${demo.url}/api/nmc-test/configuratie`)).status, 404);
  } finally {
    await demo.stop();
  }
});

test('de server start niet met een testsectie zonder inlog', async () => {
  const zonder = await startMock({ TERUGMELDADRES: terugmeldadres, NMC_TEST_OMGEVINGEN: '[{"id":"a","nmcUrl":"http://localhost"}]' });
  assert.equal(zonder.draait, false);
  assert.match(zonder.log(), /WACHTWOORD is verplicht/);
});
