import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { camera, diagramVan, einde, maakVolger, plaats, type Diagram } from '../nmc/diagram.ts';
import type { Run, Stand, Status } from '../nmc/run.ts';
import { useCases } from '../nmc/usecases.ts';

const decentraal = useCases.find((u) => u.id === 'decentraal')!;
const centraal = useCases.find((u) => u.id === 'centraal')!;

const status = (s: string, nr: number): Status => ({ eventId: `e-${nr}`, status: s, volgnummer: String(nr).padStart(19, '0'), tijd: '2026-12-16T10:00:00Z' });

// Een run van de use case met de standen per stap, in volgorde.
function runVan(useCase = decentraal, standen: Stand[] = [], extra: Partial<Run> = {}, gezien: string[] = []): Run {
  return {
    useCase: { id: useCase.id, titel: useCase.titel },
    omgeving: { id: 'o', naam: 'O' },
    stappen: useCase.stappen.map(({ id, titel, wachtOpBezorging }, i) => ({
      id, titel, stand: standen[i] ?? 'wacht', aanroepen: [], aantalAanroepen: 0,
      statussen: wachtOpBezorging ? gezien.map(status) : [],
      ...(standen[i] === 'bezig' ? { begonnenOp: 0 } : {}),
      ...(wachtOpBezorging && standen[i] === 'bezig' ? { limietMs: 60_000 } : {}),
    })),
    stopt: false,
    ...extra,
  };
}

const standVan = (d: Diagram) => Object.fromEntries(d.blokken.map((b) => [b.id, b.stand]));

test('het diagram komt uit de definitie: een blok per stap, de vier statussen na de stap die wacht, start en uitslag', () => {
  for (const useCase of useCases) {
    const d = diagramVan(useCase, runVan(useCase));
    const stappen = d.blokken.filter((b) => b.soort === 'stap');
    assert.deepEqual(stappen.map((b) => b.titel), useCase.stappen.map((s) => s.titel));
    assert.equal(d.blokken[0].soort, 'begin');
    assert.equal(d.blokken.at(-1)!.soort, 'einde');
    const wacht = d.blokken.findIndex((b) => b.id === 'stap-volgen');
    assert.deepEqual(d.blokken.slice(wacht + 1, wacht + 5).map((b) => b.titel), ['aangenomen', 'in-verzending', 'verzonden', 'bezorgd']);
    // Een lijn tussen elk paar opeenvolgende blokken.
    assert.equal(d.lijnen.length, d.blokken.length - 1);
    assert.deepEqual(d.lijnen.map((l) => l.naar), d.blokken.slice(1).map((b) => b.id));
  }
});

test('de blokken staan bij wie het werk doet', () => {
  const bij = (d: Diagram) => Object.fromEntries(d.blokken.map((b) => [b.id, b.baan]));
  const d = bij(diagramVan(centraal, runVan(centraal)));
  assert.equal(d.begin, 'dienstverlener');
  assert.equal(d['stap-adres-toevoegen'], 'profielservice');
  assert.equal(d['stap-versturen'], 'nmc');
  assert.equal(d['status-aangenomen'], 'nmc');
  assert.equal(d['status-in-verzending'], 'nmc');
  assert.equal(d['status-verzonden'], 'notifynl');
  assert.equal(d['status-bezorgd'], 'notifynl');
  assert.equal(d.einde, 'dienstverlener');
  // Zonder stap bij de Profielservice heeft decentraal die baan niet.
  assert.ok(!Object.values(bij(diagramVan(decentraal, runVan(decentraal)))).includes('profielservice'));
});

test('lopend: de stap die bezig is is actief, de rest wacht', () => {
  const d = diagramVan(decentraal, runVan(decentraal, ['geslaagd', 'bezig']));
  assert.equal(d.fase, 'loopt');
  assert.equal(d.actief, 'stap-versturen');
  assert.equal(d.eindpunt, undefined);
  const s = standVan(d);
  assert.equal(s.begin, 'geslaagd');
  assert.equal(s['stap-feed-einde'], 'geslaagd');
  assert.equal(s['stap-versturen'], 'bezig');
  assert.equal(s['status-aangenomen'], 'wacht');
  assert.equal(s.einde, 'wacht');
  assert.equal(d.lijnen.find((l) => l.naar === 'stap-versturen')!.stand, 'bezig');
});

