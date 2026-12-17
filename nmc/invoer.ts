// Kiest per veld van een formulier tussen houden wat de gebruiker typte en het voorbeeld invullen.
// De stand staat alleen in het geheugen: wat getypt is, kan persoonsgegevens bevatten.

import type { Aanroep, WaardeNaam, Waarden } from './aanroepen.ts';
import { vulBodyIn, vulQueryIn } from './invullen.ts';

// `gevuld` is wat de pagina het laatst invulde, `klaar` het voorbeeld dat daarna niet is ingevuld.
type Veld = { gevuld: string; klaar?: string };

type Lees = (naam: string) => string;
type Zet = (naam: string, inhoud: string) => void;

export function maakInvoer(lees: Lees, zet: Zet) {
  const velden = new Map<string, Veld>();
  const veldGewijzigd = (naam: string, veld: Veld) => lees(naam) !== veld.gevuld;

  // Met `overschrijf` wijkt ook wat de gebruiker typte.
  function vul(naam: string, voorbeeld: string, overschrijf = false): void {
    const veld = velden.get(naam);
    if (veld && !overschrijf && veldGewijzigd(naam, veld)) {
      veld.klaar = voorbeeld;
      return;
    }
    velden.set(naam, { gevuld: voorbeeld });
    zet(naam, voorbeeld);
  }

  return {
    vul,
    gewijzigd: () => [...velden].some(([naam, veld]) => veldGewijzigd(naam, veld)),
    // Een veld waarin de oorspronkelijke tekst terugstaat, krijgt alsnog het voorbeeld dat klaarstaat.
    werkBij(): void {
      for (const [naam, veld] of velden) if (veld.klaar !== undefined) vul(naam, veld.klaar);
    },
  };
}

// Een aanroep die een cursor onthoudt, leest events en heeft een veld voor de notificatie om te volgen.
export const leestEvents = (aanroep: Aanroep): boolean => aanroep.onthoudt?.includes('cursor') ?? false;

// De velden van het formulier van één aanroep.
export function maakFormulierInvoer(aanroep: Aanroep, lees: Lees, zet: Zet) {
  const invoer = maakInvoer(lees, zet);
  const invulvelden = Object.keys(aanroep.invulvelden ?? {}) as WaardeNaam[];

  // Zonder `gewijzigd` alles, anders alleen de velden die van die waarden afhangen. Een waarde uit een
  // antwoord komt ook in een gewijzigd queryveld of notificatie-id, maar nooit in een gewijzigde body.
  function vulIn(onthouden: Waarden, gewijzigd?: WaardeNaam[], herstellen = false): void {
    const waarden = { ...onthouden };
    const raakt = (naam: WaardeNaam) => !gewijzigd || gewijzigd.includes(naam);
    const overschrijf = herstellen || gewijzigd !== undefined;
    for (const naam of invulvelden) {
      if (raakt(naam)) invoer.vul(naam, waarden[naam] ?? '', herstellen);
      // De body volgt het veld erboven, ook als de gebruiker dat zelf invulde.
      waarden[naam] = lees(naam).trim();
    }
    for (const [naam, w] of Object.entries(vulQueryIn(aanroep, waarden, gewijzigd))) invoer.vul(naam, w, overschrijf);
    if (leestEvents(aanroep) && raakt('notificatieId')) invoer.vul('notificatieId', waarden.notificatieId ?? '', overschrijf);
    const body = vulBodyIn(aanroep, waarden, gewijzigd);
    if (body !== undefined) invoer.vul('body', body, herstellen);
  }

  return {
    vul: (waarden: Waarden, gewijzigd?: WaardeNaam[]) => vulIn(waarden, gewijzigd),
    herstel: (waarden: Waarden) => vulIn(waarden, undefined, true),
    gewijzigd: invoer.gewijzigd,
    werkBij: invoer.werkBij,
  };
}

type FormulierInvoer = ReturnType<typeof maakFormulierInvoer>;

export type Herstelknop = EventTarget & { hidden: boolean };

export type Focus = {
  // Of de focus op de knop staat.
  opKnop: () => boolean;
  naarEersteVeld: () => void;
};

// Koppelt de knop Voorbeeld herstellen aan het formulier: zichtbaar zodra een veld gewijzigd is.
// Geeft de functie terug die de knop bijwerkt nadat de pagina zelf iets heeft ingevuld.
export function koppelHerstel(form: EventTarget, knop: Herstelknop, invoer: FormulierInvoer, waarden: () => Waarden, focus: Focus): () => void {
  function toon(): void {
    const gewijzigd = invoer.gewijzigd();
    // De knop verdwijnt; de focus gaat dan naar het eerste veld in plaats van verloren.
    if (!gewijzigd && focus.opKnop()) focus.naarEersteVeld();
    knop.hidden = !gewijzigd;
  }

  form.addEventListener('input', toon);
  form.addEventListener('change', () => {
    invoer.werkBij();
    toon();
  });
  knop.addEventListener('click', () => {
    invoer.herstel(waarden());
    toon();
  });
  toon();
  return toon;
}
