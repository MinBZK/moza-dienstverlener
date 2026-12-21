import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const stijl = await readFile(join(import.meta.dirname, '..', 'src', 'nmc.css'), 'utf8');

// The value of a property in the first rule with exactly this selector.
function waarde(selector: string, eigenschap: string): string {
  const begin = stijl.indexOf(`${selector} {`);
  assert.ok(begin >= 0, selector);
  const regel = stijl.slice(begin, stijl.indexOf('}', begin));
  const m = regel.match(new RegExp(`(?:^|[\\s;{])${eigenschap}:\\s*([^;]+);`));
  assert.ok(m, `${selector} ${eigenschap}`);
  const kleur = m[1].match(/#[0-9a-f]{6}|#fff\b/i);
  assert.ok(kleur, `${selector} ${eigenschap}: ${m[1]}`);
  return kleur[0] === '#fff' ? '#ffffff' : kleur[0];
}

function luminantie(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hoog, laag] = [luminantie(a), luminantie(b)].sort((x, y) => y - x);
  return (hoog + 0.05) / (laag + 0.05);
}

const blok = (stand: string) => `.nmc-blok[data-stand='${stand}']`;
const teken = (stand: string) => `${blok(stand)} .nmc-blok-stand > span`;

test('diagram text meets 4.5:1 on every block and lane background (WCAG 2.2 AA 1.4.3)', () => {
  const tekst = waarde('.nmc-blok', 'color');
  const baanTekst = waarde('.nmc-blok-baan', 'color');
  const achtergronden = [waarde('.nmc-blok', 'background'), ...['geslaagd', 'mislukt', 'overgeslagen', 'bezig'].map((s) => waarde(blok(s), 'background'))];
  for (const a of achtergronden) {
    assert.ok(contrast(tekst, a) >= 4.5, `${tekst} on ${a}`);
    assert.ok(contrast(baanTekst, a) >= 4.5, `${baanTekst} on ${a}`);
  }
  assert.ok(contrast(waarde('.nmc-baan-naam', 'color'), waarde('.nmc-baan', 'background')) >= 4.5);
});

test('diagram borders, lines and state symbols meet 3:1 (WCAG 2.2 AA 1.4.11)', () => {
  const baan = waarde('.nmc-baan', 'background');
  for (const s of ['geslaagd', 'mislukt', 'bezig']) {
    assert.ok(contrast(waarde(blok(s), 'border-color'), baan) >= 3, `border ${s}`);
    assert.ok(contrast(waarde(teken(s), 'color'), waarde(blok(s), 'background')) >= 3, `symbol ${s}`);
  }
  const rand = waarde('.nmc-blok', 'border');
  assert.ok(contrast(rand, baan) >= 3, 'default border on lane');
  assert.ok(contrast(rand, waarde(blok('overgeslagen'), 'background')) >= 3, 'skipped border on its block');
  for (const lijn of ['.nmc-lijn', '.nmc-lijn-geslaagd', '.nmc-lijn-mislukt', '.nmc-lijn-bezig']) {
    assert.ok(contrast(waarde(lijn, 'stroke'), baan) >= 3, lijn);
  }
  assert.ok(contrast(waarde('.nmc-pijl', 'fill'), baan) >= 3, 'arrow');
});
