import { test } from 'node:test';
import assert from 'node:assert/strict';
import { begrens, inBeeld, maakZicht, maxSchaal, minSchaal, zoomNaar, type Zicht } from '../nmc/zicht.ts';

const inhoud = { b: 2000, h: 600 };
const beeld = { b: 1000, h: 400 };
const stap = { x: 900, y: 100, b: 400, h: 200 };

// Het punt van het diagram dat op een punt van het beeld te zien is.
const onder = (z: Zicht, p: { x: number; y: number }) => ({ x: (p.x - z.x) / z.schaal, y: (p.y - z.y) / z.schaal });
const bijna = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

function zichtOpStap() {
  const z = maakZicht();
  z.bereken(inhoud, beeld, stap);
  return z;
}

test('zoomen houdt het punt onder de aanwijzer op zijn plek', () => {
  const van = { x: -400, y: -50, schaal: 1 };
  const punt = { x: 300, y: 120 };
  const naar = zoomNaar(van, 1.5, punt, inhoud, beeld);
  assert.equal(naar.schaal, 1.5);
  bijna(onder(naar, punt).x, onder(van, punt).x);
  bijna(onder(naar, punt).y, onder(van, punt).y);
});

test('zoomen stopt bij het hele diagram en bij de bovengrens', () => {
  const van = { x: 0, y: 0, schaal: 1 };
  assert.equal(minSchaal(inhoud, beeld), 0.5);
  assert.equal(zoomNaar(van, 0.01, { x: 0, y: 0 }, inhoud, beeld).schaal, 0.5);
  assert.equal(zoomNaar(van, 100, { x: 0, y: 0 }, inhoud, beeld).schaal, maxSchaal);
  assert.equal(minSchaal({ b: 100, h: 100 }, beeld), 1, 'een klein diagram wordt niet vergroot om het beeld te vullen');
});

test('het midden van het beeld komt nooit buiten het diagram', () => {
  assert.deepEqual(begrens({ x: 9999, y: 9999, schaal: 1 }, inhoud, beeld), { x: 500, y: 200, schaal: 1 });
  assert.deepEqual(begrens({ x: -9999, y: -9999, schaal: 1 }, inhoud, beeld), { x: -1500, y: -400, schaal: 1 });
  const goed = { x: -300, y: -20, schaal: 1 };
  assert.deepEqual(begrens(goed, inhoud, beeld), goed);
});

test('een blok buiten beeld schuift in beeld met een marge, een blok in beeld blijft staan', () => {
  const z = { x: 0, y: 0, schaal: 1 };
  assert.deepEqual(inBeeld(z, { x: 100, y: 100, b: 176, h: 96 }, beeld), z);
  assert.deepEqual(inBeeld(z, { x: 1100, y: 350, b: 176, h: 96 }, beeld), { x: -300, y: -70, schaal: 1 });
  assert.deepEqual(inBeeld({ x: -800, y: 0, schaal: 1 }, { x: 100, y: 100, b: 176, h: 96 }, beeld), { x: -76, y: 0, schaal: 1 });
  const groot = inBeeld({ x: 0, y: 0, schaal: 2 }, { x: 600, y: 0, b: 600, h: 96 }, beeld);
  assert.equal(groot.x, 500 - 900 * 2, 'te breed voor het beeld: gecentreerd');
});

test('een run begint met volgen, en het beeld gaat mee met de stap', () => {
  const z = zichtOpStap();
  assert.equal(z.wijze(), 'volgen');
  assert.deepEqual(z.bereken(inhoud, beeld, stap), { x: -600, y: 0, schaal: 1 });
  assert.deepEqual(z.bereken(inhoud, beeld, { ...stap, x: 1100 }), { x: -800, y: 0, schaal: 1 });
  assert.equal(z.bereken(inhoud, beeld, undefined).schaal, 0.5, 'zonder stap: het hele diagram');
});

for (const [naam, actie] of [
  ['schuiven', (z) => z.schuif(30, -20)],
  ['zoomen', (z) => z.zoom(1.5, { x: 10, y: 10 })],
  ['knijpen', (z) => z.knijp([{ x: 0, y: 0 }, { x: 100, y: 0 }], [{ x: 0, y: 0 }, { x: 120, y: 0 }])],
] as [string, (z: ReturnType<typeof maakZicht>) => void][]) {
  test(`${naam} stopt het volgen; het beeld blijft als de run doorgaat, tot volgen weer aan gaat`, () => {
    const z = zichtOpStap();
    const voor = z.nu();
    actie(z);
    const zelf = z.nu();
    assert.equal(z.wijze(), 'hand');
    assert.notDeepEqual(zelf, voor);
    assert.deepEqual(z.bereken(inhoud, beeld, { ...stap, x: 1500 }), zelf);
    assert.deepEqual(z.bereken(inhoud, beeld, undefined), zelf);
    z.volg();
    assert.equal(z.wijze(), 'volgen');
    assert.deepEqual(z.bereken(inhoud, beeld, stap), voor);
  });
}

