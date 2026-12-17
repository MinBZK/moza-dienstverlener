// De use cases van begin tot eind: de echte server ertussen, met een nagebootste NMC en Profielservice.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { maakRunner, verstreken, type Klok, type Roep, type Run } from '../nmc/run.ts';
import { duurTekst, meldingVan, uitslagVan } from '../nmc/run-tekst.ts';
import { controleerInvoer, useCases, type Invoer } from '../nmc/usecases.ts';
import { startMock, startStub } from './hulp.ts';

const inlog = { authorization: `Basic ${Buffer.from('fieldlab:wachtwoord-x').toString('base64')}` };
const contactId = '3f1a2b3c-0000-4000-8000-000000000001';
const notificatieId = '0f9e8d7c-6b5a-4c3d-8e1f-2a3b4c5d6e7f';
const decentraal = useCases.find((u) => u.id === 'decentraal')!;
const centraal = useCases.find((u) => u.id === 'centraal')!;
const met = { id: 'met', naam: 'Met profiel', profielUrl: 'ja' };
const zonder = { id: 'zonder', naam: 'Zonder profiel' };
const invoer: Invoer = {
  emailAdres: 'donald@testbv.nl', identificatieType: 'BSN', identificatieNummer: '999993653',
  gegevens: { voornaam: 'Donald' }, limietMs: 60_000,
};

type Overgang = { status: string; reden?: string; sequence?: number; subject?: string };
type Stub = Awaited<ReturnType<typeof startStub>>;
type Antwoord = { status: number; headers?: Record<string, string>; body?: string };
let nmc: Stub, profiel: Stub;
let mock: Awaited<ReturnType<typeof startMock>>;

// De stand van de stubs; elke test begint opnieuw.
let feed: object[];
// Per keer dat de feed na het versturen wordt gelezen: de overgangen die er dan bij komen.
let verloop: Overgang[][];
let verstuurd: boolean;
let adressen: string[];
let storing: (v: { methode: string; url: string }) => Antwoord | undefined;

const event = (o: Overgang, nr: number) => ({
  id: `e-${nr}`, subject: o.subject ?? notificatieId, sequence: String(o.sequence ?? nr).padStart(19, '0'),
  time: '2026-12-16T10:00:00Z', data: { nieuweStatus: o.status, ...(o.reden ? { reden: o.reden } : {}), versie: nr },
});

before(async () => {
  nmc = await startStub((v) => {
    const fout = storing(v);
    if (fout) return fout;
    if (v.methode === 'PUT') return { status: 204 };
    if (v.methode === 'POST') {
      verstuurd = true;
      return { status: 202, body: JSON.stringify({ notificatieId }) };
    }
    if (verstuurd) for (const o of verloop.shift() ?? []) feed.push(event(o, feed.length + 1));
    const cursor = new URL(v.url, 'http://x').searchParams.get('cursor');
    const van = Number(cursor?.slice(1) ?? 0);
    const events = feed.slice(van, van + 2);
    const eind = van + events.length;
    return { status: 200, body: JSON.stringify({ events, ...(eind ? { cursor: `c${eind}` } : {}) }) };
  });
  profiel = await startStub((v) => {
    const fout = storing(v);
    if (fout) return fout;
    const body = JSON.parse(v.body);
    if (v.methode === 'DELETE') {
      adressen = [];
      return { status: 204 };
    }
    if (v.url.endsWith('/partij')) return { status: 200, body: JSON.stringify({ contactgegevens: adressen.map((waarde) => ({ id: contactId, type: 'Email', waarde })) }) };
    if (adressen.includes(body.waarde)) return { status: 409, body: '{"title":"Bestaat al"}' };
    adressen.push(body.waarde);
    return { status: 201, body: JSON.stringify({ id: contactId, type: 'Email', waarde: body.waarde }) };
  });
  mock = await startMock({
    WACHTWOORD: 'wachtwoord-x', TERUGMELDADRES: 'https://mock.example.nl',
    NMC_TEST_OMGEVINGEN: JSON.stringify([{ id: 'met', nmcUrl: nmc.url, profielUrl: profiel.url }, { id: 'zonder', nmcUrl: nmc.url }]),
  });
  assert.ok(mock.draait, mock.log());
});
after(async () => {
  nmc.stop();
  profiel.stop();
  await mock.stop();
});
beforeEach(() => {
  nmc.ontvangen.length = 0;
  profiel.ontvangen.length = 0;
  feed = [1, 2, 3].map((nr) => event({ status: 'bezorgd', subject: 'n-ander' }, nr));
  verloop = [[{ status: 'aangenomen' }], [], [{ status: 'verzonden' }], [{ status: 'bezorgd' }]];
  verstuurd = false;
  adressen = [];
  storing = () => undefined;
});

