import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabs } from '../nmc/aanroepen.ts';
import { herhaal, maakTabwissel, tabBijPad, wisseltOpPagina } from '../nmc/tabwissel.ts';

const klik = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, defaultPrevented: false };

test('het pad kiest de tab, en een onbekend pad de eerste', () => {
  assert.equal(tabBijPad(tabs, '/nmc/webhook').id, 'webhook');
  assert.equal(tabBijPad(tabs, '/nmc/bestaat-niet').id, tabs[0].id);
  assert.equal(tabBijPad(tabs, '/nmc.html').id, tabs[0].id);
});

test('alleen een gewone klik wisselt op de pagina; met een toets of andere knop doet de browser het', () => {
  assert.equal(wisseltOpPagina(klik), true);
  for (const anders of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    assert.equal(wisseltOpPagina({ ...klik, ...anders }), false, JSON.stringify(anders));
  }
});

function opzet(begin: string) {
  let pad = begin;
  const getoond: string[] = [];
  const gepusht: string[] = [];
  const wissel = maakTabwissel(tabs, (t) => getoond.push(t.id), {
    pad: () => pad,
    push: (nieuw) => {
      gepusht.push(nieuw);
      pad = nieuw;
    },
  });
  return { wissel, getoond, gepusht, gaNaar: (nieuw: string) => (pad = nieuw) };
}

test('bij de start toont de wissel de tab uit het adres, zonder iets aan de geschiedenis toe te voegen', () => {
  const { getoond, gepusht } = opzet('/nmc/fsc');
  assert.deepEqual(getoond, ['fsc']);
  assert.deepEqual(gepusht, []);
});

test('een klik op een andere tab zet zijn adres in de geschiedenis en toont hem', () => {
  const { wissel, getoond, gepusht } = opzet('/nmc/notificaties');
  wissel.kies('wijzigingen');
  assert.deepEqual(gepusht, ['/nmc/wijzigingen']);
  assert.deepEqual(getoond, ['notificaties', 'wijzigingen']);
});

test('een klik op de getoonde tab verandert niets', () => {
  const { wissel, getoond, gepusht } = opzet('/nmc/notificaties');
  wissel.kies('notificaties');
  assert.deepEqual(gepusht, []);
  assert.deepEqual(getoond, ['notificaties']);
});

test('terug en vooruit tonen de tab van het nieuwe adres', () => {
  const { wissel, getoond, gepusht, gaNaar } = opzet('/nmc/notificaties');
  wissel.kies('webhook');
  gaNaar('/nmc/notificaties');
  wissel.adresGewijzigd();
  gaNaar('/nmc/webhook');
  wissel.adresGewijzigd();
  assert.deepEqual(getoond, ['notificaties', 'webhook', 'notificaties', 'webhook']);
  assert.deepEqual(gepusht, ['/nmc/webhook']);
});

test('herhaal draait direct en dan met één timer, hoe vaak hij ook aangaat', () => {
  const timers = new Set<number>();
  let volgende = 0;
  const klok = {
    setInterval: () => {
      timers.add(++volgende);
      return volgende;
    },
    clearInterval: (id: unknown) => timers.delete(id as number),
  };
  let keer = 0;
  const h = herhaal(() => keer++, 3000, klok);
  h.aan();
  h.aan();
  assert.equal(keer, 1);
  assert.equal(timers.size, 1);
  h.uit();
  h.uit();
  assert.equal(timers.size, 0);
  h.aan();
  assert.equal(keer, 2);
  assert.equal(timers.size, 1);
});
