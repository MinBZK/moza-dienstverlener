import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { leesConfiguratie, ontbreektVoor } from '../nmc/configuratie.ts';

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

const patroon = 'https://nmcapi-<deployment>-nd-j7s.example.nl';
const metPatroon = (extra: Record<string, string> = {}) => ({ ...basis, NMC_TEST_URL_PATROON: patroon, ...extra });

test('met alleen een patroon staat de testsectie aan; alleen de deploymentnaam verschilt in het adres', () => {
  const c = leesConfiguratie(metPatroon())!;
  assert.deepEqual(c.omgevingen, []);
  assert.equal(c.lijst!.maakOmgeving('latest', 'latest').nmcUrl, 'https://nmcapi-latest-nd-j7s.example.nl');
  assert.equal(c.lijst!.maakOmgeving('pr-135', 'PR 135').nmcUrl, 'https://nmcapi-pr-135-nd-j7s.example.nl');
  for (const naam of ['stable', 'pr-', 'pr-0', 'pr-1x', 'PR-1', 'pr-1.kwaad.nl/', 'latest\n', '']) {
    assert.throws(() => c.lijst!.maakOmgeving(naam, naam), /deployment/, naam);
  }
});

test('zonder patroon is er geen lijst', () => {
  assert.equal(leesConfiguratie(env([omgeving]))!.lijst, undefined);
});

test('weigert een onbruikbaar patroon', () => {
  for (const p of ['https://nmc.example.nl', 'https://<deployment>.<deployment>.nl', 'ftp://<deployment>.nl', '<deployment>']) {
    assert.throws(() => leesConfiguratie(metPatroon({ NMC_TEST_URL_PATROON: p })), /NMC_TEST_URL_PATROON/, p);
  }
  assert.throws(() => leesConfiguratie(metPatroon({ WACHTWOORD: '' })), /WACHTWOORD/);
});

test('omgevingen uit het patroon delen verbinding, token en grant-hash; een eigen waarde gaat voor', () => {
  const c = leesConfiguratie(metPatroon({
    NMC_TEST_VERBINDING: 'direct-met-token',
    NMC_TEST_FSC: JSON.stringify({ managerUrl: 'https://mgr.example.nl', outwayOin: '00000000000000002000' }),
    NMC_TEST_CALLBACK_TOKEN: 'gedeeld-token',
    NMC_TEST_CALLBACK_TOKEN_PR_7: 'eigen-token',
    NMC_TEST_GRANT_HASH: 'gedeelde-hash',
  }))!;
  const latest = c.lijst!.maakOmgeving('latest', 'latest');
  assert.equal(latest.verbinding, 'direct-met-token');
  assert.equal(latest.fsc.managerUrl, 'https://mgr.example.nl');
  assert.equal(latest.callbackToken, 'gedeeld-token');
  assert.equal(latest.grantHash, 'gedeelde-hash');
  assert.equal(ontbreektVoor(latest, 'direct-met-token'), undefined);
  assert.equal(c.lijst!.maakOmgeving('pr-7', 'PR 7').callbackToken, 'eigen-token');
  assert.deepEqual([...c.geheimen].sort(), ['eigen-token', 'gedeeld-token', 'gedeelde-hash']);
});

test('het callback-token van de CHS komt per omgeving uit een eigen variabele, is een geheim en mag ontbreken', () => {
  const c = leesConfiguratie(env([omgeving, { id: 'zonder', nmcUrl: 'https://nmc.example.nl' }], { NMC_TEST_CHS_CALLBACK_TOKEN_PR_135: 'chs-token' }))!;
  assert.equal(c.omgevingen[0].chsCallbackToken, 'chs-token');
  assert.equal(c.omgevingen[0].callbackToken, '');
  assert.equal(c.omgevingen[1].chsCallbackToken, '');
  assert.deepEqual(c.geheimen, ['chs-token']);
});

test('omgevingen uit het patroon delen het CHS-token; een eigen waarde gaat voor', () => {
  const c = leesConfiguratie(metPatroon({ NMC_TEST_CHS_CALLBACK_TOKEN: 'gedeeld-chs', NMC_TEST_CHS_CALLBACK_TOKEN_PR_7: 'eigen-chs' }))!;
  assert.equal(c.lijst!.maakOmgeving('latest', 'latest').chsCallbackToken, 'gedeeld-chs');
  assert.equal(c.lijst!.maakOmgeving('pr-7', 'PR 7').chsCallbackToken, 'eigen-chs');
  assert.deepEqual([...c.geheimen].sort(), ['eigen-chs', 'gedeeld-chs']);
  assert.equal(leesConfiguratie(metPatroon())!.lijst!.maakOmgeving('latest', 'latest').chsCallbackToken, '');
});

test('de gedeelde waarden gelden niet voor omgevingen uit NMC_TEST_OMGEVINGEN', () => {
  const c = leesConfiguratie(env([omgeving], { NMC_TEST_CALLBACK_TOKEN: 'x', NMC_TEST_GRANT_HASH: 'y' }))!;
  assert.equal(c.omgevingen[0].callbackToken, '');
  assert.equal(c.omgevingen[0].grantHash, '');
});

test('de inway en de outway vragen per omgeving een eigen grant-hash: het contract bepaalt welke NMC antwoordt', () => {
  const fsc = JSON.stringify({ managerUrl: 'https://mgr.example.nl', inwayUrl: 'https://inway.example.nl', outwayUrl: 'https://outway.example.nl', outwayOin: '00000000000000002000' });
  const c = leesConfiguratie(metPatroon({ NMC_TEST_FSC: fsc, NMC_TEST_GRANT_HASH: 'gedeeld', NMC_TEST_GRANT_HASH_PR_7: 'eigen' }))!;
  const latest = c.lijst!.maakOmgeving('latest', 'latest');
  assert.equal(ontbreektVoor(latest, 'inway'), 'NMC_TEST_GRANT_HASH_LATEST');
  assert.equal(ontbreektVoor(latest, 'outway'), 'NMC_TEST_OUTWAY_GRANT_HASH_LATEST');
  const eigen = c.lijst!.maakOmgeving('pr-7', 'PR 7');
  assert.equal(ontbreektVoor(eigen, 'inway'), undefined);
  assert.equal(ontbreektVoor(eigen, 'outway'), undefined);
  assert.throws(() => leesConfiguratie(metPatroon({ NMC_TEST_FSC: fsc, NMC_TEST_VERBINDING: 'inway', NMC_TEST_GRANT_HASH: 'gedeeld' })), /NMC_TEST_GRANT_HASH_LATEST/);
  assert.throws(() => leesConfiguratie(metPatroon({ NMC_TEST_FSC: 'geen json' })), /NMC_TEST_FSC/);
  assert.throws(() => leesConfiguratie(metPatroon({ NMC_TEST_VERBINDING: 'anders' })), /verbinding/);
});
