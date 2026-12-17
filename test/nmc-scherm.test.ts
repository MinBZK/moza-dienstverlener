// Het scherm van de NMC-testsectie (src/nmc.ts) in een DOM, met een nagebootste server.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { aanroepen, tabs } from '../nmc/aanroepen.ts';
import { baanNaam } from '../nmc/diagram.ts';
import { useCases } from '../nmc/usecases.ts';
import { laadScherm, rust, wachtTot, type Scherm } from './scherm.ts';

let s: Scherm | undefined;
afterEach(async () => {
  await s?.sluit();
  s = undefined;
});

const zichtbaar = (el: Element) => !(el as HTMLElement).hidden;
const configuratieOpgehaald = (s: Scherm) => s.verzoeken.filter((v) => v.url === '/api/nmc-test/configuratie').length;
const webhookOpgehaald = (s: Scherm) => s.verzoeken.filter((v) => v.url === '/api/nmc-test/webhook').length;

// --- Tabs ------------------------------------------------------------------------

test('elke tab heeft een link naar zijn eigen adres, en het adres bepaalt de getoonde tab', async () => {
  s = await laadScherm('/nmc/wijzigingen');
  assert.deepEqual(s.$$('#tabs a').map((a) => a.getAttribute('href')), tabs.map((t) => `/nmc/${t.id}`));
  assert.equal(s.document.title, 'Wijzigingen · NMC testen · Mock Dienstverlener');
  assert.equal(s.$('#kop').textContent, 'NMC testen: Wijzigingen');
  assert.equal(s.link('wijzigingen').getAttribute('aria-current'), 'page');
  assert.deepEqual(s.$$('#tabs a[aria-current]').length, 1);
});

test('/nmc toont de eerste tab', async () => {
  s = await laadScherm('/nmc');
  assert.equal(s.$('#kop').textContent, `NMC testen: ${tabs[0].titel}`);
});

test('de pagina noemt de eigenaar alleen Mock Dienstverlener', async () => {
  s = await laadScherm('/nmc');
  for (const tab of tabs) s.klik(s.link(tab.id));
  assert.match(s.document.title, /Mock Dienstverlener/);
  assert.doesNotMatch(s.document.title + s.document.body.textContent, /Mock-dienstverlener/);
});

test('een klik op een tab wisselt zonder te laden: adres, kop, markering en melding volgen', async () => {
  s = await laadScherm('/nmc/notificaties');
  const e = s.klik(s.link('webhook'));
  assert.equal(e.defaultPrevented, true);
  assert.equal(s.window.location.pathname, '/nmc/webhook');
  assert.equal(s.$('#kop').textContent, 'NMC testen: Webhook');
  // Op href: een mislukte vergelijking van DOM-elementen print de hele DOM.
  assert.deepEqual(s.$$('#tabs a[aria-current]').map((a) => a.getAttribute('href')), ['/nmc/webhook']);
  assert.equal(s.$('#tab-melding').textContent, 'Webhook getoond');
  assert.equal(configuratieOpgehaald(s), 1, 'de pagina is niet opnieuw opgebouwd');
});

test('met een toets of een andere muisknop opent de browser de link zelf', async () => {
  s = await laadScherm('/nmc/notificaties');
  for (const velden of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
    assert.equal(s.klik(s.link('fsc'), velden).defaultPrevented, false, JSON.stringify(velden));
  }
  assert.equal(s.$('#kop').textContent, 'NMC testen: Notificaties');
});

test('terug en vooruit in de browser wisselen ook van tab', async () => {
  s = await laadScherm('/nmc/notificaties');
  s.klik(s.link('fsc'));
  s.window.history.pushState(null, '', '/nmc/wijzigingen');
  s.window.dispatchEvent(new s.window.PopStateEvent('popstate'));
  assert.equal(s.$('#kop').textContent, 'NMC testen: Wijzigingen');
  assert.equal(s.link('wijzigingen').getAttribute('aria-current'), 'page');
});

