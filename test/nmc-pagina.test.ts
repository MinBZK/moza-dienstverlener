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
  assert.match(kop, />Mock Dienstverlener</);
  assert.match(kop, />Testomgeving voor de Notificatiedienst</);
  assert.match(kop, /<nav[^>]*aria-label="[^"]+"[^>]*>\s*<ul\s+id="tabs"/);
});

test('de voet noemt de testomgeving en verwijst naar de startpagina', () => {
  const voet = deel('slot="footer"', '</nldd-page>');
  assert.match(voet, /testomgeving/);
  assert.match(voet, /<a\s[^>]*href="\/"/);
  assert.match(voet, />Mock Dienstverlener</);
});

test('de demopagina buiten /nmc houden hun eigen spelling Mock-dienstverlener', async () => {
  for (const bestand of ['index.html', 'instellingen.html', 'portaal.html', 'scenario.html', 'werkscherm.html']) {
    const tekst = await lees(bestand);
    assert.match(tekst, /Mock-dienstverlener/, bestand);
    assert.doesNotMatch(tekst, /Mock Dienstverlener/, bestand);
  }
});

test('Mock Dienstverlener is de enige naam van de eigenaar, ook in de paginatitel', async () => {
  assert.match(pagina, /<title>[^<]*Mock Dienstverlener<\/title>/);
  const scherm = await lees('src/nmc.ts');
  assert.match(scherm, /document\.title = .*Mock Dienstverlener/);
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
  assert.match(await lees('src/nmc.ts'), /setAttribute\('aria-current', 'page'\)/);
  const stijl = await lees('src/nmc.css');
  const gewoon = stijl.match(/\.nmc-navigatie a \{([^}]*)\}/)?.[1] ?? '';
  const actief = stijl.match(/\.nmc-navigatie a\[aria-current\] \{([^}]*)\}/)?.[1] ?? '';
  assert.match(gewoon, /text-decoration: none/);
  assert.match(actief, /text-decoration: underline/);
});

test('een tabwissel laadt de pagina niet en is te horen voor een schermlezer', async () => {
  const scherm = await lees('src/nmc.ts');
  assert.match(scherm, /wisseltOpPagina\(/);
  assert.match(scherm, /addEventListener\('popstate'/);
  assert.doesNotMatch(scherm, /location\.(assign|href =|reload)/);
  assert.match(pagina, /<nldd-visually-hidden>\s*<p\s+id="tab-melding"\s+role="status"/);
});

test('hulp, webhook en het ophalen van events volgen de getoonde tab; alle tabs staan op de pagina', async () => {
  const scherm = await lees('src/nmc.ts');
  const toonTab = scherm.slice(scherm.indexOf('const toonTab'), scherm.indexOf('const wissel ='));
  assert.match(toonTab, /#hulp'\)\.hidden = tab\.id !== 'notifynl-callback'/);
  assert.match(toonTab, /#webhook'\)\.hidden = tab\.id !== 'webhook'/);
  assert.match(toonTab, /if \(tab\.id === 'webhook'\) events\.aan\(\);\s*else events\.uit\(\);/);
  assert.match(toonTab, /p\.hidden = id !== tab\.id/);
  assert.doesNotMatch(scherm, /setInterval\(/, 'events gaan alleen via herhaal, met hoogstens één timer');
  assert.match(scherm, /config\.aanroepen\.map\(\(a\) =>/, 'formulieren van alle tabs, niet alleen de getoonde');
  assert.equal(scherm.match(/\/api\/nmc-test\/configuratie/g)?.length, 1, 'de configuratie wordt één keer opgehaald');
});

test('de voortgang van een run is te horen buiten de panelen, en een poll niet', async () => {
  assert.match(pagina, /<nldd-visually-hidden>\s*<p\s+id="run-melding"\s+role="status"/);
  const scherm = await lees('src/usecases.ts');
  assert.match(scherm, /meldingVan\(run\)/);
  // Een banner meldt zichzelf aan de schermlezer; in de stappen zou dat bij elke poll gebeuren.
  assert.doesNotMatch(scherm.slice(scherm.indexOf('function maakStap')), /nldd-banner/);
});

test('het scherm van de use cases maakt formulieren van de lijst, en noemt geen use case zelf', async () => {
  const scherm = await lees('src/usecases.ts');
  assert.match(scherm, /useCases\.map\(/);
  assert.doesNotMatch(scherm, /centraal/i);
});
