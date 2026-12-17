import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request, type IncomingMessage } from 'node:http';
import { tabs } from '../nmc/aanroepen.ts';
import { startMock } from './hulp.ts';

const inlog = { authorization: `Basic ${Buffer.from('fieldlab:wachtwoord-x').toString('base64')}` };
const sectieAan = {
  WACHTWOORD: 'wachtwoord-x',
  TERUGMELDADRES: 'https://mock.example.nl',
  NMC_TEST_OMGEVINGEN: JSON.stringify([{ id: 'stable', naam: 'Stable', nmcUrl: 'http://127.0.0.1:9' }]),
};
const paden = ['/nmc', ...tabs.map((t) => `/nmc/${t.id}`)];

// Het pad gaat letterlijk over de lijn en een doorverwijzing wordt niet gevolgd.
async function haal(poort: number, path: string, headers: Record<string, string> = inlog) {
  const verzoek = request({ host: '127.0.0.1', port: poort, path, headers }).end();
  const [antwoord] = (await once(verzoek, 'response')) as [IncomingMessage];
  let body = '';
  for await (const deel of antwoord) body += deel;
  return { status: antwoord.statusCode, naar: antwoord.headers.location, headers: antwoord.headers, body };
}

// De gebouwde versie leest dist/; draai dus eerst "npm run build".
for (const [naam, opties] of [['gebouwde versie', []], ['ontwikkelmodus', ['--dev']]] as [string, string[]][]) {
  test(`${naam}: adressen van de testsectie met een slash aan het eind`, async (t) => {
    const mock = await startMock(sectieAan, opties);
    assert.ok(mock.draait, mock.log());
    try {
      await t.test('verwijzen met 308 door naar het adres zonder slash, met de zoekparameters', async () => {
        for (const pad of paden) {
          for (const zoek of ['', '?a=1&b=x%20y', '?naar=//example.com/']) {
            const a = await haal(mock.poort, `${pad}/${zoek}`);
            assert.deepEqual([a.status, a.naar], [308, pad + zoek], `${pad}/${zoek}`);
          }
        }
      });

      await t.test('zonder slash komt de pagina zelf, en die mag niet in een frame', async () => {
        for (const pad of paden) {
          const a = await haal(mock.poort, `${pad}?a=1`);
          assert.deepEqual([a.status, a.naar], [200, undefined], pad);
          assert.match(a.body, /<title>NMC testen/, pad);
          assert.equal(a.headers['x-frame-options'], 'DENY', pad);
        }
      });

      await t.test('een doorverwijzing blijft altijd op deze site', async () => {
        for (const pad of ['//example.com/', '/nmc//example.com/', '/nmc//', '/nmc/webhook//', '//nmc/', '/nmc/%2f%2fexample.com/']) {
          assert.equal((await haal(mock.poort, pad)).naar, undefined, pad);
        }
        for (const pad of ['//example.com/nmc/', 'http://example.com/nmc/', '/\\example.com/nmc/']) {
          assert.equal((await haal(mock.poort, pad)).naar, '/nmc', pad);
        }
      });

      await t.test('een onbekende pagina geeft 404', async () => {
        for (const pad of ['/nmc/bestaat-niet', '/nmc/bestaat-niet/']) {
          const a = await haal(mock.poort, pad);
          assert.deepEqual([a.status, a.naar], [404, undefined], pad);
        }
      });

      await t.test('zonder inlog blijft het antwoord 401', async () => {
        for (const pad of paden.flatMap((p) => [p, `${p}/`])) {
          const a = await haal(mock.poort, pad, {});
          assert.deepEqual([a.status, a.naar], [401, undefined], pad);
        }
      });

      await t.test('andere pagina\'s en /api/ verwijzen niet door', async () => {
        for (const pad of ['/', '/werkscherm.html', '/werkscherm.html/', '/presentatie/', '/api/logboek', '/api/logboek/', '/api/nmc-test/configuratie/']) {
          assert.equal((await haal(mock.poort, pad)).naar, undefined, pad);
        }
        assert.equal((await haal(mock.poort, '/api/logboek')).status, 200);
      });
    } finally {
      await mock.stop();
    }
  });

  test(`${naam}: zonder testsectie verwijst niets door`, async () => {
    const mock = await startMock({}, opties);
    assert.ok(mock.draait, mock.log());
    try {
      for (const pad of paden) {
        const a = await haal(mock.poort, `${pad}/`);
        assert.deepEqual([a.status, a.naar], [404, undefined], `${pad}/`);
      }
    } finally {
      await mock.stop();
    }
  });
}