test('het hele diagram blijft heel als de run doorgaat', () => {
  const z = zichtOpStap();
  z.toonGeheel();
  assert.equal(z.wijze(), 'geheel');
  assert.deepEqual(z.bereken(inhoud, beeld, stap), { x: 0, y: 50, schaal: 0.5 });
});

test('een nieuwe run volgt weer na een zelf gekozen beeld of het hele diagram', () => {
  const z = zichtOpStap();
  for (const actie of [() => z.schuif(30, 0), z.toonGeheel]) {
    actie();
    z.nieuweRun();
    assert.equal(z.wijze(), 'volgen');
  }
});

test('volgen uitzetten houdt het beeld waar het is', () => {
  const z = zichtOpStap();
  const voor = z.nu();
  z.stopVolgen();
  assert.equal(z.wijze(), 'hand');
  assert.deepEqual(z.bereken(inhoud, beeld, { ...stap, x: 1500 }), voor);
});

test('volgen dat de gebruiker uitzette, blijft uit in een nieuwe run, tot het weer aan gaat', () => {
  const z = maakZicht();
  z.stopVolgen();
  z.nieuweRun();
  assert.equal(z.wijze(), 'geheel');
  z.schuif(30, 0);
  z.nieuweRun();
  assert.equal(z.wijze(), 'geheel');
  z.volg();
  z.nieuweRun();
  assert.equal(z.wijze(), 'volgen');
});

test('volgen uitzetten in het hele diagram houdt het hele diagram', () => {
  const z = zichtOpStap();
  z.toonGeheel();
  z.stopVolgen();
  assert.equal(z.wijze(), 'geheel');
});

test('schuiven volgt de hand precies, tot aan de rand', () => {
  const z = zichtOpStap();
  z.schuif(30, -20);
  assert.deepEqual(z.nu(), { x: -570, y: -20, schaal: 1 });
  z.schuif(99999, 0);
  assert.equal(z.nu().x, 500);
});

test('zoomen zonder punt gaat naar het midden van het beeld', () => {
  const z = zichtOpStap();
  const midden = { x: 500, y: 200 };
  const voor = onder(z.nu(), midden);
  z.zoom(1.25);
  assert.deepEqual(onder(z.nu(), midden), voor);
});

test('twee vingers schuiven en zoomen tegelijk: wat ertussen lag, blijft ertussen', () => {
  const z = zichtOpStap();
  const voor = onder(z.nu(), { x: 500, y: 200 });
  z.knijp([{ x: 450, y: 200 }, { x: 550, y: 200 }], [{ x: 465, y: 230 }, { x: 615, y: 230 }]);
  assert.equal(z.nu().schaal, 1.5);
  const na = onder(z.nu(), { x: 540, y: 230 });
  bijna(na.x, voor.x);
  bijna(na.y, voor.y);
  z.knijp([{ x: 5, y: 5 }, { x: 5, y: 5 }], [{ x: 5, y: 5 }, { x: 9, y: 5 }]);
  assert.equal(z.nu().schaal, 1.5, 'vingers op één punt zoomen niet');
});

test('focus met het toetsenbord toont het blok tijdens volgen, en schuift een zelf gekozen beeld alleen als het moet', () => {
  const blok = { x: 1700, y: 100, b: 176, h: 96 };
  const z = zichtOpStap();
  const volgt = z.nu();
  z.focus(blok);
  assert.deepEqual(z.bereken(inhoud, beeld, stap), { x: 500 - 1788, y: 52, schaal: 1 });
  z.focus(undefined);
  assert.deepEqual(z.bereken(inhoud, beeld, stap), volgt);

  z.schuif(10, 0);
  z.focus({ x: 900, y: 100, b: 176, h: 96 });
  assert.deepEqual(z.nu(), { ...volgt, x: volgt.x + 10 });
  z.focus(blok);
  const erbij = z.nu();
  assert.equal(erbij.x, 1000 - 24 - 1876);
  z.focus(undefined);
  assert.deepEqual(z.bereken(inhoud, beeld, stap), erbij);
});

test('een keuze van de gebruiker gaat voor het blok met de focus', () => {
  const z = zichtOpStap();
  z.focus({ x: 1700, y: 100, b: 176, h: 96 });
  z.toonGeheel();
  assert.equal(z.bereken(inhoud, beeld, stap).schaal, 0.5);
});

test('een kleiner beeld houdt de zoomgrenzen en het diagram in beeld', () => {
  const z = zichtOpStap();
  z.schuif(-99999, 0);
  const klein = { b: 300, h: 400 };
  assert.deepEqual(z.bereken(inhoud, klein, stap), begrens(z.nu(), inhoud, klein));
  assert.ok(z.nu().x + inhoud.b * z.nu().schaal >= klein.b / 2);
});

test('overnemen tijdens een animatie begint bij wat op het scherm staat', () => {
  const z = zichtOpStap();
  z.neemOver({ x: -300, y: -10, schaal: 0.8 });
  z.schuif(5, 0);
  assert.deepEqual(z.nu(), { x: -295, y: -10, schaal: 0.8 });
});
