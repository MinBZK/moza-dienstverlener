import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maakWebhookcontrole } from '../nmc/webhook.ts';
import { maakJwt, maakSleutel, webhookClaims } from './hulp.ts';

const url = 'https://mock.example.nl/events';
const body = '[{"id":"1"}]';
const sleutel = maakSleutel('k1');

function opzet(jwks: Record<string, unknown[]> = { stable: [sleutel.jwk] }) {
  let opgehaald = 0;
  let nu = Date.now();
  const controle = maakWebhookcontrole(url, () => Object.keys(jwks), async (id) => {
    opgehaald++;
    if (!jwks[id]) throw new Error('onbereikbaar');
    return { keys: jwks[id] as never[], maxAge: 3600 };
  }, () => nu);
  const lever = (jwt: string, b = body, cursor: string | undefined = 'c1') =>
    controle({ authorization: `Bearer ${jwt}`, cursor, body: Buffer.from(b) });
  return { lever, controle, jwks, aantal: () => opgehaald, later: (s: number) => (nu += s * 1000) };
}

test('een levering van de NMC wordt aangenomen, met de omgeving van de sleutel', async () => {
  const uit = await opzet({ stable: [sleutel.jwk], ander: [maakSleutel('k2').jwk] }).lever(maakJwt(webhookClaims(url, body, 'c1'), sleutel));
  assert.deepEqual(uit, { ok: true, omgevingen: ['stable'], kid: 'k1' });
});

test('de uitgever telt niet mee: de spec belooft geen iss, en de NMC kan hem anders instellen', async () => {
  const { lever } = opzet();
  const { iss: _, ...zonderIss } = webhookClaims(url, body, 'c1');
  assert.equal((await lever(maakJwt({ ...zonderIss, iss: 'https://ander.example.nl/nmc' }, sleutel))).ok, true);
  assert.equal((await lever(maakJwt(zonderIss, sleutel))).ok, true);
});

test('een levering die niet klopt wordt geweigerd', async () => {
  const geldig = webhookClaims(url, body, 'c1');
  const { lever, controle } = opzet();
  const nu = Math.floor(Date.now() / 1000);
  const gevallen: [string, Promise<{ ok: boolean }>][] = [
    ['geen token', controle({ authorization: undefined, cursor: 'c1', body: Buffer.from(body) })],
    ['geen JWT', lever('onzin')],
    ['andere sleutel', lever(maakJwt(geldig, { ...maakSleutel('k1') }))],
    ['onbekende kid', lever(maakJwt(geldig, maakSleutel('k9')))],
    ['alg none', lever(maakJwt(geldig, sleutel, { alg: 'none' }))],
    ['alg HS256', lever(maakJwt(geldig, sleutel, { alg: 'HS256' }))],
    ['andere ontvanger', lever(maakJwt({ ...geldig, aud: 'https://ander.example.nl/events' }, sleutel))],
    ['verlopen', lever(maakJwt({ ...geldig, exp: nu - 60 }, sleutel))],
    ['zonder exp', lever(maakJwt({ ...geldig, exp: undefined }, sleutel))],
    ['andere body', lever(maakJwt(geldig, sleutel), '[]')],
    ['andere cursor', lever(maakJwt(geldig, sleutel), body, 'c2')],
  ];
  for (const [naam, uitkomst] of gevallen) assert.equal((await uitkomst).ok, false, naam);
});

test('de JWKS wordt bewaard en bij een onbekende kid hooguit elke 30 seconden opnieuw opgehaald', async () => {
  const o = opzet();
  const jwt = maakJwt(webhookClaims(url, body, 'c1'), sleutel);
  await o.lever(jwt);
  await o.lever(jwt);
  assert.equal(o.aantal(), 1);
  const nieuw = maakSleutel('k2');
  const jwt2 = maakJwt(webhookClaims(url, body, 'c1'), nieuw);
  o.jwks.stable = [sleutel.jwk, nieuw.jwk];
  assert.equal((await o.lever(jwt2)).ok, false);
  assert.equal(o.aantal(), 1);
  o.later(31);
  assert.equal((await o.lever(jwt2)).ok, true);
  assert.equal(o.aantal(), 2);
});

test('een onbereikbare omgeving houdt een andere niet tegen; zonder sleutels is het tijdelijk', async () => {
  const jwt = maakJwt(webhookClaims(url, body, 'c1'), sleutel);
  const o = opzet({ stable: [sleutel.jwk], weg: undefined as never });
  assert.equal((await o.lever(jwt)).ok, true);
  const weg = await opzet({ weg: undefined as never }).lever(jwt);
  assert.equal(weg.ok, false);
  assert.equal('tijdelijk' in weg && weg.tijdelijk, true);
});

test('een onbekende kid ververst alle omgevingen in één ronde, zodat wachttijden niet optellen', async () => {
  let nu = Date.now();
  let traag = false;
  const gevraagd: string[] = [];
  const losgelaten: (() => void)[] = [];
  const controle = maakWebhookcontrole(url, () => ['kort', 'lang'], async (id) => {
    gevraagd.push(id);
    if (traag) await new Promise<void>((klaar) => losgelaten.push(klaar));
    return { keys: [sleutel.jwk] as never[], maxAge: id === 'kort' ? 10 : 3600 };
  }, () => nu);
  const lever = (s: ReturnType<typeof maakSleutel>) =>
    controle({ authorization: `Bearer ${maakJwt(webhookClaims(url, body, 'c1'), s)}`, cursor: 'c1', body: Buffer.from(body) });
  await lever(sleutel);
  gevraagd.length = 0;
  nu += 31_000;
  traag = true;
  const uitkomst = lever(maakSleutel('k9'));
  await new Promise((klaar) => setImmediate(klaar));
  assert.deepEqual(gevraagd, ['kort', 'lang']);
  for (const laatLos of losgelaten) laatLos();
  assert.equal((await uitkomst).ok, false);
});
