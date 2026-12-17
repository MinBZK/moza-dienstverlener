import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request, type IncomingMessage } from 'node:http';
import { startMock } from './hulp.ts';

const inlog = { authorization: `Basic ${Buffer.from('fieldlab:wachtwoord-x').toString('base64')}` };

// fetch past een pad eerst aan; zo gaat het letterlijk over de lijn.
async function haal(poort: number, path: string): Promise<IncomingMessage> {
  const verzoek = request({ host: '127.0.0.1', port: poort, path }).end();
  const [antwoord] = (await once(verzoek, 'response')) as [IncomingMessage];
  await once(antwoord.resume(), 'end');
  return antwoord;
}

test('een pad dat niet te ontleden is krijgt 400 en stopt de app niet', async () => {
  const mock = await startMock({ WACHTWOORD: 'wachtwoord-x' });
  try {
    for (const pad of ['//', '///', '//[', 'http://', '//a:b/']) {
      assert.equal((await haal(mock.poort, pad)).statusCode, 400, pad);
      assert.equal((await haal(mock.poort, '/health')).statusCode, 200, `na ${pad}`);
    }
  } finally {
    await mock.stop();
  }
});

test('een fout in de controle van de inlog stopt de app niet', async () => {
  const kapot = `import crypto from 'node:crypto'; import { syncBuiltinESMExports } from 'node:module';
    crypto.timingSafeEqual = () => { throw new Error('kapot'); }; syncBuiltinESMExports();`;
  const mock = await startMock({
    WACHTWOORD: 'wachtwoord-x',
    NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(kapot)}`,
  });
  try {
    assert.equal((await fetch(mock.url, { headers: inlog })).status, 500);
    assert.equal((await fetch(`${mock.url}/health`)).status, 200);
  } finally {
    await mock.stop();
  }
});

test('een fout nadat het antwoord is begonnen stopt de app niet', async () => {
  const mock = await startMock({});
  try {
    // Zo diep genest dat het logboek niet meer naar JSON om te zetten is.
    const diep = '['.repeat(100_000) + ']'.repeat(100_000);
    assert.equal((await fetch(`${mock.url}/events`, { method: 'POST', body: diep })).status, 204);
    await assert.rejects(fetch(`${mock.url}/api/logboek`));
    assert.equal((await fetch(`${mock.url}/health`)).status, 200);
  } finally {
    await mock.stop();
  }
});

test('alleen de pagina\'s onder /nmc/ verbieden tonen in een frame', async () => {
  for (const opties of [[], ['--dev']]) {
    const mock = await startMock({}, opties);
    const headers = async (pad: string) => {
      const antwoord = await haal(mock.poort, pad);
      return [antwoord.headers['content-security-policy'], antwoord.headers['x-frame-options']];
    };
    try {
      // De laatste twee geven dezelfde pagina op een ander adres.
      for (const pad of ['notificaties', 'wijzigingen', 'webhook', 'notifynl-callback', 'fsc'].map((t) => `/nmc/${t}`).concat('/nmc.html', '//x//nmc.html')) {
        assert.deepEqual(await headers(pad), ["frame-ancestors 'none'", 'DENY'], `${pad} ${opties}`);
      }
      for (const pad of ['/', '/werkscherm.html', '/presentatie/index.html', '/api/logboek']) {
        assert.deepEqual(await headers(pad), [undefined, undefined], `${pad} ${opties}`);
      }
    } finally {
      await mock.stop();
    }
  }
});
