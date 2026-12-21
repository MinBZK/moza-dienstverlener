// Het workflowdiagram van een run: blokken per stap en per status van de notificatie, in de baan
// van wie het werk doet. Alles volgt uit de definitie van de use case en de stand van de run.

import type { Run, Stand } from './run.ts';
import { statusTekst } from './run-tekst.ts';
import type { Baan, UseCase } from './usecases.ts';

export const banen: { baan: Baan; naam: string }[] = [
  { baan: 'dienstverlener', naam: 'Mock Dienstverlener' },
  { baan: 'profielservice', naam: 'Profielservice' },
  { baan: 'nmc', naam: 'NMC' },
  { baan: 'notifynl', naam: 'NotifyNL' },
];

export const baanNaam = (baan: Baan) => banen.find((b) => b.baan === baan)!.naam;

// De statussen op weg naar bezorgd, in volgorde.
const route: { status: string; baan: Baan }[] = [
  { status: 'aangenomen', baan: 'nmc' },
  { status: 'in-verzending', baan: 'nmc' },
  { status: 'verzonden', baan: 'notifynl' },
  { status: 'bezorgd', baan: 'notifynl' },
];

export type Blok = {
  id: string;
  titel: string;
  baan: Baan;
  soort: 'begin' | 'stap' | 'status' | 'einde';
  // De stap van de run met het verzoek en antwoord.
  stap?: number;
  stand: Stand;
  reden?: string;
};

export type Lijn = { van: string; naar: string; stand: Stand };
export type Fase = 'loopt' | 'wacht' | 'stopt' | 'geslaagd' | 'mislukt' | 'geen-eindstatus' | 'gestopt';

export type Diagram = {
  blokken: Blok[];
  lijnen: Lijn[];
  fase: Fase;
  // Het blok dat de camera volgt; leeg als de run klaar is.
  actief?: string;
  // Waar de run misging of stopte.
  eindpunt?: string;
};

// Het laatste beeld: de uitslag, met het hele diagram.
export const einde = 'einde';

const eindStand: Record<NonNullable<Run['uitslag']>['soort'], Stand> = {
  geslaagd: 'geslaagd', mislukt: 'mislukt', 'geen-eindstatus': 'mislukt', gestopt: 'overgeslagen',
};

// Het beeld kan achterlopen op de run: dan wachten de blokken na `getoond` nog.
export function diagramVan(useCase: UseCase, run: Run, getoond: string = einde): Diagram {
  const blokken: Blok[] = [{ id: 'begin', titel: 'Start', baan: 'dienstverlener', soort: 'begin', stand: 'geslaagd' }];
  let actief: string | undefined;
  let eindpunt: string | undefined;

  useCase.stappen.forEach((def, i) => {
    const stap = run.stappen[i];
    const id = `stap-${def.id}`;
    blokken.push({ id, titel: def.titel, baan: def.bij, soort: 'stap', stap: i, stand: stap.stand, reden: stap.reden });
    if (stap.stand === 'bezig') actief = id;
    const hier = run.uitslag?.stap === stap.titel;
    if (hier) eindpunt = id;
    if (!def.wachtOpBezorging) return;

    const gezien = new Set(stap.statussen.map((s) => s.status));
    const laatste = route.findLastIndex((r) => gezien.has(r.status));
    route.forEach((r, j) => {
      const blok: Blok = { id: `status-${r.status}`, titel: r.status, baan: r.baan, soort: 'status', stap: i, stand: 'wacht' };
      blokken.push(blok);
      if (gezien.has(r.status)) blok.stand = 'geslaagd';
      else if (stap.stand === 'overgeslagen') blok.stand = 'overgeslagen';
      // Alleen de eerstvolgende status: daarop wacht de run.
      if (j !== laatste + 1) return;
      if (stap.stand === 'bezig') {
        blok.stand = 'bezig';
        actief = blok.id;
      } else if (stap.stand === 'mislukt') {
        blok.stand = 'mislukt';
        const status = stap.statussen.at(-1);
        blok.reden = run.uitslag?.soort === 'geen-eindstatus' || !status
          ? 'Niet gezien binnen de wachttijd.'
          : `Laatste status: ${statusTekst(status)}.`;
      }
      if (hier) eindpunt = blok.id;
    });
  });

  const uitslag = run.uitslag;
  blokken.push({ id: einde, titel: 'Uitslag', baan: 'dienstverlener', soort: 'einde', stand: uitslag ? eindStand[uitslag.soort] : 'wacht' });

  let fase: Fase = uitslag?.soort ?? (run.stopt ? 'stopt' : actief?.startsWith('status-') ? 'wacht' : 'loopt');
  if (!uitslag) actief ??= blokken.findLast((b) => b.stand !== 'wacht')!.id;

  const tot = blokken.findIndex((b) => b.id === getoond);
  if (getoond !== einde && tot >= 0) {
    for (const b of blokken.slice(tot + 1)) {
      b.stand = 'wacht';
      delete b.reden;
    }
    actief = getoond;
    eindpunt = undefined;
    fase = run.stopt && !uitslag ? 'stopt' : getoond.startsWith('status-') ? 'wacht' : 'loopt';
  }

  const stand = new Map(blokken.map((b) => [b.id, b.stand]));
  const lijnen = blokken.slice(1).map((b, i) => ({ van: blokken[i].id, naar: b.id, stand: stand.get(b.id)! }));
  return { blokken, lijnen, fase, actief, eindpunt };
}

