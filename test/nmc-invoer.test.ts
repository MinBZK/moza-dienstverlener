import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aanroepen, type Waarden } from '../nmc/aanroepen.ts';
import { koppelHerstel, maakFormulierInvoer, maakInvoer } from '../nmc/invoer.ts';

// Een formulier als lijst van velden; typen is de inhoud zetten.
function opzet(begin: Record<string, string>) {
  const velden: Record<string, string> = {};
  const invoer = maakInvoer((naam) => velden[naam] ?? '', (naam, inhoud) => void (velden[naam] = inhoud));
  for (const [naam, inhoud] of Object.entries(begin)) invoer.vul(naam, inhoud);
  return { velden, invoer };
}

test('een veld dat niet gewijzigd is, volgt het voorbeeld, ook als dat leeg is', () => {
  const { velden, invoer } = opzet({ cursor: 'a1' });
  assert.equal(invoer.gewijzigd(), false);
  invoer.vul('cursor', '');
  assert.equal(velden.cursor, '');
  invoer.vul('cursor', 'b1');
  assert.equal(velden.cursor, 'b1');
  assert.equal(invoer.gewijzigd(), false);
});

test('een gewijzigd veld blijft precies staan, ook na een paar keer heen en weer', () => {
  const { velden, invoer } = opzet({ body: 'voorbeeld a' });
  velden.body = '  getypt\n';
  for (const voorbeeld of ['voorbeeld b', 'voorbeeld a', 'voorbeeld b', 'voorbeeld a']) {
    invoer.vul('body', voorbeeld);
    assert.equal(velden.body, '  getypt\n');
    assert.equal(invoer.gewijzigd(), true);
  }
});

test('een leeggemaakt veld is ook gewijzigd', () => {
  const { velden, invoer } = opzet({ limiet: '100' });
  velden.limiet = '';
  invoer.vul('limiet', '100');
  assert.equal(velden.limiet, '');
  assert.equal(invoer.gewijzigd(), true);
});

test('wat gelijk is aan het nieuwe voorbeeld blijft van de gebruiker', () => {
  const { velden, invoer } = opzet({ notifyId: '' });
  velden.notifyId = 'n-1';
  invoer.vul('notifyId', 'n-1');
  invoer.vul('notifyId', '');
  assert.equal(velden.notifyId, 'n-1');
});

test('elk veld telt apart', () => {
  const { velden, invoer } = opzet({ cursor: 'a1', limiet: '100' });
  velden.limiet = '5';
  invoer.vul('cursor', 'b1');
  invoer.vul('limiet', '100');
  assert.deepEqual(velden, { cursor: 'b1', limiet: '5' });
});

test('de oorspronkelijke tekst terugzetten maakt een veld weer ongewijzigd', () => {
  const { velden, invoer } = opzet({ body: 'voorbeeld a' });
  velden.body = 'getypt';
  assert.equal(invoer.gewijzigd(), true);
  velden.body = 'voorbeeld a';
  assert.equal(invoer.gewijzigd(), false);
  invoer.vul('body', 'voorbeeld b');
  assert.equal(velden.body, 'voorbeeld b');
});

test('teruggezet na een wissel krijgt het veld alsnog het voorbeeld van de nieuwe omgeving', () => {
  const { velden, invoer } = opzet({ body: 'id van a' });
  velden.body = 'getypt';
  invoer.vul('body', 'id van b');
  invoer.werkBij();
  assert.equal(velden.body, 'getypt');
  velden.body = 'id van a';
  invoer.werkBij();
  assert.equal(velden.body, 'id van b');
  assert.equal(invoer.gewijzigd(), false);
});

test('bijwerken laat een veld staan waarvoor geen nieuw voorbeeld klaarstaat', () => {
  const { velden, invoer } = opzet({ body: 'a' });
  velden.body = 'getypt';
  invoer.vul('body', 'b');
  invoer.vul('body', 'c', true);
  invoer.werkBij();
  assert.equal(velden.body, 'c');
});

test('met overschrijven wijkt de invoer voor het voorbeeld en is het veld ongewijzigd', () => {
  const { velden, invoer } = opzet({ body: 'a' });
  velden.body = 'getypt';
  invoer.vul('body', 'b', true);
  assert.equal(velden.body, 'b');
  assert.equal(invoer.gewijzigd(), false);
});

// --- Een heel formulier, met de echte aanroepen ------------------------------

const a: Waarden = { notificatieId: 'notificatie-a', cursor: 'cursor-a', beginCursor: 'begin-a', notifyId: 'notify-a', pogingId: 'poging-a' };
const b: Waarden = { notificatieId: 'notificatie-b', cursor: 'cursor-b', beginCursor: 'begin-b', notifyId: 'notify-b', pogingId: 'poging-b' };

