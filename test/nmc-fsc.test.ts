import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Omgeving } from '../nmc/configuratie.ts';
import { maakTokens } from '../nmc/fsc.ts';
import { maakJwt, maakSleutel, startStub } from './hulp.ts';

const sleutel = maakSleutel('fsc');
// exp in seconden: het token verloopt op t = 1000 s.
const exp = 1000;
const token = maakJwt({ exp }, sleutel);
const manager = await startStub(() => ({ status: 200, body: JSON.stringify({ access_token: token }) }));
after(() => manager.stop());

const omgeving = (id: string) => ({
  id, grantHash: 'grant', fsc: { managerUrl: manager.url, inwayUrl: '', outwayUrl: '', outwayOin: '0000' },
}) as Omgeving;

function opzet() {
  let nu = 0;
  const meldingen: unknown[] = [];
  const tokens = maakTokens(() => nu);
  const haal = (id = 'stable') => tokens.haal(omgeving(id), {}, (m) => void meldingen.push(m));
  return { tokens, haal, aantal: () => meldingen.length, zet: (ms: number) => (nu = ms) };
}

test('een bewaard token gaat mee tot 30 seconden voor het verloopt, daarna komt er een nieuw', async () => {
  const { haal, aantal, zet } = opzet();
  assert.equal(await haal(), token);
  assert.equal(aantal(), 1);
  zet(exp * 1000 - 30_001);
  await haal();
  assert.equal(aantal(), 1, 'net binnen de marge: bewaard token');
  zet(exp * 1000 - 30_000);
  await haal();
  assert.equal(aantal(), 2, 'op de marge: nieuw token');
});

test('tokens gelden per omgeving en per sectie', async () => {
  const een = opzet();
  await een.haal('stable');
  await een.haal('pr-1');
  assert.equal(een.aantal(), 2);
  const ander = opzet();
  await ander.haal('stable');
  assert.equal(ander.aantal(), 1, 'een tweede sectie deelt het token niet');
});

test('een token zonder leesbare exp wordt niet hergebruikt; een antwoord zonder token geeft een fout', async () => {
  const { tokens, haal, aantal } = opzet();
  tokens.bewaar(omgeving('stable'), { status: 200, headers: {}, body: '{"access_token":"geen-jwt"}' });
  await haal();
  assert.equal(aantal(), 1);
  assert.throws(() => tokens.bewaar(omgeving('stable'), { status: 200, headers: {}, body: '{}' }), /geen access_token/);
  assert.throws(() => tokens.bewaar(omgeving('stable'), { status: 401, headers: {}, body: '' }), /401/);
});