const roep: Roep = async (verzoek) => {
  const a = await fetch(`${mock.url}/api/nmc-test/aanroep`, { method: 'POST', headers: { ...inlog, 'content-type': 'application/json' }, body: JSON.stringify(verzoek) });
  const uit = await a.json();
  if (!a.ok) throw new Error(uit.fout);
  return uit;
};

// Een klok die niet echt wacht; `bijWachten` grijpt in tijdens een wachttijd.
function opzet(bijWachten: (keer: number) => void = () => {}, via = roep) {
  let nu = 0;
  const wachttijden: number[] = [];
  const klok: Klok = {
    nu: () => nu,
    wacht: async (ms) => {
      wachttijden.push(ms);
      nu += ms;
      bijWachten(wachttijden.length);
    },
  };
  return { runner: maakRunner(via, klok), wachttijden };
}

async function voerUit(useCase = decentraal, omgeving: typeof zonder = zonder, extra: Partial<Invoer> = {}) {
  const { runner, wachttijden } = opzet();
  const run = await runner.start(useCase, omgeving, { ...invoer, ...extra })!;
  return { run, wachttijden };
}
const standen = (run: Run) => run.stappen.map((s) => s.stand);
const verzoeken = (stub: Stub) => stub.ontvangen.map((v) => `${v.methode} ${v.url.split('/v1')[1]}`);

test('decentraal: leest tot het einde van de feed, verstuurt, volgt tot bezorgd en bevestigt de laatste cursor', async () => {
  const { run, wachttijden } = await voerUit();
  assert.equal(run.uitslag?.soort, 'geslaagd');
  assert.deepEqual(standen(run), ['geslaagd', 'geslaagd', 'geslaagd', 'geslaagd']);
  const gedaan = verzoeken(nmc);
  assert.deepEqual(gedaan.slice(0, 5), [
    'GET /notificaties/events?limiet=500', 'GET /notificaties/events?cursor=c2&limiet=500', 'GET /notificaties/events?cursor=c3&limiet=500',
    'POST /decentraal/notificaties', 'GET /notificaties/events?cursor=c3&limiet=500',
  ]);
  assert.equal(gedaan.at(-1), 'PUT /notificaties/events/bevestiging');
  assert.deepEqual(JSON.parse(nmc.ontvangen.at(-1)!.body), { cursor: 'c6' });
  assert.deepEqual(JSON.parse(nmc.ontvangen[3].body), { emailAdres: 'donald@testbv.nl', berichtType: 'Demo template', berichtgegevens: { voornaam: 'Donald' } });
  assert.deepEqual(run.stappen[2].statussen.map((s) => s.status), ['aangenomen', 'verzonden', 'bezorgd']);
  assert.ok(wachttijden.length === 3 && wachttijden.every((ms) => ms >= 2_000), 'een paar seconden tussen de aanroepen');
  assert.equal(run.stappen[2].duurMs, wachttijden.reduce((a, b) => a + b));
  // De lege poll ertussen blijft niet bewaard, de andere wel.
  assert.equal(run.stappen[2].aanroepen.length, 3);
  assert.equal(run.stappen[2].aantalAanroepen, 4);
  assert.equal(run.stappen[1].aanroepen[0].verzoek.url, `${nmc.url}/api/nmc/v1/decentraal/notificaties`);
});

test('centraal: voegt het adres toe, controleert het, verstuurt en ruimt het weer op', async () => {
  const { run } = await voerUit(centraal, met);
  assert.equal(run.uitslag?.soort, 'geslaagd');
  assert.ok(run.stappen.every((s) => s.stand === 'geslaagd'));
  assert.deepEqual(verzoeken(profiel), ['POST /contactgegeven', 'POST /partij', `DELETE /contactgegeven/${contactId}`]);
  const partij = { identificatieType: 'BSN', identificatieNummer: '999993653' };
  assert.deepEqual(profiel.ontvangen.map((v) => JSON.parse(v.body)), [{ ...partij, type: 'Email', waarde: 'donald@testbv.nl' }, partij, partij]);
  const post = nmc.ontvangen.find((v) => v.methode === 'POST')!;
  assert.match(post.url, /\/centraal\/notificaties$/);
  assert.deepEqual(JSON.parse(post.body), { ...partij, berichtType: 'Demo template', berichtgegevens: { voornaam: 'Donald' } });
});

