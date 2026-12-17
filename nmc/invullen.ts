// Vult onthouden waarden in een aanroep in, en bewaart waarden uit een antwoord voor de volgende.

import type { Aanroep, WaardeNaam, Waarden } from './aanroepen.ts';

function vul(sjabloon: string, waarden: Waarden, codeer: (w: string) => string): string {
  return sjabloon.replace(/\{\{(\w+)\}\}/g, (heel, naam: string) => {
    if (naam === 'nu') return codeer(new Date().toISOString());
    // Deze vult de server in.
    if (naam === 'grantHash' || naam === 'outwayOin') return heel;
    return codeer(waarden[naam as WaardeNaam] ?? '');
  });
}

const gebruikt = (sjabloon: string, namen: WaardeNaam[]) => namen.some((naam) => sjabloon.includes(`{{${naam}}}`));

// Met `gewijzigd` geven vulBodyIn en vulQueryIn alleen terug wat van die waarden afhangt, zodat het
// scherm de andere velden laat staan zoals de gebruiker ze heeft ingevuld.
export function vulBodyIn(aanroep: Aanroep, waarden: Waarden, gewijzigd?: WaardeNaam[]): string | undefined {
  if (aanroep.herhaaltReceipt && waarden.receipt) return !gewijzigd || gewijzigd.includes('receipt') ? waarden.receipt : undefined;
  if (gewijzigd && !gebruikt(aanroep.body ?? '', gewijzigd)) return undefined;
  return aanroep.body && vul(aanroep.body, waarden, (w) => JSON.stringify(w).slice(1, -1));
}

export function vulQueryIn(aanroep: Aanroep, waarden: Waarden, gewijzigd?: WaardeNaam[]): Record<string, string> {
  const velden = Object.entries(aanroep.query ?? {}).filter(([, w]) => !gewijzigd || gebruikt(w, gewijzigd));
  return Object.fromEntries(velden.map(([naam, w]) => [naam, vul(w, waarden, (x) => x)]));
}

export function bewaar(waarden: Waarden, aanroep: Aanroep, verstuurd: string, antwoord: { status: number; body: string }): Waarden {
  if (!aanroep.onthoudt || antwoord.status !== aanroep.verwacht) return waarden;
  if (aanroep.onthoudt.includes('receipt')) return { ...waarden, receipt: verstuurd };
  let body: { notificatieId?: unknown; cursor?: unknown };
  try {
    body = JSON.parse(antwoord.body);
  } catch {
    return waarden;
  }
  const nieuw = { ...waarden };
  for (const naam of aanroep.onthoudt) {
    const waarde = naam === 'notificatieId' ? body.notificatieId : body.cursor;
    if (typeof waarde === 'string' && waarde) nieuw[naam] = waarde;
  }
  return nieuw;
}

export type Opslag = Pick<Storage, 'getItem' | 'setItem'>;

// Onthoudt de waarden per omgeving. Ids en cursors gaan naar de opslag van de browser; de receipt
// blijft in het geheugen, want die kan een e-mailadres bevatten (`to`).
export function maakWaardenopslag(opslag: Opslag) {
  const inGeheugen = new Map<string, string>();
  const sleutel = (omgeving: string) => `nmc-test:${omgeving}`;

  function lees(omgeving: string): Waarden {
    let opgeslagen: Waarden = {};
    try {
      opgeslagen = (JSON.parse(opslag.getItem(sleutel(omgeving)) ?? '{}') ?? {}) as Waarden;
    } catch {
      // onleesbaar: begin leeg
    }
    // Een receipt uit een eerdere versie in de opslag telt niet mee.
    const { receipt: _, ...rest } = opgeslagen;
    const receipt = inGeheugen.get(omgeving);
    return receipt === undefined ? rest : { ...rest, receipt };
  }

  function schrijf(omgeving: string, waarden: Waarden): void {
    const { receipt, ...rest } = waarden;
    if (receipt === undefined) inGeheugen.delete(omgeving);
    else inGeheugen.set(omgeving, receipt);
    opslag.setItem(sleutel(omgeving), JSON.stringify(rest));
  }

  return { lees, schrijf };
}