test('alle formulieren staan op de pagina; alleen het paneel van de getoonde tab is zichtbaar', async () => {
  s = await laadScherm('/nmc/notificaties');
  const namen = new Set(aanroepen.map((a) => a.id));
  assert.equal(s.$$('#aanroepen nldd-form').filter((f) => namen.has(f.getAttribute('name')!)).length, aanroepen.length);
  for (const tab of ['notificaties', 'fsc', 'wijzigingen']) {
    s.klik(s.link(tab));
    for (const t of tabs) assert.equal(zichtbaar(s.paneel(t.id)), t.id === tab, `${t.id} bij ${tab}`);
    const formulieren: (string | null)[] = s.$$('nldd-form', s.paneel(tab)).map((f) => f.getAttribute('name'));
    assert.deepEqual(formulieren, aanroepen.filter((a) => a.tab === tab).map((a) => a.id));
  }
});

test('de hulp staat alleen bij de NotifyNL-callback, de lijst met events alleen bij Webhook', async () => {
  s = await laadScherm('/nmc/notificaties');
  for (const tab of tabs) {
    s.klik(s.link(tab.id));
    assert.equal(zichtbaar(s.$('#hulp')), tab.id === 'notifynl-callback', tab.id);
    assert.equal(zichtbaar(s.$('#webhook')), tab.id === 'webhook', tab.id);
  }
});

test('ingevulde velden blijven staan na een tabwissel', async () => {
  s = await laadScherm('/nmc/notificaties');
  s.typ(s.form('decentraal'), 'body', '{"eigen":true}');
  s.klik(s.link('fsc'));
  s.klik(s.link('notificaties'));
  assert.equal((s.form('decentraal').querySelector('[name="body"]') as unknown as { value: string }).value, '{"eigen":true}');
});

// --- Webhook -----------------------------------------------------------------------

const event = (id: string, status: string) => ({
  ontvangenOp: '2026-12-17T10:00:00Z', omgevingen: ['Stable'], cursor: 'c1', dubbel: id === 'e2',
  event: { id, type: 'x', subject: 'n-1', data: { nieuweStatus: status } },
});

test('de events worden alleen opgehaald zolang de tab Webhook open is, met één timer', async () => {
  s = await laadScherm('/nmc/notificaties', { events: [event('e2', 'bezorgd'), event('e1', 'verzonden')] });
  s.tik();
  assert.equal(webhookOpgehaald(s), 0);
  s.klik(s.link('webhook'));
  assert.equal(webhookOpgehaald(s), 1, 'meteen bij het openen');
  assert.equal(s.intervallen(), 1);
  s.klik(s.link('fsc'));
  s.klik(s.link('webhook'));
  assert.equal(s.intervallen(), 1, 'na heen en weer nog steeds één timer');
  s.tik();
  assert.equal(webhookOpgehaald(s), 3);
  s.klik(s.link('fsc'));
  assert.equal(s.intervallen(), 0);
  s.tik();
  assert.equal(webhookOpgehaald(s), 3);
});

test('de ontvangen events staan in de volgorde van de server, met de status en of ze dubbel zijn', async () => {
  s = await laadScherm('/nmc/webhook', { events: [event('e2', 'bezorgd'), event('e1', 'verzonden')] });
  await wachtTot(() => s!.$$('#webhook-events nldd-title').length === 2);
  assert.deepEqual(s.$$('#webhook-events nldd-title').map((t) => t.getAttribute('text')), ['bezorgd (al eerder ontvangen)', 'verzonden']);
});

// --- Formulieren -------------------------------------------------------------------

test('Voorbeeld herstellen is verborgen tot er getypt wordt, en zet dan het voorbeeld terug', async () => {
  s = await laadScherm('/nmc/notificaties');
  const knoppen = s.$$('nldd-button[text="Voorbeeld herstellen"]');
  assert.equal(knoppen.length, aanroepen.length);
  assert.ok(knoppen.every((k) => !zichtbaar(k)));
  const form = s.form('decentraal');
  const veld = form.querySelector('[name="body"]') as unknown as { value: string };
  const voorbeeld = veld.value;
  s.typ(form, 'body', 'getypt');
  const knop = form.querySelector('nldd-button[text="Voorbeeld herstellen"]')!;
  assert.equal(zichtbaar(knop), true);
  s.klik(knop);
  assert.equal(veld.value, voorbeeld);
  assert.equal(zichtbaar(knop), false);
});

