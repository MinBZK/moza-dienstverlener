import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyVoorLog, tekstVoorLog, zonderGeheimen } from '../nmc/masker.ts';

test('het log bevat geen persoonsgegevens uit een aanvraag', () => {
  const log = JSON.stringify(bodyVoorLog(JSON.stringify({
    identificatieType: 'BSN',
    identificatieNummer: '999996915',
    emailAdres: 'donald@testbv.nl',
    berichtType: 'Demo template',
    berichtgegevens: { voornaam: 'Donald', status: 'Donald' },
    onbekendVeld: 'Donald Duck',
    nummer: 999996915,
  })));
  assert.doesNotMatch(log, /Donald|donald|999996915/);
  assert.match(log, /Demo template/);
  assert.match(log, /"identificatieType":"BSN"/);
});

test('het log houdt de velden van een event en een probleem leesbaar', () => {
  const id = '12345678-6d7e-4b1a-9c3e-2f1d0b8a7e65';
  const event = [{ id, subject: id, sequence: '0000000000000000003', data: { nieuweStatus: 'bezorgd', versie: 3 } }];
  assert.deepEqual(bodyVoorLog(JSON.stringify(event)), event);
  assert.deepEqual(bodyVoorLog('{"title":"Fout","status":400,"detail":"donald@testbv.nl is ongeldig"}'),
    { title: 'Fout', status: 400, detail: '••• is ongeldig' });
});

test('een body die geen JSON is komt niet in het log', () => {
  assert.equal(bodyVoorLog('Donald'), '(geen JSON, 6 tekens)');
  assert.equal(bodyVoorLog(''), undefined);
});

test('een adres of nummer in vrije tekst wordt afgeschermd', () => {
  assert.equal(tekstVoorLog('/events?cursor=donald%40testbv.nl'), '/events?cursor=•••');
  assert.equal(tekstVoorLog('nummer 68750110'), 'nummer •••');
});

test('een telefoonnummer wordt afgeschermd, een volgnummer niet', () => {
  for (const nummer of ['0612345678', '+31612345678', '0031612345678', '06-12345678', '070-1234567', '+31 6 12345678']) {
    const log = JSON.stringify(bodyVoorLog(JSON.stringify({ detail: `nummer ${nummer} is ongeldig` })));
    assert.doesNotMatch(log, /\d{6}/, nummer);
    assert.match(log, /is ongeldig/);
  }
  assert.equal(tekstVoorLog('0000000000000000003'), '0000000000000000003');
});

test('een identificatienummer als JSON-getal wordt ook in een leesbaar veld afgeschermd', () => {
  assert.deepEqual(bodyVoorLog('{"id":999996915,"status":400,"expires_in":300}'), { id: '•••', status: 400, expires_in: 300 });
});

test('een geheim verdwijnt ook in de vorm waarin het in een formulier staat', () => {
  assert.equal(zonderGeheimen('scope=%241%244%24ab%2Bc%2Fd%3D&x=1', ['$1$4$ab+c/d=']), 'scope=(afgeschermd)&x=1');
});

test('geheimen en tokens verdwijnen uit een antwoord', () => {
  const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJleHAiOjF9.c2ln';
  assert.equal(zonderGeheimen(`fout bij mijn-geheim en ${jwt}`, ['mijn-geheim', '']), 'fout bij (afgeschermd) en (afgeschermd)');
  const token = JSON.parse(zonderGeheimen('{"access_token":"ondoorzichtig","token_type":"bearer","expires_in":300}', []));
  assert.deepEqual(token, { access_token: '(afgeschermd)', token_type: 'bearer', expires_in: 300 });
});

function duur(werk: () => void): number {
  const start = performance.now();
  werk();
  return performance.now() - start;
}

test('een lange waarde houdt de server niet op bij het afschermen voor het log', () => {
  const lang = 'a'.repeat(200_000);
  assert.ok(duur(() => assert.equal(tekstVoorLog(lang), lang)) < 1000);
  const groot = 'a'.repeat(1_000_000);
  assert.ok(duur(() => assert.equal(tekstVoorLog(`${groot} ${groot}@testbv.nl`), `${groot} •••`)) < 1000);
});

test('een antwoord vol beginnetjes van een JWT houdt de server niet op', () => {
  const klein = 'eyJ'.repeat(50_000);
  assert.ok(duur(() => assert.equal(zonderGeheimen(klein, []), klein)) < 500);
  const groot = 'eyJ'.repeat(1_000_000);
  assert.ok(duur(() => assert.equal(zonderGeheimen(groot, []), groot)) < 1000);
});

test('een JWT direct na andere tekens verdwijnt ook', () => {
  const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJleHAiOjF9.c2ln';
  assert.equal(zonderGeheimen(`Bearer%20${jwt}`, []), 'Bearer%20(afgeschermd)');
  assert.equal(zonderGeheimen(`eyJx ${jwt}`, []), 'eyJx (afgeschermd)');
  assert.equal(zonderGeheimen(`a.${jwt}`, []), 'a.(afgeschermd)');
});
