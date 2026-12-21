// Laadt nmc.html in happy-dom en draait src/nmc.ts erop, met een nagebootste server achter fetch.
// De componenten van @nldd/design-system laden niet: de test gaat over de eigen scripts, en die
// lezen en zetten alleen attributen en `value`.

import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import { aanroepen, tabs } from '../nmc/aanroepen.ts';
import type { Uitkomst } from '../nmc/sectie.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@nldd/design-system') return { url: 'data:text/javascript,', format: 'module', shortCircuit: true };
    return next(specifier, context);
  },
});

const html = readFileSync(join(import.meta.dirname, '..', 'nmc.html'), 'utf8');

export const omgevingen = [
  { id: 'stable', naam: 'Stable', nmcUrl: 'http://nmc.stable', verbinding: 'direct' },
  {
    id: 'lokaal', naam: 'Lokaal', nmcUrl: 'http://nmc.lokaal', verbinding: 'direct', profielUrl: 'http://profiel.lokaal',
    ontbreekt: { 'chs-callback': 'NMC_TEST_CHS_CALLBACK_TOKEN_LOKAAL' },
  },
];

export type Aanroepverzoek = { omgeving: string; aanroep: string; body?: string; query?: Record<string, string>; padwaarden?: Record<string, string> };

type Opties = {
  // Het antwoord van de mock op POST /api/nmc-test/aanroep.
  aanroep?: (v: Aanroepverzoek) => Partial<Uitkomst>;
  events?: unknown[];
  localStorage?: Record<string, string>;
};

let teller = 0;