test('een notificatieId uit een antwoord komt in de formulieren die hem gebruiken en in de opslag', async () => {
  s = await laadScherm('/nmc/notificaties', {
    aanroep: (v) => (v.aanroep === 'decentraal' ? { antwoord: { status: 202, headers: {}, body: '{"notificatieId":"n-42"}' } } : {}),
  });
  await s.verstuur(s.form('decentraal'));
  await wachtTot(() => s!.window.localStorage.getItem('nmc-test:stable')?.includes('n-42') ?? false);
  const volg = s.form('wijzigingen-vervolg').querySelector('[name="notificatieId"]') as unknown as { value: string };
  assert.equal(volg.value, 'n-42');
  assert.equal(s.form('decentraal').parentElement!.querySelector('nldd-banner')!.getAttribute('text'), 'Status 202, zoals verwacht');
});

test('wat getypt is, en een verstuurde receipt, komen niet in de opslag van de browser', async () => {
  s = await laadScherm('/nmc/notifynl-callback');
  const geheim = 'iemand@example.nl';
  s.typ(s.form('decentraal'), 'body', `{"emailAdres":"${geheim}"}`);
  s.typ(s.form('callback-delivered'), 'body', `{"to":"${geheim}","status":"delivered"}`);
  s.kiesOmgeving('lokaal');
  s.kiesOmgeving('stable');
  await s.verstuur(s.form('callback-delivered'));
  await s.verstuur(s.form('decentraal'));
  const opslag = Object.values({ ...s.window.localStorage }).join('\n');
  assert.doesNotMatch(opslag, new RegExp(geheim));
  // Maar de herhaling stuurt de receipt wel opnieuw, zolang de pagina open is.
  assert.match((s.form('callback-herhaling').querySelector('[name="body"]') as unknown as { value: string }).value, new RegExp(geheim));
});

test('de gekozen omgeving staat boven elke tab, met het adres en de verbinding', async () => {
  s = await laadScherm('/nmc/notificaties');
  assert.equal(s.$('#omgeving-adres').textContent, 'http://nmc.stable, rechtstreeks, zonder FSC-token');
  s.kiesOmgeving('lokaal');
  assert.equal(s.$('#omgeving-adres').textContent, 'http://nmc.lokaal, rechtstreeks, zonder FSC-token');
  assert.equal(s.window.localStorage.getItem('nmc-test-omgeving'), 'lokaal');
});

// --- Use cases ---------------------------------------------------------------------

test('de tab Use cases heeft een formulier per use case, in de volgorde van de lijst', async () => {
  s = await laadScherm('/nmc/use-cases');
  const titels = s.$$('nldd-card nldd-title[heading-level="2"]', s.paneel('use-cases')).map((t) => t.getAttribute('text'));
  assert.deepEqual(titels, useCases.map((u) => u.titel));
  assert.deepEqual(s.$$('nldd-form', s.paneel('use-cases')).map((f) => f.getAttribute('name')), useCases.map((u) => `use-case-${u.id}`));
});

// Een NMC die een decentrale notificatie meteen bezorgt.
function bezorgendeNmc(v: { aanroep: string }) {
  const json = (status: number, body: unknown) => ({ antwoord: { status, headers: {}, body: JSON.stringify(body) }, zoalsVerwacht: true });
  if (v.aanroep === 'decentraal') return json(202, { notificatieId: 'n-1' });
  if (v.aanroep === 'bevestiging') return json(204, {});
  if (bezorgendeNmc.gelezen++ === 0) return json(200, { events: [], cursor: 'c0' });
  return json(200, { events: [{ id: 'e1', subject: 'n-1', sequence: '1', time: '2026-12-17T10:00:00Z', data: { nieuweStatus: 'bezorgd' } }], cursor: 'c1' });
}
bezorgendeNmc.gelezen = 0;

