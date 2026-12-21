import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aanroepen, tabs, zoalsVerwacht } from '../nmc/aanroepen.ts';
import { bewaar, maakWaardenopslag, vulBodyIn, vulQueryIn } from '../nmc/invullen.ts';

const vind = (id: string) => aanroepen.find((a) => a.id === id)!;
const json = (id: string, waarden = {}) => JSON.parse(vulBodyIn(vind(id), waarden)!);

test('er zijn zeven tabs en elke aanroep hoort bij een tab', () => {
  assert.deepEqual(tabs.map((t) => t.id), ['notificaties', 'wijzigingen', 'webhook', 'notifynl-callback', 'fsc', 'contactherstel', 'use-cases']);
  for (const a of aanroepen) assert.ok(tabs.some((t) => t.id === a.tab), a.id);
  assert.equal(new Set(aanroepen.map((a) => a.id)).size, aanroepen.length);
});

test('paden en velden volgen de spec waar Bruno afwijkt', () => {
  assert.equal(vind('wijzigingen-begin').pad, '/api/nmc/v1/notificaties/events');
  assert.equal(vind('bevestiging').pad, '/api/nmc/v1/notificaties/events/bevestiging');
  assert.equal('dienstverlener' in json('centraal'), false);
});

test('de verwachte statussen', () => {
  const status = Object.fromEntries(aanroepen.map((a) => [a.id, a.verwacht]));
  assert.deepEqual(status, {
    centraal: 202, decentraal: 202, 'centraal-onbekend': 202,
    'wijzigingen-begin': 200, 'wijzigingen-vervolg': 200, bevestiging: 204, 'bevestiging-oud': 204,
    'cursor-ongeldig': 400, 'cursor-vervallen': 410,
    jwks: 200, 'webhook-ongeldig': 401,
    'callback-zonder-token': 401, 'callback-delivered': 204, 'callback-herhaling': 204, 'callback-permanent-failure': 204,
    'fsc-token': 200, 'fsc-inway': 202, 'fsc-outway': 202,
    'contactherstel-starten': 202, 'contactherstel-zonder-profiel': 400, 'contactherstel-opvragen': 200,
    'contactherstel-afronden': 200, 'contactherstel-intrekken': 200, 'chs-callback-zonder-token': 401, 'chs-callback': 204,
  });
});

test('een notificatieId uit het antwoord wordt bewaard', () => {
  const w = bewaar({}, vind('centraal'), '', { status: 202, body: '{"notificatieId":"n-1"}' });
  assert.equal(w.notificatieId, 'n-1');
  assert.equal(vulQueryIn(vind('wijzigingen-vervolg'), w).limiet, '100');
});

test('de cursor loopt door en vult de vervolgaanroepen', () => {
  let w = bewaar({}, vind('wijzigingen-begin'), '', { status: 200, body: '{"events":[],"cursor":"c1"}' });
  w = bewaar(w, vind('wijzigingen-vervolg'), '', { status: 200, body: '{"events":[],"cursor":"c2"}' });
  assert.equal(vulQueryIn(vind('wijzigingen-vervolg'), w).cursor, 'c2');
  assert.equal(json('bevestiging', w).cursor, 'c2');
  assert.equal(json('bevestiging-oud', w).cursor, 'c1');
});

test('een fout antwoord of een antwoord zonder cursor laat de cursor staan', () => {
  const w = { cursor: 'c1' };
  assert.deepEqual(bewaar(w, vind('wijzigingen-vervolg'), '', { status: 410, body: '{"cursor":"x"}' }), w);
  assert.deepEqual(bewaar(w, vind('wijzigingen-vervolg'), '', { status: 200, body: '{"events":[]}' }), w);
  assert.deepEqual(bewaar(w, vind('wijzigingen-vervolg'), '', { status: 200, body: 'geen json' }), w);
});

test('de herhaling stuurt exact de laatst bezorgde receipt', () => {
  const ids = { notifyId: 'n"1', pogingId: 'p1' };
  const verstuurd = vulBodyIn(vind('callback-delivered'), ids)!;
  assert.equal(JSON.parse(verstuurd).id, 'n"1');
  assert.ok(!Number.isNaN(Date.parse(JSON.parse(verstuurd).completed_at)));
  const w = bewaar(ids, vind('callback-delivered'), verstuurd, { status: 204, body: '' });
  assert.equal(vulBodyIn(vind('callback-herhaling'), w), verstuurd);
});

test('bij een gewijzigde waarde worden alleen de velden gevuld die haar gebruiken', () => {
  assert.deepEqual(vulQueryIn(vind('wijzigingen-vervolg'), { cursor: 'c2' }, ['cursor']), { cursor: 'c2' });
  assert.deepEqual(vulQueryIn(vind('wijzigingen-begin'), { cursor: 'c2' }, ['cursor', 'beginCursor']), {});
  assert.equal(vulBodyIn(vind('decentraal'), { notificatieId: 'n-1' }, ['notificatieId']), undefined);
  assert.equal(vulBodyIn(vind('callback-delivered'), { receipt: '{}' }, ['receipt']), undefined);
  assert.equal(JSON.parse(vulBodyIn(vind('bevestiging'), { cursor: 'c2' }, ['cursor'])!).cursor, 'c2');
});

test('een bewaarde receipt wordt alleen opnieuw gevuld als de receipt zelf wijzigt', () => {
  const herhaling = vind('callback-herhaling');
  assert.equal(vulBodyIn(herhaling, { receipt: '{"id":"1"}', pogingId: 'p2' }, ['pogingId']), undefined);
  assert.equal(vulBodyIn(herhaling, { receipt: '{"id":"1"}' }, ['receipt']), '{"id":"1"}');
  assert.equal(JSON.parse(vulBodyIn(herhaling, { pogingId: 'p2' }, ['pogingId'])!).reference, 'p2');
});

