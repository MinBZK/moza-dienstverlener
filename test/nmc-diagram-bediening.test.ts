// The input of the workflow diagram: src/diagram.ts runs here on a small imitation of the browser's DOM.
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

// Capture from the top down, then bubble up, as in a browser.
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

test('dragging with the mouse moves the diagram along, without animation, and turns following off', () => {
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
  assert.equal(p.zicht().x, voor.x - 60, 'after the release the mouse moves nothing');
});

test('a drag that starts on a block opens nothing; a click and the Enter key do', () => {
  const blok = p.blok(1);
  stuur(blok, 'pointerdown', muis(500, 200));
  stuur(blok, 'pointermove', muis(450, 200));
  stuur(p.beeld, 'pointerup', muis(450, 200, { buttons: 0 }));
  stuur(blok, 'click', { detail: 1 });
  assert.deepEqual(p.geopend, []);
  stuur(blok, 'click', { detail: 0 });
  assert.deepEqual(p.geopend, [1], 'from the keyboard, right after a drag');

  const voor = p.zicht();
  stuur(blok, 'pointerdown', muis(450, 200));
  stuur(blok, 'pointermove', muis(452, 201));
  stuur(blok, 'pointerup', muis(452, 201, { buttons: 0 }));
  stuur(blok, 'click', { detail: 1 });
  assert.deepEqual(p.geopend, [1, 1], 'a shaky click is still a click');
  assert.deepEqual(p.zicht(), voor);
});

test('the right mouse button does not drag', () => {
  const voor = p.zicht();
  stuur(p.beeld, 'pointerdown', muis(500, 200, { button: 2, buttons: 2 }));
  stuur(p.beeld, 'pointermove', muis(400, 200, { buttons: 2 }));
  assert.deepEqual(p.zicht(), voor);
});

test('the wheel alone is left to the page; with Ctrl or Cmd it zooms towards the pointer', () => {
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

test('one finger is left to the page; two fingers move and zoom the diagram', () => {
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

test('a trackpad pinch in Safari zooms towards the pointer; during a touch its events add nothing', () => {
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

test('the arrow keys move, + and - zoom and 0 shows the whole diagram', () => {
  const toets = (key: string, rest = {}) => stuur(p.beeld, 'keydown', { key, ctrlKey: false, metaKey: false, altKey: false, ...rest });
  // Away from the edges, so that every key has room.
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
  assert.equal(toets('+', { ctrlKey: true }).voorkomen, false, 'the zoom of the browser keeps working');
  bijna(p.zicht().schaal, schaal);
  toets('0');
  assert.ok(p.zicht().schaal < 0.6);
  assert.equal(p.zicht().x, 0);
  assert.equal(p.stand(), 'Volgen staat uit.');
});

test('the buttons zoom and show the whole diagram and the switch follows the run again, with the camera animation', () => {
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

test('the switch is on by default and is there before a run; turned off then, the run starts with the whole diagram', () => {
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

test('turning the switch off keeps the view when the run goes on', () => {
  const voor = p.zicht();
  p.zetVolgen(false);
  p.loopDoor(3);
  assert.deepEqual(p.zicht(), voor);
  assert.equal(p.stand(), 'Volgen staat uit.');
  p.zetVolgen(true);
  assert.notDeepEqual(p.zicht(), voor);
});

test('moving by hand and the whole diagram turn the switch off; a new run turns it on again', () => {
  for (const key of ['ArrowRight', '0']) {
    assert.equal(p.volgt(), true);
    stuur(p.beeld, 'keydown', { key });
    assert.equal(p.volgt(), false, key);
    p.nieuweRun();
  }
  assert.equal(p.volgt(), true);
});

test('with reduced motion a run also follows, and goes on when the setting changes', () => {
  rustig = true;
  p = maakProef();
  const voor = p.zicht();
  assert.equal(p.volgt(), true);
  rustigGewijzigd();
  assert.equal(p.volgt(), true);
  p.loopDoor(3);
  assert.notDeepEqual(p.zicht(), voor);
});

test('a view by hand stays when the run goes on; one click returns to the step of now, and a new run follows', () => {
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

test('another tab and back keeps the view, also when the run went on', () => {
  stuur(p.knop('Inzoomen'), 'click');
  const zelf = p.zicht();
  // A hidden tab has no size.
  p.beeld.clientWidth = 0;
  maatGewijzigd();
  p.loopDoor(3);
  p.beeld.clientWidth = 1000;
  maatGewijzigd();
  p.diagram.bij();
  assert.deepEqual(p.zicht(), zelf);
  assert.equal(p.stand(), 'Volgen staat uit.');
});

test('keyboard focus brings a block outside the view into view; a press with the mouse moves nothing', () => {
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
    assert.equal(inBeeld(laatste), true, zelf ? 'by hand' : 'following');
    stuur(p.blok(laatste), 'blur');
  }
});
