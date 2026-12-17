// De bediening van het diagram van een run: src/diagram.ts draait hier op een kleine nabootsing van de DOM van de browser.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Run } from '../nmc/run.ts';
import { useCases } from '../nmc/usecases.ts';

type Gebeurtenis = Record<string, unknown> & { type: string; gestopt: boolean; voorkomen: boolean };
type Luisteraar = { actie: (e: Gebeurtenis) => void; vooraf: boolean };

class El {
  tag: string;
  ouder: El | undefined;
  kinderen: (El | string)[] = [];
  attributen = new Map<string, string>();
  luisteraars = new Map<string, Luisteraar[]>();
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  klassen = new Set<string>();
  classList = { toggle: (naam: string, aan: boolean) => void (aan ? this.klassen.add(naam) : this.klassen.delete(naam)) };
  hidden = false;
  title = '';
  clientWidth = 1000;
  clientHeight = 400;
  clientLeft = 0;
  clientTop = 0;
  constructor(tag: string) {
    this.tag = tag;
  }
  setAttribute(naam: string, w: string) { this.attributen.set(naam, w); }
  removeAttribute(naam: string) { this.attributen.delete(naam); }
  toggleAttribute(naam: string, aan: boolean) { if (aan) this.attributen.set(naam, ''); else this.attributen.delete(naam); }
  append(...nieuw: (El | string)[]) {
    for (const k of nieuw) if (k instanceof El) k.ouder = this;
    this.kinderen.push(...nieuw);
  }
  replaceChildren(...nieuw: (El | string)[]) { this.kinderen = []; this.append(...nieuw); }
  get textContent(): string { return this.kinderen.map((k) => (k instanceof El ? k.textContent : k)).join(''); }
  set textContent(w: string) { this.kinderen = [w]; }
  addEventListener(type: string, actie: Luisteraar['actie'], opties: boolean | object = false) {
    this.luisteraars.set(type, [...(this.luisteraars.get(type) ?? []), { actie, vooraf: opties === true }]);
  }
  contains(el: El | undefined): boolean { return el === this || (!!el && this.contains(el.ouder)); }
  getBoundingClientRect() { return { left: 0, top: 0 }; }
  getAnimations() { return []; }
  setPointerCapture() {}
  focus() {}
  matches(kiezer: string) { return kiezer === ':focus-visible' && focusZichtbaar; }
  alle(): El[] { return this.kinderen.flatMap((k) => (k instanceof El ? [k, ...k.alle()] : [])); }
}

let focusZichtbaar = false;
let rustig = false;
let maatGewijzigd = () => {};
let rustigGewijzigd = () => {};

Object.assign(globalThis, {
  document: { createElement: (tag: string) => new El(tag), createElementNS: (_: string, tag: string) => new El(tag), activeElement: undefined },
  matchMedia: (vraag: string) => ({
    get matches() { return vraag.includes('reduced-motion') && rustig; },
    addEventListener(_: string, actie: () => void) { if (vraag.includes('reduced-motion')) rustigGewijzigd = actie; },
  }),
  ResizeObserver: class {
    constructor(actie: () => void) { maatGewijzigd = actie; }
    observe() {}
  },
  WheelEvent: { DOM_DELTA_PIXEL: 0 },
});
const { maakDiagram } = await import('../src/diagram.ts');

// Eerst van boven naar beneden (capture), dan terug omhoog (bubble), zoals in een browser.
function stuur(doel: El, type: string, velden: Record<string, unknown> = {}): Gebeurtenis {
  const e: Gebeurtenis = {
    type, target: doel, gestopt: false, voorkomen: false, cancelable: true, ...velden,
    preventDefault() { e.voorkomen = true; },
    stopPropagation() { e.gestopt = true; },
  };
  const pad: El[] = [];
  for (let el: El | undefined = doel; el; el = el.ouder) pad.push(el);
  const stappen = [...pad.toReversed().map((el) => [el, true] as const), ...pad.map((el) => [el, false] as const)];
  for (const [el, vooraf] of stappen) {
    if (e.gestopt) break;
    for (const l of el.luisteraars.get(type) ?? []) if (l.vooraf === vooraf) l.actie(e);
  }
  return e;
}

const useCase = useCases.find((u) => u.id === 'centraal')!;

function runBij(bezig: number): Run {
  return {
    useCase: { id: useCase.id, titel: useCase.titel },
    omgeving: { id: 'o', naam: 'O' },
    stopt: false,
    stappen: useCase.stappen.map(({ id, titel }, i) => ({
      id, titel, stand: i < bezig ? 'geslaagd' : i === bezig ? 'bezig' : 'wacht', aanroepen: [], aantalAanroepen: 0, statussen: [],
    })),
  };
}