test('contactherstel starten volgt het contract en vult de notificatieId van een eerdere aanroep in', () => {
  const body = json('contactherstel-starten', { notificatieId: 'n-1' });
  assert.deepEqual(Object.keys(body).sort(), ['berichtsoort', 'emailAdres', 'identificatieNummer', 'identificatieType', 'notificatieId', 'notificatieStatus']);
  assert.equal(body.notificatieId, 'n-1');
  assert.equal(body.notificatieStatus, 'niet-bezorgbaar');
  assert.equal(json('contactherstel-zonder-profiel', { notificatieId: 'n-1' }).identificatieNummer, '999996915');
  assert.equal(vind('contactherstel-starten').pad, '/api/nmc/v1/contactherstellen');
  assert.equal(vind('contactherstel-starten').route, 'dienstverlener');
});

test('de contactherstelId uit het startantwoord wordt bewaard en gaat naar opvragen, bijwerken en de terugmelding', () => {
  const w = bewaar({ notificatieId: 'n-1' }, vind('contactherstel-starten'), '', { status: 202, body: '{"contactherstelId":"c-1","alLopend":false}' });
  assert.deepEqual(w, { notificatieId: 'n-1', contactherstelId: 'c-1' });
  for (const id of ['contactherstel-opvragen', 'contactherstel-afronden', 'contactherstel-intrekken']) {
    assert.equal(vind(id).pad, '/api/nmc/v1/contactherstellen/{contactherstelId}', id);
    assert.ok(vind(id).invulvelden?.contactherstelId, id);
  }
  assert.equal(vind('contactherstel-opvragen').methode, 'GET');
  assert.equal(json('contactherstel-afronden').status, 'afgerond');
  assert.equal(json('contactherstel-intrekken').status, 'ingetrokken');
  assert.equal(json('chs-callback', w).contactherstelId, 'c-1');
  // Een fout antwoord laat de bewaarde id staan.
  assert.deepEqual(bewaar(w, vind('contactherstel-starten'), '', { status: 400, body: '{"contactherstelId":"c-2"}' }), w);
});

test('de terugmelding van de CHS gaat rechtstreeks, met en zonder token', () => {
  assert.equal(vind('chs-callback').route, 'chs');
  assert.equal(vind('chs-callback').metChsToken, true);
  assert.equal(vind('chs-callback-zonder-token').route, 'chs');
  assert.equal(vind('chs-callback-zonder-token').metChsToken, undefined);
  assert.equal(vind('chs-callback').pad, '/api/nmc/v1/chs-callback');
});

test('waar de NMC nog 501 geeft, tellen 501 en de status uit het contract als verwacht', () => {
  for (const id of ['contactherstel-opvragen', 'contactherstel-afronden', 'contactherstel-intrekken', 'chs-callback']) {
    assert.equal(zoalsVerwacht(vind(id), vind(id).verwacht), true, id);
    assert.equal(zoalsVerwacht(vind(id), 501), true, id);
    assert.equal(zoalsVerwacht(vind(id), 404), false, id);
  }
  assert.equal(zoalsVerwacht(vind('contactherstel-starten'), 501), false);
  assert.equal(zoalsVerwacht(vind('chs-callback-zonder-token'), 501), false);
  assert.equal(zoalsVerwacht(vind('decentraal'), 501), false);
  assert.equal(zoalsVerwacht(vind('decentraal'), undefined), false);
});

// Een nagebootste localStorage.
function opslag(begin: Record<string, string> = {}) {
  const items = new Map(Object.entries(begin));
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, w: string) => void items.set(k, w) };
}

test('ids en cursors gaan per omgeving naar de opslag van de browser, de receipt niet', () => {
  const o = opslag();
  const waarden = maakWaardenopslag(o);
  const receipt = '{"to":"iemand@example.nl","status":"delivered"}';
  waarden.schrijf('stable', { notificatieId: 'n-1', cursor: 'c-1', receipt });
  assert.deepEqual(JSON.parse(o.items.get('nmc-test:stable')!), { notificatieId: 'n-1', cursor: 'c-1' });
  assert.ok(![...o.items.values()].some((w) => w.includes('iemand@example.nl')));
  assert.deepEqual(waarden.lees('stable'), { notificatieId: 'n-1', cursor: 'c-1', receipt });
  assert.deepEqual(waarden.lees('pr-1'), {});
});

test('na herladen is de receipt weg, en een receipt uit een oude opslag telt niet mee', () => {
  const o = opslag({ 'nmc-test:stable': '{"cursor":"c-1","receipt":"oud"}' });
  assert.deepEqual(maakWaardenopslag(o).lees('stable'), { cursor: 'c-1' });
  const eerder = maakWaardenopslag(o);
  eerder.schrijf('stable', { cursor: 'c-2', receipt: 'nieuw' });
  assert.deepEqual(maakWaardenopslag(o).lees('stable'), { cursor: 'c-2' });
  eerder.schrijf('stable', { cursor: 'c-3' });
  assert.deepEqual(eerder.lees('stable'), { cursor: 'c-3' });
});

test('een onleesbare opslag geeft lege waarden', () => {
  assert.deepEqual(maakWaardenopslag(opslag({ 'nmc-test:stable': '{kapot' })).lees('stable'), {});
  assert.deepEqual(maakWaardenopslag(opslag({ 'nmc-test:stable': 'null' })).lees('stable'), {});
});
