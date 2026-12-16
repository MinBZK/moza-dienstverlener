// Wisselen tussen de tabs van de NMC-testsectie zonder de pagina te laden. Elke tab houdt zijn
// eigen adres /nmc/<tab>, zodat herladen, een link en terug en vooruit blijven werken.

import type { Tab } from './aanroepen.ts';

export const tabPad = (tab: Tab) => `/nmc/${tab.id}`;

export const tabBijPad = (tabs: Tab[], pad: string): Tab => tabs.find((t) => pad === tabPad(t)) ?? tabs[0];

type Klik = { button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean };

// Met een toets of een andere knop opent de browser de link zelf, in een nieuw tabblad of venster.
export const wisseltOpPagina = (k: Klik) =>
  k.button === 0 && !k.ctrlKey && !k.metaKey && !k.shiftKey && !k.altKey && !k.defaultPrevented;

type Adres = { pad: () => string; push: (pad: string) => void };

export function maakTabwissel(tabs: Tab[], toon: (tab: Tab) => void, adres: Adres) {
  let huidig = tabBijPad(tabs, adres.pad());
  toon(huidig);
  const wissel = (tab: Tab) => {
    if (tab === huidig) return;
    huidig = tab;
    toon(tab);
  };
  return {
    kies(id: string): void {
      const tab = tabs.find((t) => t.id === id);
      if (!tab || tab === huidig) return;
      adres.push(tabPad(tab));
      wissel(tab);
    },
    // Na terug of vooruit staat het nieuwe adres al in de adresbalk.
    adresGewijzigd: () => wissel(tabBijPad(tabs, adres.pad())),
  };
}

type Klok = { setInterval(actie: () => void, ms: number): unknown; clearInterval(id: unknown): void };

// Een herhaalde actie met hoogstens één timer.
export function herhaal(actie: () => void, ms: number, klok: Klok = globalThis) {
  let timer: unknown;
  return {
    aan(): void {
      if (timer !== undefined) return;
      actie();
      timer = klok.setInterval(actie, ms);
    },
    uit(): void {
      if (timer === undefined) return;
      klok.clearInterval(timer);
      timer = undefined;
    },
  };
}