test('centraal: een adres dat er al was is goed en blijft staan', async () => {
  adressen = ['donald@testbv.nl'];
  const { run } = await voerUit(centraal, met, { emailAdres: 'donald@testbv.nl' });
  assert.equal(run.uitslag?.soort, 'geslaagd');
  assert.equal(run.stappen[0].stand, 'geslaagd');
  assert.equal(run.stappen.at(-1)!.stand, 'overgeslagen');
  assert.ok(!verzoeken(profiel).some((v) => v.startsWith('DELETE')));
});

test('centraal zonder Profielservice slaat die stappen over met de reden, en loopt verder', async () => {
  const { run } = await voerUit(centraal, zonder);
  assert.equal(run.uitslag?.soort, 'geslaagd');
  assert.deepEqual(standen(run), ['overgeslagen', 'overgeslagen', 'geslaagd', 'geslaagd', 'geslaagd', 'geslaagd', 'overgeslagen']);
  for (const i of [0, 1, 6]) assert.match(run.stappen[i].reden!, /Profielservice/);
  assert.equal(profiel.ontvangen.length, 0);
});

test('centraal: heeft de partij het adres niet, dan gaat er niets uit en wordt er opgeruimd', async () => {
  storing = (v) => (v.url.endsWith('/partij') ? { status: 200, body: '{"contactgegevens":[]}' } : undefined);
  const { run } = await voerUit(centraal, met);
  assert.equal(run.uitslag?.soort, 'mislukt');
  assert.deepEqual(standen(run), ['geslaagd', 'mislukt', 'overgeslagen', 'overgeslagen', 'overgeslagen', 'overgeslagen', 'geslaagd']);
  assert.equal(nmc.ontvangen.length, 0);
});

test('niet-bezorgbaar: de run mislukt met stap, status en reden, en ruimt op', async () => {
  verloop = [[{ status: 'verzonden' }], [{ status: 'niet-bezorgbaar', reden: 'onbereikbaar' }]];
  const { run } = await voerUit(centraal, met);
  assert.deepEqual(standen(run), ['geslaagd', 'geslaagd', 'geslaagd', 'geslaagd', 'mislukt', 'overgeslagen', 'geslaagd']);
  assert.equal(run.uitslag?.soort, 'mislukt');
  assert.equal(run.uitslag?.stap, run.stappen[4].titel);
  const { titel, tekst } = uitslagVan(run)!;
  assert.match(titel, /mislukt/i);
  assert.match(tekst, /Status volgen.*niet-bezorgbaar.*onbereikbaar/);
  assert.ok(!verzoeken(nmc).some((v) => v.startsWith('PUT')));
  assert.deepEqual(adressen, []);
});

test('bezorgstatus-onbekend is nog geen einde: een latere melding kan bezorgd zijn', async () => {
  verloop = [[{ status: 'bezorgstatus-onbekend' }], [], [{ status: 'bezorgd' }]];
  assert.equal((await voerUit()).run.uitslag?.soort, 'geslaagd');
});

test('de volgorde komt uit het volgnummer, niet uit de volgorde van de feed', async () => {
  verloop = [
    [{ status: 'verzonden', sequence: 13 }, { status: 'aangenomen', sequence: 11 }],
    [{ status: 'niet-bezorgbaar', reden: 'onbereikbaar', sequence: 15 }, { status: 'bezorgd', sequence: 14 }],
  ];
  const { run } = await voerUit();
  assert.equal(run.uitslag?.soort, 'mislukt');
  assert.deepEqual(run.stappen[2].statussen.map((s) => s.status), ['aangenomen', 'verzonden', 'bezorgd', 'niet-bezorgbaar']);
});

test('definitief-bezorgd slaagt alleen als bezorgd ook gezien is', async () => {
  verloop = [[{ status: 'bezorgd' }, { status: 'definitief-bezorgd' }]];
  assert.equal((await voerUit()).run.uitslag?.soort, 'geslaagd');
  verstuurd = false;
  verloop = [[{ status: 'definitief-bezorgd' }]];
  assert.equal((await voerUit()).run.uitslag?.soort, 'mislukt');
});

test('na de tijdslimiet is de uitslag geen eindstatus, los van een fout, en wordt er opgeruimd', async () => {
  verloop = [[{ status: 'verzonden' }]];
  const { run } = await voerUit(centraal, met, { limietMs: 10_000 });
  assert.equal(run.uitslag?.soort, 'geen-eindstatus');
  assert.equal(run.stappen[4].duurMs, 10_000);
  assert.equal(run.stappen.at(-1)!.stand, 'geslaagd');
  const { titel, tekst } = uitslagVan(run)!;
  assert.match(titel, /Geen eindstatus binnen de tijd/);
  assert.match(tekst, /verzonden/);
});