function maakProef(metRun = true) {
  let tijd = 0;
  const geopend: number[] = [];
  const diagram = maakDiagram(() => tijd, (nr) => geopend.push(nr));
  const el = diagram.el as unknown as El;
  const schakelaar = diagram.volgen as unknown as El;
  const zoek = (naam: string, w: string) => el.alle().find((k) => k.attributen.get(naam) === w)!;
  const beeld = zoek('class', 'nmc-diagram');
  const vlak = zoek('class', 'nmc-diagram-vlak');
  let run = runBij(0);
  if (metRun) diagram.toon(run, useCase);
  return {
    diagram, geopend, beeld, vlak,
    volgt: () => schakelaar.attributen.has('checked'),
    zetVolgen(aan: boolean): void {
      schakelaar.toggleAttribute('checked', aan);
      stuur(schakelaar, 'change', { detail: { checked: aan } });
    },
    blok: (nr: number) => el.alle().filter((k) => k.tag === 'button')[nr],
    knop: (tekst: string) => zoek('text', tekst),
    stand: () => zoek('role', 'status').textContent,
    zicht(): { x: number; y: number; schaal: number } {
      const [x, y, schaal] = vlak.style.transform.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
      return { x, y, schaal };
    },
    direct: () => vlak.klassen.has('nmc-zonder-overgang'),
    loopDoor(bezig: number): void {
      tijd += 5000;
      run.stappen = runBij(bezig).stappen;
      diagram.toon(run, useCase);
    },
    nieuweRun(): void {
      run = runBij(0);
      diagram.toon(run, useCase);
    },
  };
}

const muis = (x: number, y: number, rest = {}) => ({ pointerType: 'mouse', pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y, ...rest });
const wiel = (rest = {}) => ({ deltaMode: 0, deltaY: -20, clientX: 300, clientY: 120, ctrlKey: false, metaKey: false, ...rest });
const vingers = (doel: El, ...p: [number, number][]) => ({ touches: p.map(([clientX, clientY]) => ({ target: doel, clientX, clientY })) });
const bijna = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

let p: ReturnType<typeof maakProef>;
beforeEach(() => {
  focusZichtbaar = false;
  rustig = false;
  p = maakProef();
});

test('slepen met de muis schuift het diagram mee, zonder animatie, en zet volgen uit', () => {
  const voor = p.zicht();
  assert.equal(p.stand(), 'Volgen staat aan.');
  stuur(p.beeld, 'pointerdown', muis(500, 200));
  stuur(p.beeld, 'pointermove', muis(460, 215));
  stuur(p.beeld, 'pointermove', muis(440, 220));
  stuur(p.beeld, 'pointerup', muis(440, 220, { buttons: 0 }));
  assert.deepEqual(p.zicht(), { x: voor.x - 60, y: voor.y + 20, schaal: voor.schaal });
  assert.ok(p.direct());
  assert.equal(p.stand(), 'Volgen staat uit.');
  stuur(p.beeld, 'pointermove', muis(100, 100, { buttons: 0 }));
  assert.equal(p.zicht().x, voor.x - 60, 'na het loslaten schuift de muis niets meer');
});

test('slepen vanaf een blok opent niets; een klik en de Enter-toets wel', () => {
  const blok = p.blok(1);
  stuur(blok, 'pointerdown', muis(500, 200));
  stuur(blok, 'pointermove', muis(450, 200));
  stuur(p.beeld, 'pointerup', muis(450, 200, { buttons: 0 }));
  stuur(blok, 'click', { detail: 1 });
  assert.deepEqual(p.geopend, []);
  stuur(blok, 'click', { detail: 0 });
  assert.deepEqual(p.geopend, [1], 'met het toetsenbord, direct na slepen');

  const voor = p.zicht();
  stuur(blok, 'pointerdown', muis(450, 200));
  stuur(blok, 'pointermove', muis(452, 201));
  stuur(blok, 'pointerup', muis(452, 201, { buttons: 0 }));
  stuur(blok, 'click', { detail: 1 });
  assert.deepEqual(p.geopend, [1, 1], 'een klik met een trillende hand is nog steeds een klik');
  assert.deepEqual(p.zicht(), voor);
});

test('de rechtermuisknop sleept niet', () => {
  const voor = p.zicht();
  stuur(p.beeld, 'pointerdown', muis(500, 200, { button: 2, buttons: 2 }));
  stuur(p.beeld, 'pointermove', muis(400, 200, { buttons: 2 }));
  assert.deepEqual(p.zicht(), voor);
});

