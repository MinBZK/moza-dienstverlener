import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { leesConfiguratie } from '../nmc/configuratie.ts';

const omgeving = { id: 'pr-135', naam: 'ZAD, PR 135', nmcUrl: 'https://nmc-pr-135.example.nl/' };
const basis = { WACHTWOORD: 'geheim', TERUGMELDADRES: 'https://mock.example.nl/' };
const env = (omgevingen: unknown, extra: Record<string, string> = {}) => ({
  ...basis,
  NMC_TEST_OMGEVINGEN: typeof omgevingen === 'string' ? omgevingen : JSON.stringify(omgevingen),
  ...extra,
});

test('zonder NMC_TEST_OMGEVINGEN staat de testsectie uit', () => {
  assert.equal(leesConfiguratie({}), undefined);
});

test('leest de omgevingen, met de geheimen uit eigen variabelen', () => {
  const c = leesConfiguratie(env([omgeving], {
    NMC_TEST_CALLBACK_TOKEN_PR_135: 'callback-token',
    NMC_TEST_GRANT_HASH_PR_135: '$1$3$abc',
  }))!;
  assert.equal(c.webhookUrl, 'https://mock.example.nl/events');
  assert.equal(c.omgevingen[0].nmcUrl, 'https://nmc-pr-135.example.nl');
  assert.equal(c.omgevingen[0].verbinding, 'direct');
  assert.equal(c.omgevingen[0].callbackToken, 'callback-token');
  assert.equal(c.omgevingen[0].grantHash, '$1$3$abc');
  assert.equal(c.omgevingen[0].outwayGrantHash, '$1$3$abc');
});

test('start niet zonder inlog of terugmeldadres', () => {
  assert.throws(() => leesConfiguratie(env([omgeving], { WACHTWOORD: '' })), /WACHTWOORD/);
  assert.throws(() => leesConfiguratie(env([omgeving], { TERUGMELDADRES: '' })), /TERUGMELDADRES/);
});

test('weigert een onbruikbare lijst', () => {
  assert.throws(() => leesConfiguratie(env('geen json')), /NMC_TEST_OMGEVINGEN/);
  assert.throws(() => leesConfiguratie(env([])), /NMC_TEST_OMGEVINGEN/);
  assert.throws(() => leesConfiguratie(env([omgeving, omgeving])), /pr-135/);
  assert.throws(() => leesConfiguratie(env([{ ...omgeving, id: 'PR 135' }])), /id/);
  assert.throws(() => leesConfiguratie(env([{ ...omgeving, nmcUrl: 'file:///etc/passwd' }])), /nmcUrl/);
  assert.throws(() => leesConfiguratie(env([{ ...omgeving, nmcUrl: 'https://a:b@example.nl' }])), /nmcUrl/);
  assert.throws(() => leesConfiguratie(env([{ ...omgeving, verbinding: 'anders' }])), /verbinding/);
});

test('een verbinding via FSC vraagt om de adressen en de grant-hash', () => {
  const fsc = { managerUrl: 'https://mgr.example.nl', inwayUrl: 'https://inway.example.nl', outwayOin: '00000000000000002000' };
  assert.throws(() => leesConfiguratie(env([{ ...omgeving, verbinding: 'inway' }])), /managerUrl/);
  assert.throws(() => leesConfiguratie(env([{ ...omgeving, verbinding: 'inway', fsc }])), /NMC_TEST_GRANT_HASH_PR_135/);
  assert.throws(() => leesConfiguratie(env([{ ...omgeving, verbinding: 'outway', fsc }])), /outwayUrl/);
  const c = leesConfiguratie(env([{ ...omgeving, verbinding: 'inway', fsc }], { NMC_TEST_GRANT_HASH_PR_135: 'x' }))!;
  assert.equal(c.omgevingen[0].fsc.inwayUrl, 'https://inway.example.nl');
});

test('het FSC-certificaat mag als PEM in de variabele staan', () => {
  const pem = '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----';
  const c = leesConfiguratie(env([omgeving], { NMC_TEST_FSC_CERT: pem, NMC_TEST_FSC_KEY: pem }))!;
  assert.equal(c.tls.cert, pem);
  assert.throws(() => leesConfiguratie(env([omgeving], { NMC_TEST_FSC_CERT: pem })), /NMC_TEST_FSC_KEY/);
});

test('een sleutel zonder PEM-kop komt niet in de foutmelding', () => {
  const sleutel = 'TUlJRXZRSUJBREFOQmdrcWhraUc5dzBCQVFFRkFBU0M';
  const pem = '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----';
  assert.throws(
    () => leesConfiguratie(env([omgeving], { NMC_TEST_FSC_CERT: pem, NMC_TEST_FSC_KEY: sleutel })),
    (e) => !inspect(e).includes(sleutel) && /NMC_TEST_FSC_KEY/.test(String(e)),
  );
});