test('stoppen tijdens het wachten: er volgt geen aanroep meer, behalve het opruimen', async () => {
  verloop = [[{ status: 'verzonden' }]];
  let gelezen = 0;
  const { runner } = opzet((keer) => {
    if (keer !== 2) return;
    gelezen = nmc.ontvangen.length;
    runner.stop();
  });
  const run = await runner.start(centraal, met, invoer)!;
  assert.equal(run.uitslag?.soort, 'gestopt');
  assert.equal(nmc.ontvangen.length, gelezen);
  assert.equal(run.stappen.at(-1)!.stand, 'geslaagd');
  assert.deepEqual(adressen, []);
  assert.match(uitslagVan(run)!.tekst, /verzonden/);
});

test('stoppen terwijl het adres wordt toegevoegd: het antwoord wordt afgewacht en het adres gaat weer weg', async () => {
  const { runner } = opzet(undefined, async (verzoek) => {
    const antwoord = roep(verzoek);
    if (verzoek.aanroep === 'contactgegeven-toevoegen') runner.stop();
    return antwoord;
  });
  const run = await runner.start(centraal, met, invoer)!;
  assert.equal(run.uitslag?.soort, 'gestopt');
  assert.deepEqual(verzoeken(profiel), ['POST /contactgegeven', `DELETE /contactgegeven/${contactId}`]);
  assert.equal(nmc.ontvangen.length, 0);
});

test('stoppen breekt een wachttijd meteen af, ook met de echte klok', async () => {
  verloop = [];
  const runner = maakRunner(roep);
  const begin = performance.now();
  const klaar = runner.start(decentraal, zonder, invoer)!;
  runner.volg((run) => {
    if (run.stappen[2].aantalAanroepen > 0 && run.stappen[2].stand === 'bezig') setTimeout(() => runner.stop(), 50);
  });
  assert.equal((await klaar).uitslag?.soort, 'gestopt');
  assert.ok(performance.now() - begin < 2_500);
});

test('na een fout bij het versturen volgt alleen het opruimen, en het antwoord is te zien', async () => {
  storing = (v) => (v.url.endsWith('/notificaties') ? { status: 429, body: '{"title":"Quotum overschreden"}' } : undefined);
  const { run } = await voerUit(centraal, met);
  assert.deepEqual(standen(run), ['geslaagd', 'geslaagd', 'geslaagd', 'mislukt', 'overgeslagen', 'overgeslagen', 'geslaagd']);
  assert.match(uitslagVan(run)!.tekst, /429.*Quotum overschreden/);
  assert.equal(run.stappen[3].aanroepen[0].antwoord?.status, 429);
  assert.equal(verzoeken(nmc).filter((v) => v.startsWith('POST')).length, 1, 'versturen wordt niet herhaald');
});

test('mislukt het opruimen, dan is de run mislukt en zegt de uitslag dat het adres er nog staat', async () => {
  storing = (v) => (v.methode === 'DELETE' ? { status: 500 } : undefined);
  const { run } = await voerUit(centraal, met);
  assert.equal(run.uitslag?.soort, 'mislukt');
  assert.match(uitslagVan(run)!.tekst, /staat nog bij de partij/);
  verstuurd = false;
  verloop = [[{ status: 'niet-bezorgbaar', reden: 'onbereikbaar' }]];
  adressen = [];
  const tweede = (await voerUit(centraal, met)).run;
  assert.match(uitslagVan(tweede)!.tekst, /niet-bezorgbaar.*staat nog bij de partij/);
});

test('krijgt het toevoegen geen antwoord, dan zegt de run dat het adres er kan staan', async () => {
  const { runner } = opzet(undefined, async (verzoek) => {
    if (verzoek.aanroep === 'contactgegeven-toevoegen') throw new Error('verbinding weg');
    return roep(verzoek);
  });
  const run = await runner.start(centraal, met, invoer)!;
  assert.equal(run.uitslag?.soort, 'mislukt');
  assert.match(run.stappen.at(-1)!.reden!, /niet bekend/);
});