// Houdt elk blok een tijd in beeld, zodat snelle stappen te volgen zijn. Alleen het beeld loopt achter.
export function maakVolger(minMs: number, nu: () => number) {
  let rij: string[] = [];
  let getoond: string | undefined;
  let sinds = 0;
  function bij(): void {
    if (rij.length === 0 || (getoond !== undefined && nu() - sinds < minMs)) return;
    getoond = rij.shift();
    sinds = nu();
  }
  return {
    meld(doel: string): void {
      if (doel !== (rij.at(-1) ?? getoond)) rij.push(doel);
      bij();
    },
    getoond(): string | undefined {
      bij();
      return getoond;
    },
    // Hoe lang tot het volgende blok, of undefined als het beeld bij is.
    wachtTijd: () => (rij.length === 0 ? undefined : Math.max(0, minMs - (nu() - sinds))),
    spring(): void {
      if (rij.length === 0) return;
      getoond = rij.at(-1);
      rij = [];
      sinds = nu();
    },
  };
}

// --- Plaatsing ---------------------------------------------------------------

export type Rechthoek = { x: number; y: number; b: number; h: number };
export type Richting = 'rechts' | 'omlaag';

const maat = {
  rechts: { blok: { b: 176, h: 96 }, stap: 216, baan: 152, kop: 28 },
  omlaag: { blok: { b: 152, h: 96 }, stap: 128, baan: 168, kop: 48 },
};

// Breed staan de banen onder elkaar en loopt de route naar rechts; smal staan ze naast elkaar. De naam
// van een baan staat in zijn kop.
export function plaats(blokken: Blok[], richting: Richting) {
  const m = maat[richting];
  const rechts = richting === 'rechts';
  const gebruikt = banen.filter((b) => blokken.some((x) => x.baan === b.baan));
  const begin = rechts ? 0 : m.kop;
  const lengte = begin + blokken.length * m.stap;
  const posities = new Map<string, Rechthoek>();
  blokken.forEach((blok, i) => {
    const baan = gebruikt.findIndex((b) => b.baan === blok.baan);
    posities.set(blok.id, rechts
      ? { x: i * m.stap + (m.stap - m.blok.b) / 2, y: baan * m.baan + m.kop + (m.baan - m.kop - m.blok.h) / 2, ...m.blok }
      : { x: baan * m.baan + (m.baan - m.blok.b) / 2, y: begin + i * m.stap + (m.stap - m.blok.h) / 2, ...m.blok });
  });
  const r = (i: number): Rechthoek => (rechts ? { x: 0, y: i * m.baan, b: lengte, h: m.baan } : { x: i * m.baan, y: 0, b: m.baan, h: lengte });
  return {
    posities,
    banen: gebruikt.map((b, i) => ({ ...b, r: r(i) })),
    breedte: rechts ? lengte : gebruikt.length * m.baan,
    hoogte: rechts ? gebruikt.length * m.baan : lengte,
  };
}

// Zet het doel midden in beeld, zo groot als past maar niet groter dan `max`.
export function camera(doel: Rechthoek, beeld: { b: number; h: number }, max = 1) {
  const schaal = Math.min(max, beeld.b / doel.b, beeld.h / doel.h);
  return { x: beeld.b / 2 - (doel.x + doel.b / 2) * schaal, y: beeld.h / 2 - (doel.y + doel.h / 2) * schaal, schaal };
}