test('het scrollwiel alleen is voor de pagina; met Ctrl of Cmd zoomt het naar de aanwijzer', () => {
  const voor = p.zicht();
  assert.equal(stuur(p.beeld, 'wheel', wiel()).voorkomen, false);
  assert.deepEqual(p.zicht(), voor);
  assert.equal(p.stand(), 'Volgen staat aan.');
  for (const toets of ['ctrlKey', 'metaKey']) {
    const van = p.zicht();
    assert.equal(stuur(p.beeld, 'wheel', wiel({ [toets]: true })).voorkomen, true);
    const naar = p.zicht();
    assert.ok(naar.schaal > van.schaal, toets);
    bijna((300 - naar.x) / naar.schaal, (300 - van.x) / van.schaal);
    bijna((120 - naar.y) / naar.schaal, (120 - van.y) / van.schaal);
  }
  assert.ok(p.direct());
  assert.equal(p.stand(), 'Volgen staat uit.');
});

test('één vinger is voor de pagina; twee vingers schuiven en zoomen het diagram', () => {
  const voor = p.zicht();
  assert.equal(stuur(p.beeld, 'touchstart', vingers(p.beeld, [500, 200])).voorkomen, false);
  assert.equal(stuur(p.beeld, 'touchmove', vingers(p.beeld, [500, 150])).voorkomen, false);
  assert.deepEqual(p.zicht(), voor);

  assert.equal(stuur(p.beeld, 'touchstart', vingers(p.beeld, [450, 200], [550, 200])).voorkomen, true);
  assert.equal(stuur(p.beeld, 'touchmove', vingers(p.beeld, [440, 190], [540, 190])).voorkomen, true);
  assert.deepEqual(p.zicht(), { x: voor.x - 10, y: voor.y - 10, schaal: voor.schaal });
  stuur(p.beeld, 'touchmove', vingers(p.beeld, [415, 190], [565, 190]));
  bijna(p.zicht().schaal, voor.schaal * 1.5);
  assert.ok(p.direct());
  assert.equal(p.stand(), 'Volgen staat uit.');
});

test('knijpen op een trackpad in Safari zoomt naar de aanwijzer; tijdens een aanraking voegen die events niets toe', () => {
  const van = p.zicht();
  const gebaar = (scale: number) => ({ scale, clientX: 300, clientY: 120 });
  assert.equal(stuur(p.beeld, 'gesturestart', gebaar(1)).voorkomen, true);
  assert.equal(stuur(p.beeld, 'gesturechange', gebaar(1.1)).voorkomen, true);
  stuur(p.beeld, 'gesturechange', gebaar(1.2));
  const naar = p.zicht();
  bijna(naar.schaal, van.schaal * 1.2);
  bijna((300 - naar.x) / naar.schaal, (300 - van.x) / van.schaal);
  bijna((120 - naar.y) / naar.schaal, (120 - van.y) / van.schaal);
  assert.equal(p.stand(), 'Volgen staat uit.');

  stuur(p.beeld, 'touchstart', vingers(p.beeld, [450, 200], [550, 200]));
  stuur(p.beeld, 'gesturestart', gebaar(1));
  assert.equal(stuur(p.beeld, 'gesturechange', gebaar(1.5)).voorkomen, true);
  assert.deepEqual(p.zicht(), naar);
});

test('de pijltjestoetsen schuiven, + en - zoomen en 0 toont het hele diagram', () => {
  const toets = (key: string, rest = {}) => stuur(p.beeld, 'keydown', { key, ctrlKey: false, metaKey: false, altKey: false, ...rest });
  // Weg van de randen, zodat elke toets ruimte heeft.
  toets('ArrowRight');
  toets('ArrowRight');
  toets('ArrowRight');
  toets('ArrowDown');
  for (const [key, dx, dy] of [['ArrowLeft', 64, 0], ['ArrowRight', -64, 0], ['ArrowUp', 0, 64], ['ArrowDown', 0, -64]] as const) {
    const van = p.zicht();
    assert.equal(toets(key).voorkomen, true, key);
    assert.deepEqual(p.zicht(), { x: van.x + dx, y: van.y + dy, schaal: van.schaal }, key);
  }
  assert.ok(p.direct());
  const { schaal } = p.zicht();
  toets('+');
  bijna(p.zicht().schaal, schaal * 1.25);
  toets('-');
  bijna(p.zicht().schaal, schaal);
  assert.equal(toets('+', { ctrlKey: true }).voorkomen, false, 'de zoom van de browser blijft werken');
  bijna(p.zicht().schaal, schaal);
  toets('0');
  assert.ok(p.zicht().schaal < 0.6);
  assert.equal(p.zicht().x, 0);
  assert.equal(p.stand(), 'Volgen staat uit.');
});