test('wachten: een status licht pas op als hij in de feed staat; de volgende is actief', () => {
  const zonder = diagramVan(decentraal, runVan(decentraal, ['geslaagd', 'geslaagd', 'bezig']));
  assert.equal(zonder.fase, 'wacht');
  assert.equal(zonder.actief, 'status-aangenomen');
  assert.equal(standVan(zonder)['status-aangenomen'], 'bezig');

  const d = diagramVan(decentraal, runVan(decentraal, ['geslaagd', 'geslaagd', 'bezig'], {}, ['aangenomen', 'in-verzending']));
  const s = standVan(d);
  assert.equal(s['stap-volgen'], 'bezig');
  assert.equal(s['status-aangenomen'], 'geslaagd');
  assert.equal(s['status-in-verzending'], 'geslaagd');
  assert.equal(s['status-verzonden'], 'bezig');
  assert.equal(s['status-bezorgd'], 'wacht');
  assert.equal(d.actief, 'status-verzonden');
});

test('een status die niet langskwam licht niet op, ook niet als een latere er is', () => {
  const s = standVan(diagramVan(decentraal, runVan(decentraal, ['geslaagd', 'geslaagd', 'geslaagd', 'geslaagd'], { uitslag: { soort: 'geslaagd' } }, ['aangenomen', 'bezorgd'])));
  assert.equal(s['status-aangenomen'], 'geslaagd');
  assert.equal(s['status-in-verzending'], 'wacht');
  assert.equal(s['status-verzonden'], 'wacht');
  assert.equal(s['status-bezorgd'], 'geslaagd');
});

test('geslaagd: geen actief blok meer, het hele diagram, de uitslag geslaagd', () => {
  const d = diagramVan(decentraal, runVan(decentraal, ['geslaagd', 'geslaagd', 'geslaagd', 'geslaagd'], { uitslag: { soort: 'geslaagd' } },
    ['aangenomen', 'in-verzending', 'verzonden', 'bezorgd']));
  assert.equal(d.fase, 'geslaagd');
  assert.equal(d.actief, undefined);
  assert.equal(d.eindpunt, undefined);
  assert.ok(d.blokken.every((b) => b.stand === 'geslaagd'));
});

test('mislukt: het eindpunt is de stap die misging, met de reden; de rest is overgeslagen', () => {
  const run = runVan(centraal, ['geslaagd', 'mislukt', 'overgeslagen', 'overgeslagen', 'overgeslagen', 'overgeslagen', 'geslaagd'],
    { uitslag: { soort: 'mislukt', stap: centraal.stappen[1].titel, reden: 'De partij heeft het e-mailadres niet.' } });
  run.stappen[1].reden = 'De partij heeft het e-mailadres niet.';
  const d = diagramVan(centraal, run);
  assert.equal(d.fase, 'mislukt');
  assert.equal(d.eindpunt, 'stap-adres-controleren');
  const s = standVan(d);
  assert.equal(s['stap-adres-controleren'], 'mislukt');
  assert.equal(d.blokken.find((b) => b.id === 'stap-adres-controleren')!.reden, 'De partij heeft het e-mailadres niet.');
  assert.equal(s['stap-versturen'], 'overgeslagen');
  assert.equal(s['status-aangenomen'], 'overgeslagen');
  assert.equal(s['stap-adres-verwijderen'], 'geslaagd');
  assert.equal(s.einde, 'mislukt');
});

test('mislukt bij het volgen: het eindpunt is de status die niet kwam, met de laatste status', () => {
  const run = runVan(decentraal, ['geslaagd', 'geslaagd', 'mislukt', 'overgeslagen'],
    { uitslag: { soort: 'mislukt', stap: decentraal.stappen[2].titel } }, ['aangenomen', 'niet-bezorgbaar']);
  run.stappen[2].statussen[1].reden = 'onbekend adres';
  const d = diagramVan(decentraal, run);
  assert.equal(d.eindpunt, 'status-in-verzending');
  const blok = d.blokken.find((b) => b.id === 'status-in-verzending')!;
  assert.equal(blok.stand, 'mislukt');
  assert.match(blok.reden!, /niet-bezorgbaar \(reden: onbekend adres\)/);
  assert.equal(standVan(d)['status-bezorgd'], 'wacht');
});