function formulier(id: string, waarden: Waarden) {
  const velden: Record<string, string> = {};
  const aanroep = aanroepen.find((x) => x.id === id)!;
  const invoer = maakFormulierInvoer(aanroep, (naam) => velden[naam] ?? '', (naam, inhoud) => void (velden[naam] = inhoud));
  invoer.vul(waarden);
  return { velden, invoer };
}

test('een andere omgeving laat een gewijzigde body staan, ook heen en weer', () => {
  for (const id of ['centraal', 'bevestiging', 'callback-delivered', 'callback-herhaling', 'fsc-inway']) {
    const { velden, invoer } = formulier(id, a);
    velden.body = '{ "getypt": true }';
    for (const waarden of [b, a, {}, b]) {
      invoer.vul(waarden);
      assert.equal(velden.body, '{ "getypt": true }', id);
    }
    assert.equal(invoer.gewijzigd(), true, id);
  }
});

test('een andere omgeving laat gewijzigde velden staan, ook heen en weer', () => {
  const { velden, invoer } = formulier('wijzigingen-vervolg', a);
  const getypt = { cursor: 'eigen cursor', limiet: '5', notificatieId: 'eigen id' };
  Object.assign(velden, getypt);
  for (const waarden of [b, a, {}, b]) {
    invoer.vul(waarden);
    assert.deepEqual(velden, getypt);
  }
});

test('ongewijzigde velden volgen de omgeving, en zijn leeg als die niets onthoudt', () => {
  const lezen = formulier('wijzigingen-vervolg', a);
  assert.deepEqual(lezen.velden, { cursor: 'cursor-a', limiet: '100', notificatieId: 'notificatie-a' });
  lezen.invoer.vul(b);
  assert.deepEqual(lezen.velden, { cursor: 'cursor-b', limiet: '100', notificatieId: 'notificatie-b' });
  lezen.invoer.vul({});
  assert.deepEqual(lezen.velden, { cursor: '', limiet: '100', notificatieId: '' });

  const callback = formulier('callback-delivered', a);
  callback.invoer.vul({});
  assert.equal(callback.velden.notifyId, '');
  assert.equal(callback.velden.pogingId, '');
  assert.doesNotMatch(callback.velden.body!, /notify-a|poging-a/);
  assert.equal(callback.invoer.gewijzigd(), false);

  const herhaling = formulier('callback-herhaling', { receipt: 'receipt van a' });
  assert.equal(herhaling.velden.body, 'receipt van a');
  herhaling.invoer.vul(b);
  assert.equal(JSON.parse(herhaling.velden.body!).id, 'notify-b');
});

test('een waarde uit een antwoord komt in een ongewijzigde body en laat een gewijzigde staan', () => {
  const { velden, invoer } = formulier('bevestiging', a);
  invoer.vul({ ...a, cursor: 'cursor-2' }, ['cursor']);
  assert.deepEqual(JSON.parse(velden.body!), { cursor: 'cursor-2' });
  velden.body = 'getypt';
  invoer.vul({ ...a, cursor: 'cursor-3' }, ['cursor']);
  assert.equal(velden.body, 'getypt');
});

test('een waarde uit een antwoord vervangt een getypte cursor en notificatie-id, maar niet de limiet', () => {
  const { velden, invoer } = formulier('wijzigingen-vervolg', a);
  Object.assign(velden, { cursor: 'eigen cursor', limiet: '5', notificatieId: 'eigen id' });
  invoer.vul({ ...a, cursor: 'cursor-2' }, ['cursor']);
  assert.deepEqual(velden, { cursor: 'cursor-2', limiet: '5', notificatieId: 'eigen id' });
  invoer.vul({ ...a, notificatieId: 'notificatie-2' }, ['notificatieId']);
  assert.equal(velden.notificatieId, 'notificatie-2');
});

test('een getypt Notify-id komt in een ongewijzigde body, ook na een andere omgeving', () => {
  const { velden, invoer } = formulier('callback-delivered', a);
  velden.notifyId = 'eigen id';
  invoer.vul({ ...a, notifyId: 'eigen id' }, ['notifyId']);
  assert.equal(JSON.parse(velden.body!).id, 'eigen id');
  assert.equal(JSON.parse(velden.body!).reference, 'poging-a');
  invoer.vul(b);
  assert.equal(velden.notifyId, 'eigen id');
  assert.equal(velden.pogingId, 'poging-b');
  assert.equal(JSON.parse(velden.body!).id, 'eigen id');
  assert.equal(JSON.parse(velden.body!).reference, 'poging-b');
});

