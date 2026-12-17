import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aanroepen, tabs } from '../nmc/aanroepen.ts';
import { bewaar, maakWaardenopslag, vulBodyIn, vulQueryIn } from '../nmc/invullen.ts';

const vind = (id: string) => aanroepen.find((a) => a.id === id)!;
const json = (id: string, waarden = {}) => JSON.parse(vulBodyIn(vind(id), waarden)!);

test('er zijn zes tabs en elke aanroep hoort bij een tab', () => {
  assert.deepEqual(tabs.map((t) => t.id), ['notificaties', 'wijzigingen', 'webhook', 'notifynl-callback', 'fsc', 'use-cases']);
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
