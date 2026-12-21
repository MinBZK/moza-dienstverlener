// The view on the workflow diagram: following the run, the whole diagram, or where the user put it.
// Only the calculation; src/diagram-bediening.ts handles the pointer and the keys, src/diagram.ts the drawing.

import { camera, type Rechthoek } from './diagram.ts';

export type Punt = { x: number; y: number };
export type Maat = { b: number; h: number };
// Where the top left of the diagram is in the view, and how large it is shown.
export type Zicht = Punt & { schaal: number };
export type Wijze = 'volgen' | 'geheel' | 'hand';
export type Vingers = [Punt, Punt];

export const maxSchaal = 2;
const rand = 24;

const klem = (w: number, min: number, max: number) => Math.min(max, Math.max(min, w));
const midden = (m: Maat): Punt => ({ x: m.b / 2, y: m.h / 2 });

// The whole diagram, but never enlarged.
export const minSchaal = (inhoud: Maat, beeld: Maat) => Math.min(1, beeld.b / inhoud.b, beeld.h / inhoud.h);

// Keeps the centre of the view on the diagram.
export function begrens(z: Zicht, inhoud: Maat, beeld: Maat): Zicht {
  const m = midden(beeld);
  return {
    x: klem(z.x, m.x - inhoud.b * z.schaal, m.x),
    y: klem(z.y, m.y - inhoud.h * z.schaal, m.y),
    schaal: z.schaal,
  };
}

export function zoomNaar(z: Zicht, factor: number, punt: Punt, inhoud: Maat, beeld: Maat): Zicht {
  const schaal = klem(z.schaal * factor, minSchaal(inhoud, beeld), maxSchaal);
  const groei = schaal / z.schaal;
  return begrens({ x: punt.x - (punt.x - z.x) * groei, y: punt.y - (punt.y - z.y) * groei, schaal }, inhoud, beeld);
}

// Moves the view just far enough to show the block with a margin.
export function inBeeld(z: Zicht, r: Rechthoek, beeld: Maat): Zicht {
  const as = (plek: number, van: number, lengte: number, ruimte: number) => {
    const begin = plek + van * z.schaal;
    const groot = lengte * z.schaal;
    if (groot + 2 * rand > ruimte) return plek + (ruimte - groot) / 2 - begin;
    return plek + klem(begin, rand, ruimte - rand - groot) - begin;
  };
  return { x: as(z.x, r.x, r.b, beeld.b), y: as(z.y, r.y, r.h, beeld.h), schaal: z.schaal };
}

export function maakZicht() {
  let wijze: Wijze = 'volgen';
  let nu: Zicht = { x: 0, y: 0, schaal: 1 };
  let inhoud: Maat = { b: 1, h: 1 };
  let beeld: Maat = { b: 1, h: 1 };
  let gefocust: Rechthoek | undefined;
  // Turned off by the user, not by moving: stays off in the next run.
  let uitgezet = false;

  function kies(nieuw: Wijze): void {
    wijze = nieuw;
    gefocust = undefined;
  }
  function zetZelf(z: Zicht): void {
    kies('hand');
    nu = begrens(z, inhoud, beeld);
  }

  return {
    wijze: () => wijze,
    nu: () => nu,
    nieuweRun: () => kies(uitgezet ? 'geheel' : 'volgen'),
    volg(): void {
      uitgezet = false;
      kies('volgen');
    },
    stopVolgen(): void {
      uitgezet = true;
      if (wijze === 'volgen') kies('hand');
    },
    toonGeheel: () => kies('geheel'),
    // The view for these sizes; `stap` is what following shows, empty for the whole diagram.
    bereken(nieuweInhoud: Maat, nieuwBeeld: Maat, stap: Rechthoek | undefined): Zicht {
      inhoud = nieuweInhoud;
      beeld = nieuwBeeld;
      const doel = gefocust ?? (wijze === 'volgen' ? stap : undefined);
      nu = wijze === 'hand'
        ? zoomNaar(nu, 1, midden(beeld), inhoud, beeld)
        : camera(doel ?? { x: 0, y: 0, ...inhoud }, beeld);
      return nu;
    },
    // Continue from what is on the screen, halfway through an animation.
    neemOver: (z: Zicht) => void (nu = z),
    schuif: (dx: number, dy: number) => zetZelf({ ...nu, x: nu.x + dx, y: nu.y + dy }),
    zoom: (factor: number, punt: Punt = midden(beeld)) => zetZelf(zoomNaar(nu, factor, punt, inhoud, beeld)),
    knijp([a, b]: Vingers, [c, d]: Vingers): void {
      const van = Math.hypot(b.x - a.x, b.y - a.y);
      const naar = Math.hypot(d.x - c.x, d.y - c.y);
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = zoomNaar(nu, van && naar ? naar / van : 1, m, inhoud, beeld);
      zetZelf({ ...z, x: z.x + (c.x + d.x) / 2 - m.x, y: z.y + (c.y + d.y) / 2 - m.y });
    },
    // `omgeving` is the area shown while following; a view by hand moves only for the block itself.
    focus(blok: Rechthoek | undefined, omgeving = blok): void {
      if (wijze !== 'hand') gefocust = omgeving;
      else if (blok) nu = begrens(inBeeld(nu, blok, beeld), inhoud, beeld);
    },
  };
}
