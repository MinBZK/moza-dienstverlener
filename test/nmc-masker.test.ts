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

test('het log toont een contactherstel zonder de ontvanger', () => {
  const id = '12345678-6d7e-4b1a-9c3e-2f1d0b8a7e65';
  const log = bodyVoorLog(JSON.stringify({
    identificatieType: 'KVK', identificatieNummer: '68750110', emailAdres: 'donald@testbv.nl',
    notificatieId: id, berichtsoort: 'kennisgeving', notificatieStatus: 'niet-bezorgbaar',
  }));
  assert.deepEqual(log, {
    identificatieType: 'KVK', identificatieNummer: '•••', emailAdres: '•••',
    notificatieId: id, berichtsoort: 'kennisgeving', notificatieStatus: 'niet-bezorgbaar',
  });
  assert.deepEqual(bodyVoorLog(`{"contactherstelId":"${id}","alLopend":false}`), { contactherstelId: id, alLopend: false });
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

test('een nummer in korte groepen of vast aan een woord wordt afgeschermd', () => {
  const detail = (tekst: string) => (bodyVoorLog(JSON.stringify({ detail: tekst })) as { detail: string }).detail;
  assert.equal(detail('nummer 06 1234 5678 is ongeldig'), 'nummer ••• is ongeldig');
  assert.equal(detail('nummer +31-6-12345678 is ongeldig'), 'nummer +••• is ongeldig');
  assert.equal(detail('bsn-999996915 is ongeldig'), 'bsn-••• is ongeldig');
  for (const nummer of ['06 12 34 56 78', '+31 (0)6 1234 5678', '9999 96 915', 'bsn999996915', 'bsn_999996915', '999996915-bsn', '999996915bsn']) {
    assert.doesNotMatch(detail(`nummer ${nummer} is ongeldig`), /\d{2}/, nummer);
  }
  assert.equal(detail('400 06 1234 5678 999996915'), '•••');
  assert.equal(detail('2026-12-15 06 1234 5678'), '2026-12-15 •••');
});

test('ids, tijden, cursors en volgnummers in vrije tekst blijven leesbaar', () => {
  const leesbaar = [
    '12345678-1234-4234-8234-123456789012',
    'notificatie 400 12345678-6d7e-4b1a-9c3e-2f1d0b8a7e65 400',
    '2026-12-15T10:11:12.123456789Z', '2026-12-15T10:11:12+01:00', 'op 2026-12-15 10:11:12 400', '2026-12-15 400 500',
    'sequence 0000000000000000003 400', 'status 400 na 3 van 500 events',
    'http://192.168.100.10:8081/api/nmc/v1',
    ...[1, 42, 1042, 99_999_999, 1_234_567_890].map((n) => Buffer.from(`1:${n}:${n * 7}`).toString('base64url')),
  ];
  for (const tekst of leesbaar) assert.equal(tekstVoorLog(tekst), tekst);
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

test('lange reeksen cijfers en groepen houden de server niet op', () => {
  for (const deel of ['1', '1 ', '1-', 'a1', '1a ', '1234 ', '12345678-', '2026-12-15 ', '1 - ', '12345678a1 ']) {
    const groot = deel.repeat(1_000_000 / deel.length);
    assert.ok(duur(() => tekstVoorLog(groot)) < 1000, deel);
    assert.ok(duur(() => tekstVoorLog(`${groot}a1`)) < 1000, `${deel} met einde`);
  }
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
