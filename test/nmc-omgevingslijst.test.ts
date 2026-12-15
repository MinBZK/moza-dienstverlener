import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { leesConfiguratie } from '../nmc/configuratie.ts';
import { maakOmgevingslijst } from '../nmc/omgevingslijst.ts';
import { startStub } from './hulp.ts';

type Stub = Awaited<ReturnType<typeof startStub>>;
let github: Stub, nmc: Stub;
let githubStatus = 200;
let pulls: object[] = [];
let draait: string[] = [];
let nu = 0;
let bijControle = () => {};

const pull = (number: number, title: string, type = 'User') => ({ number, title, user: { login: 'iemand', type } });

before(async () => {
  github = await startStub(() => ({ status: githubStatus, body: githubStatus === 200 ? JSON.stringify(pulls) : '{"message":"rate limit"}' }));
  nmc = await startStub((v) => {
    bijControle();
    return { status: draait.some((d) => v.url === `/${d}/q/health/ready`) ? 200 : 503 };
  });
});
after(() => {
  github.stop();
  nmc.stop();
});
beforeEach(() => {
  githubStatus = 200;
  pulls = [pull(12, 'Retentie'), pull(11, 'Bump quarkus', 'Bot'), pull(9, 'Webhook')];
  draait = ['latest', 'pr-12'];
  nu = 1_000_000_000_000;
  bijControle = () => {};
  github.ontvangen.length = 0;
  nmc.ontvangen.length = 0;
});

function maak() {
  const config = leesConfiguratie({
    WACHTWOORD: 'x', TERUGMELDADRES: 'https://mock.example.nl',
    NMC_TEST_URL_PATROON: `${nmc.url}/<deployment>`, NMC_TEST_GITHUB_API: github.url,
  })!;
  return maakOmgevingslijst(config.lijst!, () => {}, () => nu);
}
const kort = (lijst: ReturnType<typeof maak>) => lijst.keuzes().map((k) => [k.omgeving.id, k.omgeving.naam, k.beschikbaar]);

test('latest staat vooraan, dan de open pull requests zonder die van bots', async () => {
  const lijst = maak();
  assert.deepEqual(kort(lijst), [['latest', 'latest', true]]);
  await lijst.ververs();
  assert.deepEqual(kort(lijst), [
    ['latest', 'latest', true],
    ['pr-12', 'PR 12: Retentie', true],
    ['pr-9', 'PR 9: Webhook', false],
  ]);
  assert.equal(lijst.keuzes()[1].omgeving.nmcUrl, `${nmc.url}/pr-12`);
  const v = github.ontvangen[0];
  assert.match(v.url, /^\/repos\/MinBZK\/moza-notificatiemanagementcomponent\/pulls\?state=open&/);
  assert.equal(v.headers.authorization, undefined);
  assert.ok(v.headers['user-agent']);
});

test('de lijst wordt vijf minuten bewaard', async () => {
  const lijst = maak();
  await Promise.all([lijst.ververs(), lijst.ververs()]);
  nu += 4 * 60_000;
  await lijst.ververs();
  assert.equal(github.ontvangen.length, 1);
  nu += 2 * 60_000;
  await lijst.ververs();
  assert.equal(github.ontvangen.length, 2);
});

test('verversen met de hand controleert de previews meteen, maar vraagt GitHub hooguit eens per minuut', async () => {
  const lijst = maak();
  await lijst.ververs();
  draait.push('pr-9');
  nu += 10_000;
  await lijst.ververs(true);
  assert.equal(github.ontvangen.length, 1);
  assert.equal(lijst.keuzes()[2].beschikbaar, true);
  pulls = [pull(13, 'Nieuw'), ...pulls];
  nu += 60_000;
  await lijst.ververs(true);
  assert.equal(github.ontvangen.length, 2);
  assert.equal(lijst.keuzes()[1].omgeving.id, 'pr-13');
});

test('tijdens het verversen houdt een bekende pull request zijn laatste stand; een nieuwe is nog niet te kiezen', async () => {
  const lijst = maak();
  await lijst.ververs();
  pulls = [pull(13, 'Nieuw'), pull(12, 'Retentie, nieuwe titel'), pull(9, 'Webhook')];
  draait = ['pr-13', 'pr-9'];
  nu += 6 * 60_000;
  const standen: unknown[] = [];
  bijControle = () => standen.push(kort(lijst));
  await lijst.ververs();
  assert.deepEqual(standen[0], [
    ['latest', 'latest', true],
    ['pr-13', 'PR 13: Nieuw', false],
    ['pr-12', 'PR 12: Retentie, nieuwe titel', true],
    ['pr-9', 'PR 9: Webhook', false],
  ]);
  assert.deepEqual(lijst.keuzes().map((k) => k.beschikbaar), [true, true, false, true]);
});

test('zonder GitHub blijft de laatst bekende lijst staan, met een melding tot het weer lukt', async () => {
  const lijst = maak();
  await lijst.ververs();
  const eerder = kort(lijst);
  const opgehaaldOp = lijst.stand().opgehaaldOp;
  assert.equal(opgehaaldOp, new Date(nu).toISOString());
  assert.equal(lijst.stand().fout, undefined);

  githubStatus = 403;
  nu += 6 * 60_000;
  await lijst.ververs();
  assert.deepEqual(kort(lijst), eerder);
  assert.match(lijst.stand().fout!, /403/);
  assert.equal(lijst.stand().opgehaaldOp, opgehaaldOp);

  githubStatus = 200;
  nu += 6 * 60_000;
  await lijst.ververs();
  assert.equal(lijst.stand().fout, undefined);
});

test('een onbruikbaar nummer uit het antwoord van GitHub komt niet in een adres', async () => {
  pulls = [pull('1/../kwaad' as never, 'Kwaad'), pull(12, 'Retentie')];
  const lijst = maak();
  await lijst.ververs();
  assert.deepEqual(lijst.keuzes().map((k) => k.omgeving.id), ['latest', 'pr-12']);
});

test('een gesloten pull request verdwijnt uit de lijst; zonder pull requests blijft latest over', async () => {
  const lijst = maak();
  await lijst.ververs();
  pulls = [pull(9, 'Webhook')];
  nu += 6 * 60_000;
  await lijst.ververs();
  assert.deepEqual(lijst.keuzes().map((k) => k.omgeving.id), ['latest', 'pr-9']);
  pulls = [];
  nu += 6 * 60_000;
  await lijst.ververs();
  assert.deepEqual(kort(lijst), [['latest', 'latest', true]]);
  assert.equal(lijst.stand().fout, undefined);
});

test('een antwoord van GitHub dat geen lijst is laat de laatst bekende lijst staan', async () => {
  const lijst = maak();
  await lijst.ververs();
  const eerder = kort(lijst);
  pulls = { message: 'anders' } as never;
  nu += 6 * 60_000;
  await lijst.ververs();
  assert.deepEqual(kort(lijst), eerder);
  assert.ok(lijst.stand().fout);
});
