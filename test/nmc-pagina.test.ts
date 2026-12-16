import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const hoofdmap = join(import.meta.dirname, '..');
const lees = (bestand: string) => readFile(join(hoofdmap, bestand), 'utf8');
const pagina = await lees('nmc.html');
const deel = (begin: string, eind: string) => {
  const van = pagina.indexOf(begin);
  assert.notEqual(van, -1, `${begin} ontbreekt`);
  return pagina.slice(van, pagina.indexOf(eind, van));
};

test('de kop toont het logo, de naam, de ondertitel en de navigatie', () => {
  const kop = deel('<nldd-skip-link', '</nldd-skip-link>');
  assert.match(kop, /<nldd-top-navigation-bar/);
  assert.match(kop, />TestDienstverlener</);
  assert.match(kop, />Testomgeving voor de Notificatiedienst</);
  assert.match(kop, /<nav[^>]*aria-label="[^"]+"[^>]*>\s*<ul\s+id="tabs"/);
});

test('de voet noemt de testomgeving en verwijst naar de startpagina', () => {
  const voet = deel('slot="footer"', '</nldd-page>');
  assert.match(voet, /testomgeving/);
  assert.match(voet, /<a\s[^>]*href="\/"/);
});

test('TestDienstverlener is de enige naam van de eigenaar, ook in de paginatitel', async () => {
  assert.match(pagina, /<title>[^<]*TestDienstverlener<\/title>/);
  const scherm = await lees('src/nmc.ts');
  assert.match(scherm, /document\.title = .*TestDienstverlener/);
  for (const tekst of [pagina, scherm]) assert.doesNotMatch(tekst, /Mock-dienstverlener/);
});

test('er is één h1, en de omgeving staat boven de aanroepen', () => {
  assert.equal(pagina.match(/<h1/g)?.length, 1);
  assert.ok(pagina.indexOf('id="omgeving"') < pagina.indexOf('id="aanroepen"'));
});

test('alleen nmc.html gebruikt de stijl van de NMC-pagina\'s', async () => {
  const bestanden = (await readdir(hoofdmap)).filter((b) => b.endsWith('.html'));
  const met = [];
  for (const b of bestanden) if ((await lees(b)).includes('/src/nmc.css')) met.push(b);
  assert.deepEqual(met, ['nmc.html']);
  assert.doesNotMatch(await lees('src/stijl.css'), /nmc/);
});

test('de pagina en haar stijl laden niets van een andere server', async () => {
  for (const tekst of [pagina, await lees('src/nmc.css')]) assert.doesNotMatch(tekst, /(?:https?:)?\/\/[a-z0-9]/i);
});

test('de actieve tab is gemarkeerd met aria-current en onderstreept, niet alleen met kleur', async () => {
  assert.match(await lees('src/nmc.ts'), /t === tab \? \{ 'aria-current': 'page' \}/);
  const stijl = await lees('src/nmc.css');
  const gewoon = stijl.match(/\.nmc-navigatie a \{([^}]*)\}/)?.[1] ?? '';
  const actief = stijl.match(/\.nmc-navigatie a\[aria-current\] \{([^}]*)\}/)?.[1] ?? '';
  assert.match(gewoon, /text-decoration: none/);
  assert.match(actief, /text-decoration: underline/);
});