test('overgeslagen: een stap zonder Profielservice is overgeslagen, met de reden, en de run loopt door', () => {
  const run = runVan(centraal, ['overgeslagen', 'overgeslagen', 'bezig']);
  run.stappen[0].reden = 'Voor deze omgeving is geen Profielservice ingesteld.';
  const d = diagramVan(centraal, run);
  assert.equal(d.fase, 'loopt');
  assert.equal(d.actief, 'stap-feed-einde');
  const blok = d.blokken.find((b) => b.id === 'stap-adres-toevoegen')!;
  assert.equal(blok.stand, 'overgeslagen');
  assert.match(blok.reden!, /geen Profielservice/);
});

test('gestopt: tijdens het stoppen blijft het actief blok, daarna het eindpunt waar de run stopte', () => {
  const stopt = diagramVan(decentraal, runVan(decentraal, ['geslaagd', 'geslaagd', 'bezig'], { stopt: true }, ['aangenomen']));
  assert.equal(stopt.fase, 'stopt');
  assert.equal(stopt.actief, 'status-in-verzending');

  const run = runVan(decentraal, ['geslaagd', 'geslaagd', 'overgeslagen', 'overgeslagen'],
    { stopt: true, uitslag: { soort: 'gestopt', stap: decentraal.stappen[2].titel } }, ['aangenomen']);
  const d = diagramVan(decentraal, run);
  assert.equal(d.fase, 'gestopt');
  assert.equal(d.actief, undefined);
  assert.equal(d.eindpunt, 'status-in-verzending');
  const s = standVan(d);
  assert.equal(s['status-aangenomen'], 'geslaagd');
  assert.equal(s['status-in-verzending'], 'overgeslagen');
  assert.equal(s.einde, 'overgeslagen');
});

test('buiten de tijd: het eindpunt is de status die niet binnen de wachttijd kwam', () => {
  const d = diagramVan(decentraal, runVan(decentraal, ['geslaagd', 'geslaagd', 'mislukt', 'overgeslagen'],
    { uitslag: { soort: 'geen-eindstatus', stap: decentraal.stappen[2].titel } }, ['aangenomen', 'in-verzending', 'verzonden']));
  assert.equal(d.fase, 'geen-eindstatus');
  assert.equal(d.eindpunt, 'status-bezorgd');
  const blok = d.blokken.find((b) => b.id === 'status-bezorgd')!;
  assert.equal(blok.stand, 'mislukt');
  assert.match(blok.reden!, /wachttijd/);
  assert.equal(d.blokken.at(-1)!.stand, 'mislukt');
});

test('het beeld kan achterlopen: blokken na het getoonde blok wachten nog, het getoonde is actief', () => {
  const run = runVan(decentraal, ['geslaagd', 'geslaagd', 'bezig'], {}, ['aangenomen']);
  const d = diagramVan(decentraal, run, 'stap-feed-einde');
  assert.equal(d.actief, 'stap-feed-einde');
  assert.equal(d.fase, 'loopt');
  const s = standVan(d);
  assert.equal(s['stap-feed-einde'], 'geslaagd');
  assert.equal(s['stap-versturen'], 'wacht');
  assert.equal(s['status-aangenomen'], 'wacht');
  // De stand van de run zelf blijft zoals hij is.
  assert.equal(run.stappen[1].stand, 'geslaagd');
  // Met het einde getoond is het beeld gelijk aan de run.
  assert.deepEqual(diagramVan(decentraal, run, einde), diagramVan(decentraal, run));
});

test('de volger houdt elk blok een tijd in beeld en loopt dan bij, één blok tegelijk', () => {
  let tijd = 0;
  const v = maakVolger(1000, () => tijd);
  v.meld('a');
  assert.equal(v.getoond(), 'a');
  v.meld('b');
  v.meld('c');
  v.meld('c');
  assert.equal(v.getoond(), 'a');
  assert.equal(v.wachtTijd(), 1000);
  tijd = 999;
  assert.equal(v.getoond(), 'a');
  tijd = 1000;
  assert.equal(v.getoond(), 'b');
  tijd = 1500;
  assert.equal(v.getoond(), 'b');
  assert.equal(v.wachtTijd(), 500);
  tijd = 5000;
  assert.equal(v.getoond(), 'c');
  assert.equal(v.wachtTijd(), undefined);
});

