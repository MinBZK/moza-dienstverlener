// Het workflowdiagram boven de stappen van een run. Wat er te zien is komt uit nmc/diagram.ts; dit
// bestand tekent het en beweegt de camera. Zonder bibliotheek: HTML-blokken met SVG-lijnen.
import { bedienDiagram, zoomStap } from './diagram-bediening.ts';
import { maak } from './nmc-delen.ts';
import { baanNaam, diagramVan, einde, maakVolger, plaats, type Blok, type Diagram, type Rechthoek, type Richting } from '../nmc/diagram.ts';
import type { Run, Stand } from '../nmc/run.ts';
import { duurTekst, standTekst, uitslagVan } from '../nmc/run-tekst.ts';
import type { UseCase } from '../nmc/usecases.ts';
import { maakZicht } from '../nmc/zicht.ts';

const svgNs = 'http://www.w3.org/2000/svg';
const minInBeeldMs = 1000;
const rand = 24;

const teken: Record<Stand, string> = { wacht: '○', bezig: '●', geslaagd: '✓', mislukt: '✗', overgeslagen: '–' };
const statusStand: Partial<Record<Stand, string>> = { geslaagd: 'Gezien', bezig: 'Verwacht' };

function svg(tag: string, attributen: Record<string, string> = {}): SVGElement {
  const el = document.createElementNS(svgNs, tag);
  for (const [naam, w] of Object.entries(attributen)) el.setAttribute(naam, w);
  return el;
}

function pad(a: Rechthoek, b: Rechthoek, richting: Richting): string {
  if (richting === 'rechts') {
    const [x1, y1, x2, y2] = [a.x + a.b, a.y + a.h / 2, b.x - 6, b.y + b.h / 2];
    const m = (x1 + x2) / 2;
    return `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`;
  }
  const [x1, y1, x2, y2] = [a.x + a.b / 2, a.y + a.h, b.x + b.b / 2, b.y - 6];
  const m = (y1 + y2) / 2;
  return `M${x1},${y1} C${x1},${m} ${x2},${m} ${x2},${y2}`;
}

const samen = (r: Rechthoek[]): Rechthoek => {
  const x = Math.min(...r.map((a) => a.x));
  const y = Math.min(...r.map((a) => a.y));
  return { x, y, b: Math.max(...r.map((a) => a.x + a.b)) - x, h: Math.max(...r.map((a) => a.y + a.h)) - y };
};

