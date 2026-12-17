// The input of the workflow diagram: mouse, trackpad, touch and keys become actions on the view.
import type { Punt, Vingers } from '../nmc/zicht.ts';

export const zoomStap = 1.25;
const schuifStap = 64;
// Below this distance in pixels a press is a click.
const sleepDrempel = 4;

type Acties = {
  schuif(dx: number, dy: number): void;
  // Zooms towards the middle of the view when `naar` is missing.
  zoom(factor: number, naar?: Punt): void;
  knijp(van: Vingers, naar: Vingers): void;
  toonGeheel(): void;
};

export function bedienDiagram(beeld: HTMLElement, { schuif, zoom, knijp, toonGeheel }: Acties): void {
  const punt = (p: { clientX: number; clientY: number }): Punt => {
    const r = beeld.getBoundingClientRect();
    return { x: p.clientX - r.left - beeld.clientLeft, y: p.clientY - r.top - beeld.clientTop };
  };

  // --- Mouse ---

  let greep: Punt | undefined;
  let gesleept = false;
  beeld.addEventListener('pointerdown', (e) => {
    gesleept = false;
    greep = e.pointerType === 'mouse' && e.button === 0 ? punt(e) : undefined;
  });
  beeld.addEventListener('pointermove', (e) => {
    if (!greep || e.pointerType !== 'mouse') return;
    if ((e.buttons & 1) === 0) return stopSlepen();
    const p = punt(e);
    const van = greep;
    if (!gesleept) {
      if (Math.hypot(p.x - van.x, p.y - van.y) < sleepDrempel) return;
      gesleept = true;
      beeld.setPointerCapture(e.pointerId);
      beeld.toggleAttribute('data-sleept', true);
    }
    greep = p;
    schuif(p.x - van.x, p.y - van.y);
  });
  function stopSlepen(): void {
    greep = undefined;
    beeld.removeAttribute('data-sleept');
  }
  beeld.addEventListener('pointerup', stopSlepen);
  beeld.addEventListener('pointercancel', stopSlepen);
  // The click after a drag opens nothing; a click from the keyboard has detail 0.
  beeld.addEventListener('click', (e) => {
    if (gesleept && e.detail > 0) e.stopPropagation();
  }, true);

  // A trackpad pinch arrives here as a wheel with ctrlKey.
  beeld.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = Math.max(-25, Math.min(25, e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? e.deltaY : e.deltaY * 16));
    zoom(Math.exp(-delta / 100), punt(e));
  }, { passive: false });

  // --- Touch ---

  let vingers: Vingers | undefined;
  let aangeraakt = false;
  const leesVingers = (e: TouchEvent): Vingers | undefined => {
    const op = [...e.touches].filter((t) => beeld.contains(t.target as Node)).map(punt);
    return op.length === 2 ? [op[0], op[1]] : undefined;
  };
  for (const soort of ['touchstart', 'touchend', 'touchcancel'] as const) {
    beeld.addEventListener(soort, (e) => {
      aangeraakt = e.touches.length > 0;
      vingers = leesVingers(e);
      if (vingers && e.cancelable) e.preventDefault();
    }, { passive: false });
  }
  beeld.addEventListener('touchmove', (e) => {
    const nieuw = leesVingers(e);
    // Not cancelable: the browser is already scrolling the page.
    if (!vingers || !nieuw || !e.cancelable) return;
    e.preventDefault();
    const van = vingers;
    vingers = nieuw;
    knijp(van, nieuw);
  }, { passive: false });

  // Safari on a Mac has its own events for a trackpad pinch; on touch they come on top of the touches.
  type Gebaar = Event & { scale: number; clientX: number; clientY: number };
  let gebaarSchaal = 1;
  beeld.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    gebaarSchaal = 1;
  });
  beeld.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    if (aangeraakt) return;
    const g = e as Gebaar;
    const factor = g.scale / gebaarSchaal;
    gebaarSchaal = g.scale;
    zoom(factor, punt(g));
  });

  // --- Keys ---

  const toetsen: Record<string, () => void> = {
    ArrowLeft: () => schuif(schuifStap, 0),
    ArrowRight: () => schuif(-schuifStap, 0),
    ArrowUp: () => schuif(0, schuifStap),
    ArrowDown: () => schuif(0, -schuifStap),
    '+': () => zoom(zoomStap),
    // The plus key without Shift.
    '=': () => zoom(zoomStap),
    '-': () => zoom(1 / zoomStap),
    0: () => toonGeheel(),
  };
  beeld.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !Object.hasOwn(toetsen, e.key)) return;
    e.preventDefault();
    toetsen[e.key]();
  });
}
