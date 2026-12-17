// De aanroepen naar de Profielservice: alleen naar het ingestelde adres, rechtstreeks en zonder de gegevens van de NMC.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { leesConfiguratie } from '../nmc/configuratie.ts';
import { startMock, startStub } from './hulp.ts';

const inlog = { authorization: `Basic ${Buffer.from('fieldlab:wachtwoord-x').toString('base64')}` };
const basis = { WACHTWOORD: 'wachtwoord-x', TERUGMELDADRES: 'https://mock.example.nl' };
const id = '3f1a2b3c-0000-4000-8000-000000000001';
const partij = { identificatieType: 'BSN', identificatieNummer: '999993653' };

type Stub = Awaited<ReturnType<typeof startStub>>;
let profiel: Stub, nmc: Stub;
let mock: Awaited<ReturnType<typeof startMock>>;

before(async () => {
  profiel = await startStub((v) => {
    if (v.methode === 'DELETE') return { status: 204 };
    if (v.url.endsWith('/partij')) return { status: 200, body: '{"contactgegevens":[]}' };
    return { status: 201, body: JSON.stringify({ id, type: 'Email', waarde: 'donald@testbv.nl' }) };
  });
  nmc = await startStub(() => ({ status: 202, body: '{}' }));
  mock = await startMock({
    ...basis,
    NMC_TEST_OMGEVINGEN: JSON.stringify([
      { id: 'met', nmcUrl: nmc.url, profielUrl: `${profiel.url}/` , verbinding: 'outway', fsc: { outwayUrl: nmc.url } },
      { id: 'zonder', nmcUrl: nmc.url },
    ]),
    NMC_TEST_GRANT_HASH_MET: '$1$3$grant-geheim',
  });
  assert.ok(mock.draait, mock.log());
});
after(async () => {
  profiel.stop();
  nmc.stop();
  await mock.stop();
});

async function roepAan(invoer: object) {
  const a = await fetch(`${mock.url}/api/nmc-test/aanroep`, {
    method: 'POST', headers: { ...inlog, 'content-type': 'application/json' }, body: JSON.stringify(invoer),
  });
  return { status: a.status, uitkomst: await a.json() };
}

test('het adres van de Profielservice staat per omgeving, of in één keer voor het patroon', () => {
  const env = { ...basis, NMC_TEST_URL_PATROON: 'https://nmc-<deployment>.example.nl' };
  assert.equal(leesConfiguratie({ ...env })!.lijst!.maakOmgeving('pr-1', 'PR 1').profielUrl, '');
  const c = leesConfiguratie({
    ...env, NMC_TEST_PROFIEL_URL: 'https://profiel.example.nl/',
    NMC_TEST_OMGEVINGEN: '[{"id":"a","nmcUrl":"http://a.example"},{"id":"b","nmcUrl":"http://b.example","profielUrl":"http://p.example"}]',
  })!;
  assert.equal(c.lijst!.maakOmgeving('pr-1', 'PR 1').profielUrl, 'https://profiel.example.nl');
  // De waarde voor het patroon geldt niet voor eigen omgevingen.
  assert.deepEqual(c.omgevingen.map((o) => o.profielUrl), ['', 'http://p.example']);
  assert.throws(() => leesConfiguratie({ ...env, NMC_TEST_PROFIEL_URL: 'ftp://x' }), /NMC_TEST_PROFIEL_URL/);
});

test('het scherm hoort per omgeving of er een Profielservice is', async () => {
  const c = await (await fetch(`${mock.url}/api/nmc-test/configuratie`, { headers: inlog })).json();
  assert.deepEqual(c.omgevingen.map((o: { profielUrl?: string }) => o.profielUrl), [profiel.url, undefined]);
  assert.ok(!c.aanroepen.some((a: { id: string }) => a.id.startsWith('contactgegeven')), 'geen los formulier voor deze aanroepen');
});

test('toevoegen, opvragen en verwijderen gaan rechtstreeks naar het ingestelde adres', async () => {
  const body = JSON.stringify(partij);
  const toevoegen = await roepAan({ omgeving: 'met', aanroep: 'contactgegeven-toevoegen', body });
  assert.equal(toevoegen.uitkomst.zoalsVerwacht, true);
  await roepAan({ omgeving: 'met', aanroep: 'partij-opvragen', body });
  const weg = await roepAan({ omgeving: 'met', aanroep: 'contactgegeven-verwijderen', body, padwaarden: { contactgegevenId: id } });
  assert.equal(weg.uitkomst.zoalsVerwacht, true);
  assert.deepEqual(profiel.ontvangen.map((v) => [v.methode, v.url, v.body]), [
    ['POST', '/api/profielservice/v1/contactgegeven', body],
    ['POST', '/api/profielservice/v1/partij', body],
    ['DELETE', `/api/profielservice/v1/contactgegeven/${id}`, body],
  ]);
  assert.equal(nmc.ontvangen.length, 0);
  // De grant-hash is voor het contract met de NMC.
  assert.ok(profiel.ontvangen.every((v) => v.headers['fsc-grant-hash'] === undefined && v.headers['fsc-authorization'] === undefined));
});

test('een id dat geen UUID is komt niet in het pad', async () => {
  const eerder = profiel.ontvangen.length;
  for (const contactgegevenId of ['../../q/health', '', undefined, `${id}/x`]) {
    assert.equal((await roepAan({ omgeving: 'met', aanroep: 'contactgegeven-verwijderen', body: '{}', padwaarden: { contactgegevenId } })).status, 400);
  }
  assert.equal(profiel.ontvangen.length, eerder);
});

test('zonder adres gaat er niets uit en noemt de melding de instelling', async () => {
  const { status, uitkomst } = await roepAan({ omgeving: 'zonder', aanroep: 'partij-opvragen', body: '{}' });
  assert.equal(status, 409);
  assert.match(uitkomst.fout, /profielUrl/);
});

test('het log noemt de aanroepen zonder het adres en het nummer van de partij', async () => {
  await roepAan({ omgeving: 'met', aanroep: 'contactgegeven-toevoegen', body: JSON.stringify({ ...partij, type: 'Email', waarde: 'donald@testbv.nl' }) });
  assert.match(mock.log(), /"aanroep":"contactgegeven-toevoegen"/);
  assert.doesNotMatch(mock.log(), /donald|999993653|geheim/);
});