// `open` toont het verzoek en antwoord van een stap, in de lijst onder het diagram.
export function maakDiagram(nu: () => number, open: (stap: number) => void) {
  const smal = matchMedia('(max-width: 640px)');
  const rustig = matchMedia('(prefers-reduced-motion: reduce)');
  const vlak = maak('div', { class: 'nmc-diagram-vlak' });
  const beeld = maak('div', { class: 'nmc-diagram', role: 'group', tabindex: '0', 'aria-label': 'Werkstroom van de run', 'aria-describedby': 'nmc-diagram-uitleg' }, vlak);
  const inzoomen = maak('nldd-icon-button', { appearance: 'secondary', size: 'sm', icon: 'plus', text: 'Inzoomen' });
  const uitzoomen = maak('nldd-icon-button', { appearance: 'secondary', size: 'sm', icon: 'minus', text: 'Uitzoomen' });
  const geheel = maak('nldd-button', { appearance: 'secondary', size: 'sm', 'start-icon': 'fit-to-view', text: 'Toon het hele diagram' });
  const volgen = maak('nldd-switch-field', { label: 'Volg de run in het diagram', checked: '' });
  const volgStand = maak('p', { role: 'status' });
  const uitleg = maak('p', { id: 'nmc-diagram-uitleg', class: 'nmc-diagram-uitleg' },
    maak('span', { class: 'nmc-uitleg-muis' }, 'Sleep om te bewegen en zoom met Ctrl of Cmd en het scrolwiel; het scrolwiel alleen scrolt de pagina. '),
    maak('span', { class: 'nmc-uitleg-vingers' }, 'Beweeg en zoom met twee vingers; met één vinger scrol je de pagina. '),
    maak('span', { class: 'nmc-uitleg-muis' }, 'Toetsen in het diagram: pijltjes, +, - en 0 voor het geheel.'),
  );
  const el = maak('div', { class: 'nmc-diagram-kader' },
    maak('div', { class: 'nmc-diagram-knoppen' }, inzoomen, uitzoomen, geheel, volgStand), beeld, uitleg);

  let run: Run | undefined;
  let useCase: UseCase | undefined;
  let richting: Richting | undefined;
  let volger = maakVolger(minInBeeldMs, nu);
  const zicht = maakZicht();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let d: Diagram | undefined;
  let plek: ReturnType<typeof plaats> | undefined;
  const blokken = new Map<string, { el: HTMLElement; status: HTMLElement; duur: HTMLElement }>();
  const lijnen = new Map<string, SVGElement>();

  function bouw(vorm: Diagram): void {
    richting = smal.matches ? 'omlaag' : 'rechts';
    zicht.focus(undefined);
    plek = plaats(vorm.blokken, richting);
    vlak.dataset.richting = richting;
    vlak.style.width = `${plek.breedte}px`;
    vlak.style.height = `${plek.hoogte}px`;
    const banen = plek.banen.map((b) => {
      const baan = maak('div', { class: 'nmc-baan' }, maak('span', { class: 'nmc-baan-naam' }, b.naam));
      Object.assign(baan.style, { left: `${b.r.x}px`, top: `${b.r.y}px`, width: `${b.r.b}px`, height: `${b.r.h}px` });
      return baan;
    });
    const tekening = svg('svg', { class: 'nmc-lijnen', width: String(plek.breedte), height: String(plek.hoogte), 'aria-hidden': 'true' });
    const pijl = svg('marker', { id: 'nmc-pijl', viewBox: '0 0 10 10', refX: '2', refY: '5', markerWidth: '6', markerHeight: '6', orient: 'auto' });
    pijl.append(svg('path', { d: 'M0,0 L10,5 L0,10 z', class: 'nmc-pijl' }));
    const defs = svg('defs');
    defs.append(pijl);
    tekening.append(defs);
    lijnen.clear();
    for (const l of vorm.lijnen) {
      const p = svg('path', { d: pad(plek.posities.get(l.van)!, plek.posities.get(l.naar)!, richting), 'marker-end': 'url(#nmc-pijl)' });
      lijnen.set(l.naar, p);
      tekening.append(p);
    }
    blokken.clear();
    const lijst = maak('ol', { class: 'nmc-blokken', role: 'list' });
    for (const b of vorm.blokken) {
      const r = plek.posities.get(b.id)!;
      const status = maak('span', { class: 'nmc-blok-stand' });
      const duur = maak('span', { class: 'nmc-stap-duur' });
      const inhoud = [maak('span', { class: 'nmc-blok-baan' }, baanNaam(b.baan)), maak('span', { class: 'nmc-blok-titel' }, b.titel), status, duur];
      const knop = b.stap === undefined
        ? maak('div', { class: 'nmc-blok' }, ...inhoud)
        : maak('button', { type: 'button', class: 'nmc-blok' }, ...inhoud);
      knop.dataset.soort = b.soort;
      Object.assign(knop.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.b}px`, height: `${r.h}px` });
      if (b.stap !== undefined) {
        const nr = b.stap;
        knop.addEventListener('click', () => open(nr));
        // Not for a press with the mouse: that may be the start of a drag.
        knop.addEventListener('focus', () => {
          if (knop.matches(':focus-visible')) kijk(b.id);
        });
        knop.addEventListener('blur', () => kijk(undefined));
      }
      blokken.set(b.id, { el: knop, status, duur });
      lijst.append(maak('li', {}, knop));
    }
    vlak.replaceChildren(...banen, tekening, lijst);
  }

  function duurVan(b: Blok): string {
    if (b.stap === undefined) return '';
    const stap = run!.stappen[b.stap];
    if (b.soort === 'stap') return b.stand === 'wacht' ? '' : duurTekst(stap, nu());
    if (b.stand === 'bezig') return duurTekst(stap, nu());
    const gezien = stap.statussen.find((s) => s.status === b.titel);
    return b.stand === 'geslaagd' && gezien ? new Date(gezien.tijd).toLocaleTimeString('nl-NL') : '';
  }

  function zetTekst(el: HTMLElement, nieuw: string): void {
    if (el.textContent !== nieuw) el.textContent = nieuw;
  }

  function toonBlokken(): void {
    for (const b of d!.blokken) {
      const { el: knop, status, duur } = blokken.get(b.id)!;
      knop.dataset.stand = b.stand;
      knop.toggleAttribute('data-eindpunt', d!.eindpunt === b.id);
      if (d!.actief === b.id) knop.setAttribute('aria-current', 'step');
      else knop.removeAttribute('aria-current');
      let woord = (b.soort === 'status' && statusStand[b.stand]) || standTekst[b.stand];
      if (b.soort === 'begin') woord = 'Gestart';
      if (b.soort === 'einde') woord = b.stand === 'wacht' ? 'Nog niet' : (uitslagVan(run!)?.titel ?? '');
      if (d!.eindpunt === b.id) woord += d!.fase === 'gestopt' ? ', hier gestopt' : ', hier ging het mis';
      if (status.dataset.tekst !== teken[b.stand] + woord) {
        status.dataset.tekst = teken[b.stand] + woord;
        status.replaceChildren(maak('span', { 'aria-hidden': 'true' }, `${teken[b.stand]} `), woord);
      }
      zetTekst(duur, duurVan(b));
      knop.title = b.reden ?? '';
    }
    for (const l of d!.lijnen) lijnen.get(l.naar)!.setAttribute('class', `nmc-lijn nmc-lijn-${l.stand}`);
  }

  // Het blok met wat ervoor en erna komt.
  function rondom(id: string): Rechthoek {
    const i = d!.blokken.findIndex((b) => b.id === id);
    const om = samen(d!.blokken.slice(Math.max(0, i - 1), i + 2).map((b) => plek!.posities.get(b.id)!));
    return { x: om.x - rand, y: om.y - rand, b: om.b + 2 * rand, h: om.h + 2 * rand };
  }

  // `direct` is zonder de rustige beweging van de camera.
  function zetCamera(direct = false): void {
    const maatBeeld = { b: beeld.clientWidth, h: beeld.clientHeight };
    if (!plek || !d || maatBeeld.b === 0) return;
    const z = zicht.bereken({ b: plek.breedte, h: plek.hoogte }, maatBeeld, d.actief ? rondom(d.actief) : undefined);
    const nieuw = `translate(${z.x}px, ${z.y}px) scale(${z.schaal})`;
    if (vlak.style.transform !== nieuw) vlak.classList.toggle('nmc-zonder-overgang', direct);
    vlak.style.transform = nieuw;
    toonVolgen();
  }

  function kijk(id: string | undefined): void {
    if (id) neemOver();
    zicht.focus(id ? plek!.posities.get(id) : undefined, id ? rondom(id) : undefined);
    zetCamera(zicht.wijze() === 'hand');
  }

  function toonVolgen(): void {
    const volgt = zicht.wijze() === 'volgen';
    volgen.toggleAttribute('checked', volgt);
    zetTekst(volgStand, volgt ? 'Volgen staat aan.' : 'Volgen staat uit.');
  }

  // While the camera still moves, the movement goes on from what is on the screen now.
  function neemOver(): void {
    if (vlak.getAnimations().length === 0) return;
    const m = new DOMMatrix(getComputedStyle(vlak).transform);
    zicht.neemOver({ x: m.e, y: m.f, schaal: m.a });
  }

  function metHand(actie: () => void): void {
    if (!d) return;
    neemOver();
    actie();
    zetCamera(true);
  }

  function metKnop(actie: () => void): void {
    if (!d) return;
    actie();
    zetCamera();
  }

  bedienDiagram(beeld, {
    schuif: (dx, dy) => metHand(() => zicht.schuif(dx, dy)),
    zoom: (factor, naar) => metHand(() => zicht.zoom(factor, naar)),
    knijp: (van, naar) => metHand(() => zicht.knijp(van, naar)),
    toonGeheel: () => metKnop(zicht.toonGeheel),
  });
  inzoomen.addEventListener('click', () => metKnop(() => zicht.zoom(zoomStap)));
  uitzoomen.addEventListener('click', () => metKnop(() => zicht.zoom(1 / zoomStap)));
  geheel.addEventListener('click', () => metKnop(zicht.toonGeheel));
  // Also works before the first run.
  volgen.addEventListener('change', (e) => {
    const aan = (e as CustomEvent<{ checked: boolean }>).detail.checked;
    if (aan) zicht.volg();
    else {
      neemOver();
      zicht.stopVolgen();
    }
    zetCamera(!aan);
  });
  // The browser scrolls a focused block into view by itself; the camera does that here.
  beeld.addEventListener('scroll', () => beeld.scrollTo(0, 0));

  function toon(direct = false): void {
    if (!run) return;
    clearTimeout(timer);
    const echt = diagramVan(useCase!, run);
    if (richting !== (smal.matches ? 'omlaag' : 'rechts')) bouw(echt);
    volger.meld(echt.actief ?? einde);
    // Zonder beweging loopt het beeld niet achter.
    if (rustig.matches) volger.spring();
    d = diagramVan(useCase!, run, volger.getoond());
    beeld.dataset.fase = d.fase;
    toonBlokken();
    zetCamera(direct);
    const wacht = volger.wachtTijd();
    if (wacht !== undefined) timer = setTimeout(() => toon(), wacht);
  }

  smal.addEventListener('change', () => toon());
  rustig.addEventListener('change', () => toon());
  // Ook als de tab weer zichtbaar wordt: dan krijgt het beeld weer een maat.
  new ResizeObserver(() => zetCamera(true)).observe(beeld);

  return {
    el,
    // Separate from `el`: the switch is also there without a run.
    volgen,
    toon(nieuw: Run, vanNieuw: UseCase): void {
      if (nieuw !== run) {
        run = nieuw;
        useCase = vanNieuw;
        volger = maakVolger(minInBeeldMs, nu);
        zicht.nieuweRun();
        richting = undefined;
      }
      toon();
    },
    toonDuur(): void {
      if (d) for (const b of d.blokken) zetTekst(blokken.get(b.id)!.duur, duurVan(b));
    },
    // Na een tabwissel meteen de stap van nu, zonder de blokken die er tussen zaten.
    bij(): void {
      volger.spring();
      toon(true);
    },
  };
}