export async function laadScherm(pad = '/nmc', opties: Opties = {}) {
  const window = new Window({
    url: `http://localhost${pad}`,
    settings: { disableJavaScriptFileLoading: true, disableCSSFileLoading: true, disableIframePageLoading: true },
  });
  // De invoervelden van nldd beginnen, net als een <input>, met het attribuut value als waarde.
  for (const tag of ['nldd-text-field', 'nldd-number-field', 'nldd-multi-line-text-field']) {
    window.customElements.define(tag, class extends window.HTMLElement {
      #waarde: string | undefined;
      get value() { return this.#waarde ?? this.getAttribute('value') ?? ''; }
      set value(w: string) { this.#waarde = String(w); }
    });
  }
  window.document.write(html);
  for (const [k, w] of Object.entries(opties.localStorage ?? {})) window.localStorage.setItem(k, w);

  const verzoeken: { methode: string; url: string; body?: unknown }[] = [];
  const antwoord = (status: number, body: unknown) =>
    new window.Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetch = async (url: string, init: { method?: string; body?: string } = {}) => {
    const body = init.body === undefined ? undefined : JSON.parse(init.body);
    verzoeken.push({ methode: init.method ?? 'GET', url, body });
    if (url === '/api/nmc-test/configuratie') return antwoord(200, { omgevingen, webhookUrl: 'https://mock.example.nl/events', tabs, aanroepen });
    if (url === '/api/nmc-test/webhook') return antwoord(200, opties.events ?? []);
    if (url === '/api/nmc-test/aanroep') {
      const a = aanroepen.find((x) => x.id === body.aanroep);
      const uit = opties.aanroep?.(body) ?? {};
      const status = uit.antwoord?.status ?? a?.verwacht ?? 200;
      return antwoord(200, {
        verzoek: { methode: 'POST', url: 'http://nmc', headers: {}, body: body.body }, duurMs: 1, verwacht: a?.verwacht ?? status,
        zoalsVerwacht: status === (a?.verwacht ?? status), ...uit, antwoord: { status, headers: {}, body: '', ...uit.antwoord },
      });
    }
    return antwoord(404, {});
  };

  // Herhaalde acties (herhaal) lopen alleen als de test de klok laat tikken.
  const intervallen = new Map<number, () => void>();
  let volgende = 1;
  const globaal: Record<string, unknown> = {
    window, document: window.document, localStorage: window.localStorage, history: window.history, location: window.location,
    // happy-dom kent geen Option-constructor.
    Option: function Option(tekst = '', waarde = tekst) {
      const optie = window.document.createElement('option');
      optie.textContent = tekst;
      optie.value = waarde;
      return optie;
    },
    HTMLElement: window.HTMLElement, HTMLSelectElement: window.HTMLSelectElement,
    Event: window.Event, CustomEvent: window.CustomEvent, WheelEvent: window.WheelEvent, ResizeObserver: window.ResizeObserver,
    matchMedia: window.matchMedia.bind(window), getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window),
    addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window),
    fetch,
    setInterval: (actie: () => void) => {
      intervallen.set(volgende, actie);
      return volgende++;
    },
    clearInterval: (id: number) => void intervallen.delete(id),
  };
  const eerder = Object.fromEntries(Object.keys(globaal).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, w] of Object.entries(globaal)) Object.defineProperty(globalThis, k, { value: w, configurable: true, writable: true });

  // Met een query krijgt elke pagina een eigen exemplaar van het script.
  await import(`../src/nmc.ts?pagina=${++teller}`);
  const $ = <T extends Element = HTMLElement>(kiezer: string) => window.document.querySelector(kiezer) as unknown as T;
  const $$ = <T extends Element = HTMLElement>(kiezer: string, binnen: ParentNode = window.document as unknown as ParentNode) =>
    [...binnen.querySelectorAll(kiezer)] as unknown as T[];
  await wachtTot(() => !$('#omgeving-veld').hidden || !$('#melding').hidden);
  if (!$('#melding').hidden) throw new Error(`De pagina startte niet: ${$('#melding').getAttribute('supporting-text')}`);

  return {
    window, document: window.document, $, $$, verzoeken,
    intervallen: () => intervallen.size,
    tik: () => [...intervallen.values()].forEach((actie) => actie()),
    // De formulieren van een tab, in het paneel van die tab.
    paneel: (tab: string) => $$('#aanroepen > *')[tabs.findIndex((t) => t.id === tab)],
    form: (aanroep: string) => $(`nldd-form[name="${aanroep}"]`),
    link: (tab: string) => $(`#tabs a[href="/nmc/${tab}"]`),
    klik(el: Element, velden: Record<string, unknown> = {}) {
      const e = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...velden });
      el.dispatchEvent(e as unknown as Event);
      return e;
    },
    typ(form: Element, naam: string, inhoud: string) {
      const veld = form.querySelector(`[name="${naam}"]`) as unknown as { value: string; dispatchEvent: (e: Event) => void };
      veld.value = inhoud;
      veld.dispatchEvent(new window.Event('input', { bubbles: true }) as unknown as Event);
    },
    kiesOmgeving(id: string) {
      const keuze = $<HTMLSelectElement>('#omgeving');
      keuze.value = id;
      keuze.dispatchEvent(new window.Event('change', { bubbles: true }) as unknown as Event);
    },
    async verstuur(form: Element) {
      const voor = verzoeken.length;
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event);
      await wachtTot(() => verzoeken.length > voor);
      await rust();
    },
    async sluit() {
      await window.happyDOM.abort();
      await window.happyDOM.close();
      for (const [k, d] of Object.entries(eerder)) {
        if (d) Object.defineProperty(globalThis, k, d);
        else delete (globalThis as Record<string, unknown>)[k];
      }
    },
  };
}

export type Scherm = Awaited<ReturnType<typeof laadScherm>>;

// Laat beloften en de taken erachter afmaken.
export const rust = () => new Promise<void>((klaar) => setImmediate(klaar));

export async function wachtTot(voorwaarde: () => boolean, pogingen = 500): Promise<void> {
  for (let i = 0; i < pogingen; i++) {
    if (voorwaarde()) return;
    await rust();
  }
  throw new Error('De voorwaarde werd niet waar.');
}