async function voerRunUit(s: Scherm) {
  bezorgendeNmc.gelezen = 0;
  const form = s.form('use-case-decentraal');
  form.dispatchEvent(new s.window.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event);
  await wachtTot(() => /geslaagd/i.test(s.$('#run-melding').textContent ?? ''));
}

test('een run meldt zijn voortgang buiten de panelen; de stappen melden zichzelf niet', async () => {
  s = await laadScherm('/nmc/use-cases', { aanroep: bezorgendeNmc });
  const meldingen = new Set<string>();
  new s.window.MutationObserver(() => meldingen.add(s!.$('#run-melding').textContent ?? '')).observe(s.$('#run-melding') as never, { childList: true, characterData: true, subtree: true });
  await voerRunUit(s);
  await rust();
  assert.ok(meldingen.size >= 2, [...meldingen].join(' | '));
  assert.ok(!s.paneel('use-cases').contains(s.$('#run-melding') as never));
  const stappen = s.$('.nmc-stappen');
  assert.equal(stappen.children.length, useCases.find((u) => u.id === 'decentraal')!.stappen.length);
  assert.equal(s.$$('nldd-banner, [role="status"], [role="alert"], [aria-live]', stappen).length, 0);
});

test('het diagram heeft één knop per handeling op het beeld, met een Nederlandse naam', async () => {
  s = await laadScherm('/nmc/use-cases');
  const diagram = s.$('.nmc-diagram').closest('nldd-card')!;
  for (const naam of ['Inzoomen', 'Uitzoomen', 'Toon het hele diagram']) {
    assert.equal(s.$$(`[text="${naam}"]`, diagram).length, 1, naam);
  }
  assert.equal(s.$$('nldd-switch-field[label="Volg de run in het diagram"]').length, 1);
});

test('de schakelaar voor volgen staat boven de run en is er al voordat er een run is', async () => {
  s = await laadScherm('/nmc/use-cases');
  const schakelaar = s.$('nldd-switch-field[label="Volg de run in het diagram"]');
  const kaart = s.$('.nmc-diagram').closest('nldd-card')!;
  assert.equal(zichtbaar(kaart), false);
  assert.ok(!kaart.contains(schakelaar as never));
  assert.equal(zichtbaar(schakelaar), true);
  assert.ok(schakelaar.compareDocumentPosition(kaart as never) & s.window.Node.DOCUMENT_POSITION_FOLLOWING);
});

test('de lijst met stappen staat onder het diagram en noemt bij elke stap wie het werk doet', async () => {
  s = await laadScherm('/nmc/use-cases', { aanroep: bezorgendeNmc });
  await voerRunUit(s);
  const diagram = s.$('.nmc-diagram');
  const stappen = s.$('.nmc-stappen');
  assert.ok(diagram.compareDocumentPosition(stappen as never) & s.window.Node.DOCUMENT_POSITION_FOLLOWING);
  const verwacht = useCases.find((u) => u.id === 'decentraal')!.stappen.map((stap) => `bij ${baanNaam(stap.bij)}`);
  const bij = [...stappen.children].map((li) => [...li.querySelectorAll('span')].map((x) => x.textContent).find((t) => t?.startsWith('bij ')));
  assert.deepEqual(bij, verwacht);
});

test('terug op de tab Use cases toont het diagram meteen de stap van nu', async () => {
  s = await laadScherm('/nmc/use-cases', { aanroep: bezorgendeNmc });
  await voerRunUit(s);
  const beeld = s.$('.nmc-diagram');
  // Het diagram toont elke stap even; zo kort na de run loopt het nog achter.
  assert.notEqual(beeld.dataset.fase, 'geslaagd');
  s.klik(s.link('webhook'));
  s.klik(s.link('use-cases'));
  assert.equal(beeld.dataset.fase, 'geslaagd');
});