test('de volger springt meteen naar het laatste blok, bijvoorbeeld na een tabwissel', () => {
  let tijd = 0;
  const v = maakVolger(1000, () => tijd);
  v.meld('a');
  v.meld('b');
  v.meld(einde);
  v.spring();
  assert.equal(v.getoond(), einde);
  assert.equal(v.wachtTijd(), undefined);
});

test('breed loopt het diagram van links naar rechts, smal van boven naar beneden, met een baan per partij', () => {
  const d = diagramVan(centraal, runVan(centraal));
  const rechts = plaats(d.blokken, 'rechts');
  const omlaag = plaats(d.blokken, 'omlaag');
  const [a, b] = [d.blokken[0].id, d.blokken[1].id];
  assert.ok(rechts.posities.get(b)!.x > rechts.posities.get(a)!.x);
  assert.ok(omlaag.posities.get(b)!.y > omlaag.posities.get(a)!.y);
  assert.deepEqual(rechts.banen.map((b) => b.naam), ['Mock Dienstverlener', 'Profielservice', 'NMC', 'NotifyNL']);
  // Elk blok ligt binnen zijn baan, en binnen het geheel.
  for (const p of [rechts, omlaag]) {
    for (const blok of d.blokken) {
      const r = p.posities.get(blok.id)!;
      const baan = p.banen.find((x) => x.baan === blok.baan)!.r;
      assert.ok(r.x >= baan.x && r.y >= baan.y && r.x + r.b <= baan.x + baan.b && r.y + r.h <= baan.y + baan.h, blok.id);
      assert.ok(r.x + r.b <= p.breedte && r.y + r.h <= p.hoogte);
    }
  }
});

test('de camera zet het doel in het midden en vergroot nooit boven ware grootte', () => {
  assert.deepEqual(camera({ x: 100, y: 0, b: 200, h: 100 }, { b: 400, h: 200 }), { x: 0, y: 50, schaal: 1 });
  const geheel = camera({ x: 0, y: 0, b: 2000, h: 500 }, { b: 1000, h: 500 });
  assert.equal(geheel.schaal, 0.5);
  assert.equal(geheel.x, 0);
  assert.equal(geheel.y, 125);
});

const lees = (bestand: string) => readFile(join(import.meta.dirname, '..', bestand), 'utf8');

test('het diagram gebruikt geen bibliotheek: alleen eigen modules', async () => {
  const scherm = await lees('src/diagram.ts') + await lees('src/diagram-bediening.ts');
  for (const [, van] of scherm.matchAll(/from '([^']+)'/g)) assert.match(van, /^\.\.?\//, van);
});

test('met prefers-reduced-motion beweegt er niets', async () => {
  const stijl = await lees('src/nmc.css');
  const rustig = stijl.slice(stijl.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(rustig, /\.nmc-diagram-vlak/);
  assert.match(rustig, /transition: none/);
  assert.match(rustig, /animation: none/);
});

test('the wheel alone and one finger keep scrolling the page', async () => {
  const scherm = await lees('src/diagram.ts');
  assert.match(await lees('src/nmc.css'), /\.nmc-diagram \{[^}]*touch-action: pan-x pan-y;/);
  assert.match(scherm, /het scrolwiel alleen scrolt de pagina/);
});

test('the diagram has one button for each view action, with a Dutch name', async () => {
  const scherm = await lees('src/diagram.ts');
  for (const naam of ['Inzoomen', 'Uitzoomen', 'Toon het hele diagram', 'Volg de run in het diagram']) {
    assert.equal(scherm.split(`'${naam}'`).length, 2, naam);
  }
});

test('the switch for following stands above the run, outside the card that is hidden without a run', async () => {
  assert.match(await lees('src/usecases.ts'), /delen: \[kaart\.volgen, kaart\.el,/);
});

test('de lijst met stappen staat onder het diagram en noemt wie het werk doet', async () => {
  const scherm = await lees('src/usecases.ts');
  assert.ok(scherm.indexOf('diagram.el,') < scherm.indexOf('    lijst,'));
  assert.match(scherm, /`bij \$\{bij\}`/);
});

test('terug op de tab Use cases toont het diagram meteen de stap van nu', async () => {
  const scherm = await lees('src/nmc.ts');
  assert.match(scherm, /if \(tab\.id === 'use-cases'\) runs\.getoond\(\);/);
  assert.match(await lees('src/diagram.ts'), /volger\.spring\(\)/);
});