test('een bereikte aanroeplimiet op de feed is geen fout: de run wacht zo lang als de NMC vraagt', async () => {
  let keer = 0;
  storing = (v) => (v.url.includes('/events') && v.methode === 'GET' && ++keer === 2 ? { status: 429, headers: { 'retry-after': '20' } } : undefined);
  const { run, wachttijden } = await voerUit();
  assert.equal(run.uitslag?.soort, 'geslaagd');
  assert.equal(wachttijden[0], 20_000);
});

test('een lege feed heeft nog geen cursor; het volgen begint dan bij het begin', async () => {
  feed = [];
  const { run } = await voerUit();
  assert.equal(run.uitslag?.soort, 'geslaagd');
  assert.deepEqual(JSON.parse(nmc.ontvangen.at(-1)!.body), { cursor: 'c3' });
});

test('er loopt één run tegelijk, met de omgeving en invoer van het begin', async () => {
  const { runner } = opzet();
  const omgeving = { ...zonder };
  const eigenInvoer = { ...invoer, gegevens: { voornaam: 'Eerst' } };
  const eerste = runner.start(decentraal, omgeving, eigenInvoer);
  assert.equal(runner.start(decentraal, omgeving, eigenInvoer), undefined);
  assert.equal(runner.start(centraal, met, invoer), undefined);
  omgeving.id = 'met';
  omgeving.naam = 'Anders';
  eigenInvoer.gegevens.voornaam = 'Later';
  const run = await eerste!;
  assert.deepEqual(run.omgeving, { id: 'zonder', naam: 'Zonder profiel' });
  assert.equal(JSON.parse(nmc.ontvangen.find((v) => v.methode === 'POST')!.body).berichtgegevens.voornaam, 'Eerst');
  const tweede = runner.start(decentraal, zonder, invoer);
  assert.ok(tweede, 'na afloop kan een nieuwe run');
  runner.stop();
  await tweede;
});

test('een schermlezer hoort elke stap en status één keer, niet elke poll', async () => {
  verloop = [[{ status: 'verzonden' }], [], [], [], [{ status: 'bezorgd' }]];
  const { runner } = opzet();
  const gehoord: string[] = [];
  runner.volg((run) => {
    const melding = meldingVan(run);
    if (melding !== gehoord.at(-1)) gehoord.push(melding);
  });
  await runner.start(decentraal, zonder, invoer);
  assert.equal(new Set(gehoord).size, gehoord.length);
  // Begonnen, verzonden, bezorgd en klaar.
  assert.equal(gehoord.filter((m) => /Stap 3 van 4/.test(m)).length, 4, gehoord.join('\n'));
  assert.match(gehoord.at(-1)!, /geslaagd/i);
});

test('de invoer wordt gecontroleerd voor de start', () => {
  const fout = (extra: Partial<Invoer>, useCase = decentraal, profielservice = true) => controleerInvoer(useCase, { ...invoer, ...extra }, profielservice);
  assert.equal(fout({}), undefined);
  assert.match(fout({ emailAdres: 'geen adres' })!, /e-mailadres/);
  assert.match(fout({ limietMs: 0 })!, /wachttijd/i);
  assert.match(fout({ limietMs: Number.NaN })!, /wachttijd/i);
  assert.equal(fout({ identificatieNummer: 'x' }), undefined, 'decentraal heeft geen partij');
  assert.match(fout({ identificatieNummer: 'x' }, centraal)!, /nummer/);
  assert.match(fout({ identificatieType: 'KVK', identificatieNummer: '999993653' }, centraal)!, /KVK/);
  assert.equal(fout({ emailAdres: '' }, centraal, false), undefined, 'zonder Profielservice is het adres niet nodig');
});

test('de verstreken tijd in minuten en seconden', () => {
  assert.equal(verstreken(42_900), '0:42');
  assert.equal(verstreken(300_000), '5:00');
});

test('de duur van een stap: verstreken tijd met de limiet, daarna de gemeten duur', async () => {
  const { run } = await voerUit();
  const stap = { ...run.stappen[2], duurMs: undefined, begonnenOp: 1_000, limietMs: 300_000 };
  assert.equal(duurTekst({ ...stap, stand: 'bezig' }, 43_500), '0:42 van 5:00');
  assert.equal(duurTekst({ ...stap, stand: 'bezig', limietMs: undefined }, 43_500), '0:42');
  assert.equal(duurTekst({ ...stap, stand: 'geslaagd', duurMs: 420 }, 0), '420 ms');
  assert.equal(duurTekst({ ...stap, stand: 'geslaagd', duurMs: 61_000 }, 0), '1:01');
  assert.equal(duurTekst({ ...stap, stand: 'wacht', begonnenOp: undefined }, 0), '');
});