test('een id uit een ander formulier overschrijft een hier getypt id niet', () => {
  const { velden, invoer } = formulier('callback-permanent-failure', a);
  velden.pogingId = 'eigen poging';
  invoer.vul({ ...a, pogingId: 'andere poging' }, ['pogingId']);
  assert.equal(velden.pogingId, 'eigen poging');
  assert.equal(JSON.parse(velden.body!).reference, 'eigen poging');
});

test('herstellen zet het voorbeeld terug met de waarden van de huidige omgeving', () => {
  const lezen = formulier('wijzigingen-vervolg', a);
  Object.assign(lezen.velden, { cursor: 'eigen cursor', limiet: '5', notificatieId: 'eigen id' });
  lezen.invoer.vul(b);
  lezen.invoer.herstel(b);
  assert.deepEqual(lezen.velden, { cursor: 'cursor-b', limiet: '100', notificatieId: 'notificatie-b' });
  assert.equal(lezen.invoer.gewijzigd(), false);

  const callback = formulier('callback-delivered', a);
  Object.assign(callback.velden, { notifyId: 'eigen id', body: 'getypt' });
  callback.invoer.vul(b);
  callback.invoer.herstel(b);
  assert.equal(callback.velden.notifyId, 'notify-b');
  assert.equal(JSON.parse(callback.velden.body!).id, 'notify-b');
  assert.equal(callback.invoer.gewijzigd(), false);
});

test('invullen verandert de onthouden waarden zelf niet', () => {
  const waarden = { ...b };
  const { velden, invoer } = formulier('callback-delivered', a);
  velden.notifyId = 'eigen id';
  invoer.vul(waarden);
  assert.deepEqual(waarden, b);
});

// --- De knop Voorbeeld herstellen ---------------------------------------------

function metHerstel(id: string, waarden: Waarden, focusOpKnop = false) {
  const { velden, invoer } = formulier(id, waarden);
  const form = new EventTarget();
  const knop = Object.assign(new EventTarget(), { hidden: false });
  let focusNaarVeld = 0;
  const toon = koppelHerstel(form, knop, invoer, () => b, { opKnop: () => focusOpKnop, naarEersteVeld: () => void focusNaarVeld++ });
  const typ = (naam: string, inhoud: string, soort = 'input') => {
    velden[naam] = inhoud;
    form.dispatchEvent(new Event(soort));
  };
  return { velden, invoer, knop, toon, typ, focus: () => focusNaarVeld, klik: () => knop.dispatchEvent(new Event('click')) };
}

test('de knop is verborgen tot er getypt wordt, en verdwijnt als de oorspronkelijke tekst terugstaat', () => {
  const f = metHerstel('bevestiging', a);
  assert.equal(f.knop.hidden, true);
  const voorbeeld = f.velden.body!;
  f.typ('body', 'getypt');
  assert.equal(f.knop.hidden, false);
  f.typ('body', voorbeeld);
  assert.equal(f.knop.hidden, true);
});

test('klikken zet het voorbeeld terug met de waarden van de huidige omgeving en verbergt de knop', () => {
  const f = metHerstel('wijzigingen-vervolg', a);
  f.typ('cursor', 'eigen cursor');
  f.typ('limiet', '5');
  f.klik();
  assert.deepEqual(f.velden, { cursor: 'cursor-b', limiet: '100', notificatieId: 'notificatie-b' });
  assert.equal(f.knop.hidden, true);
});

test('een change werkt een klaarstaand voorbeeld bij voordat de knop wordt bijgewerkt', () => {
  const f = metHerstel('bevestiging', a);
  const voorbeeld = f.velden.body!;
  f.typ('body', 'getypt');
  f.invoer.vul(b);
  f.toon();
  assert.equal(f.knop.hidden, false);
  f.typ('body', voorbeeld, 'change');
  assert.deepEqual(JSON.parse(f.velden.body!), { cursor: 'cursor-b' });
  assert.equal(f.knop.hidden, true);
});

test('verdwijnt de knop terwijl hij de focus heeft, dan gaat de focus naar het eerste veld; anders niet', () => {
  const metFocus = metHerstel('bevestiging', a, true);
  assert.equal(metFocus.focus(), 1, 'bij het koppelen is het formulier ongewijzigd');
  metFocus.typ('body', 'getypt');
  assert.equal(metFocus.focus(), 1);
  metFocus.klik();
  assert.equal(metFocus.focus(), 2);

  const zonder = metHerstel('bevestiging', a);
  zonder.typ('body', 'getypt');
  zonder.klik();
  assert.equal(zonder.focus(), 0);
});