test('de knoppen zoomen en tonen het hele diagram, en de schakelaar volgt de run weer, met de animatie van het beeld', () => {
  const begin = p.zicht();
  stuur(p.knop('Inzoomen'), 'click');
  bijna(p.zicht().schaal, begin.schaal * 1.25);
  assert.equal(p.direct(), false);
  stuur(p.knop('Uitzoomen'), 'click');
  bijna(p.zicht().schaal, begin.schaal);
  assert.equal(p.stand(), 'Volgen staat uit.');
  stuur(p.knop('Toon het hele diagram'), 'click');
  assert.ok(p.zicht().schaal < 0.6);
  p.zetVolgen(true);
  assert.deepEqual(p.zicht(), begin);
  assert.equal(p.stand(), 'Volgen staat aan.');
});

test('de schakelaar staat standaard aan en is er al vóór een run; staat hij dan uit, dan begint de run met het hele diagram', () => {
  p = maakProef(false);
  assert.equal(p.volgt(), true);
  p.zetVolgen(false);
  p.nieuweRun();
  assert.equal(p.volgt(), false);
  assert.equal(p.zicht().x, 0);
  assert.ok(p.zicht().schaal < 0.6);
  p.zetVolgen(true);
  p.nieuweRun();
  assert.equal(p.volgt(), true);
});

test('de schakelaar uitzetten houdt het beeld vast als de run doorgaat', () => {
  const voor = p.zicht();
  p.zetVolgen(false);
  p.loopDoor(3);
  assert.deepEqual(p.zicht(), voor);
  assert.equal(p.stand(), 'Volgen staat uit.');
  p.zetVolgen(true);
  assert.notDeepEqual(p.zicht(), voor);
});

test('zelf schuiven en het hele diagram zetten de schakelaar uit; een nieuwe run zet hem weer aan', () => {
  for (const key of ['ArrowRight', '0']) {
    assert.equal(p.volgt(), true);
    stuur(p.beeld, 'keydown', { key });
    assert.equal(p.volgt(), false, key);
    p.nieuweRun();
  }
  assert.equal(p.volgt(), true);
});

test('met minder beweging volgt een run ook, en gaat door als de instelling verandert', () => {
  rustig = true;
  p = maakProef();
  const voor = p.zicht();
  assert.equal(p.volgt(), true);
  rustigGewijzigd();
  assert.equal(p.volgt(), true);
  p.loopDoor(3);
  assert.notDeepEqual(p.zicht(), voor);
});

test('een zelf gekozen beeld blijft als de run doorgaat; één klik gaat terug naar de huidige stap, en een nieuwe run volgt', () => {
  const begin = p.zicht();
  stuur(p.knop('Inzoomen'), 'click');
  const zelf = p.zicht();
  p.loopDoor(3);
  assert.deepEqual(p.zicht(), zelf);
  p.zetVolgen(true);
  assert.notDeepEqual(p.zicht(), begin);
  assert.equal(p.stand(), 'Volgen staat aan.');

  stuur(p.knop('Inzoomen'), 'click');
  p.nieuweRun();
  assert.deepEqual(p.zicht(), begin);
  assert.equal(p.stand(), 'Volgen staat aan.');
});

test('naar een andere tab en terug houdt het beeld vast, ook als de run intussen doorging', () => {
  stuur(p.knop('Inzoomen'), 'click');
  const zelf = p.zicht();
  // Een verborgen tab heeft geen afmetingen.
  p.beeld.clientWidth = 0;
  maatGewijzigd();
  p.loopDoor(3);
  p.beeld.clientWidth = 1000;
  maatGewijzigd();
  p.diagram.bij();
  assert.deepEqual(p.zicht(), zelf);
  assert.equal(p.stand(), 'Volgen staat uit.');
});

test('focus met het toetsenbord haalt een blok buiten beeld in beeld; een muisklik schuift niets', () => {
  const inBeeld = (nr: number) => {
    const z = p.zicht();
    const links = z.x + parseFloat(p.blok(nr).style.left) * z.schaal;
    return links >= 0 && links + parseFloat(p.blok(nr).style.width) * z.schaal <= 1000;
  };
  const laatste = 8;
  for (const zelf of [false, true]) {
    if (zelf) stuur(p.beeld, 'keydown', { key: 'ArrowLeft' });
    const voor = p.zicht();
    assert.equal(inBeeld(laatste), false);
    focusZichtbaar = false;
    stuur(p.blok(laatste), 'focus');
    assert.deepEqual(p.zicht(), voor);
    focusZichtbaar = true;
    stuur(p.blok(laatste), 'focus');
    assert.equal(inBeeld(laatste), true, zelf ? 'zelf gekozen' : 'volgen');
    stuur(p.blok(laatste), 'blur');
  }
});
