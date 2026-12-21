// Scherm van de NMC-testsectie. De tabs en aanroepen komen van de server (nmc/aanroepen.ts).
import { bijVersturen, element, waarde, zetWaarde } from './gedeeld.ts';
import type { Aanroep, Tab, WaardeNaam, Waarden } from '../nmc/aanroepen.ts';
import { koppelHerstel, leestEvents, maakFormulierInvoer } from '../nmc/invoer.ts';
import { bewaar, maakWaardenopslag } from '../nmc/invullen.ts';
import type { Lijststand } from '../nmc/omgevingslijst.ts';
import { herhaal, maakTabwissel, tabPad, wisseltOpPagina } from '../nmc/tabwissel.ts';
import type { OntvangenEvent } from '../nmc/sectie.ts';
import { codeblok, kop, maak, roepAan, tekst, toonUitkomst } from './nmc-delen.ts';
import { maakUseCases } from './usecases.ts';

// `ontbreekt`: per aanroep wat er op de server ontbreekt om hem te versturen.
type Omgeving = { id: string; naam: string; nmcUrl: string; profielUrl?: string; verbinding: string; beschikbaar?: boolean; ontbreekt?: Record<string, string> };
type Omgevingen = { omgevingen: Omgeving[]; lijst?: Lijststand };
type Configuratie = Omgevingen & { webhookUrl: string; tabs: Tab[]; aanroepen: Aanroep[] };
type Formulier = { vul: (gewijzigd?: WaardeNaam[]) => void; wisUitkomst: () => void };

const verbindingTekst: Record<string, string> = {
  direct: 'rechtstreeks, zonder FSC-token',
  'direct-met-token': 'rechtstreeks, met FSC-token',
  inway: 'via de FSC-inway',
  outway: 'via de FSC-outway',
};

// --- Onthouden waarden, per omgeving --------------------------------------

const waardenopslag = maakWaardenopslag(localStorage);
const leesWaarden = waardenopslag.lees;
const schrijfWaarden = waardenopslag.schrijf;

// --- Overgangen in een gelezen pagina ----------------------------------------

// De overgangen van één notificatie uit een gelezen pagina, op volgnummer.
function overgangen(body: string, notificatieId: string): string {
  try {
    const { events } = JSON.parse(body) as { events: { subject: string; sequence: string; data: { nieuweStatus: string; reden?: string } }[] };
    const eigen = events.filter((e) => e.subject === notificatieId).sort((a, b) => a.sequence.localeCompare(b.sequence));
    if (eigen.length === 0) return `Geen events van notificatie ${notificatieId} op deze pagina.`;
    const stappen = eigen.map((e) => e.data.nieuweStatus + (e.data.reden ? ` (${e.data.reden})` : ''));
    return `Notificatie ${notificatieId}: ${stappen.join(' → ')}.`;
  } catch {
    return '';
  }
}

// --- Formulier per aanroep ---------------------------------------------------

function maakFormulier(aanroep: Aanroep, huidige: () => Omgeving, naUitkomst: (gewijzigd: WaardeNaam[]) => void): Formulier & { el: HTMLElement } {
  const queryvelden = Object.keys(aanroep.query ?? {});
  const invulvelden = Object.entries(aanroep.invulvelden ?? {}) as [WaardeNaam, string][];
  // De ids in het pad komen uit het invulveld met dezelfde naam.
  const padvelden = [...aanroep.pad.matchAll(/\{(\w+)\}/g)].map(([, naam]) => naam);
  const leest = leestEvents(aanroep);
  const heeftBody = aanroep.body !== undefined;

  const form = maak('nldd-form', { name: aanroep.id });
  const tekstveld = (naam: string, label: string): HTMLElement => {
    const veld = maak('nldd-text-field', { name: naam, type: 'text', 'no-spellcheck': '', autocomplete: 'off' });
    form.append(maak('nldd-form-field', { label }, veld));
    return veld;
  };

  for (const [naam, label] of invulvelden) {
    tekstveld(naam, label).addEventListener('change', () => {
      const o = huidige();
      schrijfWaarden(o.id, { ...leesWaarden(o.id), [naam]: waarde(form, naam).trim() });
      naUitkomst([naam]);
    });
  }
  for (const naam of queryvelden) tekstveld(naam, naam === 'cursor' ? 'Cursor' : 'Limiet');
  if (leest) tekstveld('notificatieId', 'Notificatie-id om in het antwoord te volgen');
  if (aanroep.body !== undefined) {
    const body = maak('nldd-multi-line-text-field', { name: 'body', rows: String(Math.max(3, aanroep.body.split('\n').length)), 'no-spellcheck': '' });
    form.append(maak('nldd-form-field', { label: 'Body' }, body));
  }

  const knop = maak('nldd-button', { appearance: 'primary', type: 'submit', text: 'Verstuur', 'loading-text': 'Bezig met versturen', 'accessible-label': `Verstuur: ${aanroep.titel}` });
  const herstel = maak('nldd-button', { appearance: 'secondary', type: 'button', text: 'Voorbeeld herstellen', 'accessible-label': `Voorbeeld herstellen: ${aanroep.titel}`, hidden: '' });
  form.append(maak('nldd-form-actions', {}, maak('nldd-button-group', {}, knop, herstel)));

  const ontbreekt = maak('nldd-inline-dialog', { variant: 'warning', text: 'Niet te versturen op deze omgeving' });
  const uitkomst = maak('nldd-container', { gap: '8' });
  const el = maak('nldd-card', {}, maak('nldd-container', { gap: '16', padding: '24', 'sm-padding': '16' },
    maak('nldd-title', { text: aanroep.titel, 'heading-level': '2', size: 'display-4' }),
    tekst(`${aanroep.uitleg} Verwachte status: ${aanroep.verwacht}${aanroep.nogNietVerwerkt ? ', of 501 zolang de NMC deze aanroep nog niet verwerkt' : ''}.`),
    codeblok(`${aanroep.methode} ${aanroep.pad}`),
    form,
    uitkomst,
  ));

  const invoer = maakFormulierInvoer(aanroep, (naam) => waarde(form, naam), (naam, inhoud) => zetWaarde(form, naam, inhoud));

  const toonHerstel = koppelHerstel(form, herstel, invoer, () => leesWaarden(huidige().id), {
    opKnop: () => herstel.contains(document.activeElement),
    // nldd-form zet zelf een <form name> om de velden, dus [name] vindt geen veld.
    naarEersteVeld: () => form.querySelector<HTMLElement>('nldd-text-field, nldd-multi-line-text-field')?.focus(),
  });

  function toonOntbreekt(): void {
    const o = huidige();
    const mist = o.ontbreekt?.[aanroep.id];
    if (mist) {
      ontbreekt.setAttribute('supporting-text', `Voor ${o.naam} ontbreekt op de server: ${mist}.`);
      form.before(ontbreekt);
      knop.setAttribute('disabled', '');
    } else {
      ontbreekt.remove();
      knop.removeAttribute('disabled');
    }
  }

  function vul(gewijzigd?: WaardeNaam[]): void {
    invoer.vul(leesWaarden(huidige().id), gewijzigd);
    toonHerstel();
    toonOntbreekt();
  }

  bijVersturen(form, async () => {
    if (knop.hasAttribute('loading') || knop.hasAttribute('disabled')) return;
    knop.setAttribute('loading', '');
    const omgeving = huidige();
    const verstuurd = waarde(form, 'body');
    const volg = leest ? waarde(form, 'notificatieId').trim() : '';
    try {
      const uit = await roepAan({
        omgeving: omgeving.id,
        aanroep: aanroep.id,
        body: heeftBody ? verstuurd : undefined,
        query: Object.fromEntries(queryvelden.map((naam) => [naam, waarde(form, naam).trim()])),
        ...(padvelden.length ? { padwaarden: Object.fromEntries(padvelden.map((naam) => [naam, waarde(form, naam).trim()])) } : {}),
      });
      if (uit.antwoord) {
        const oud = leesWaarden(omgeving.id);
        const nieuw = bewaar(oud, aanroep, verstuurd, uit.antwoord);
        schrijfWaarden(omgeving.id, nieuw);
        if (huidige().id === omgeving.id) naUitkomst((Object.keys(nieuw) as WaardeNaam[]).filter((n) => nieuw[n] !== oud[n]));
      }
      // De omgeving kan tijdens de aanroep gewisseld zijn; de uitkomst hoort dan niet meer op het scherm.
      if (huidige().id !== omgeving.id) return;
      const delen = toonUitkomst(uit);
      const regel = volg && uit.antwoord ? overgangen(uit.antwoord.body, volg) : '';
      if (regel) delen.splice(1, 0, tekst(regel));
      uitkomst.replaceChildren(...delen);
    } catch (e) {
      uitkomst.replaceChildren(maak('nldd-banner', { variant: 'critical', text: 'Niet verstuurd', 'supporting-text': e instanceof Error ? e.message : String(e) }));
    } finally {
      knop.removeAttribute('loading');
    }
  });

  return { el, vul, wisUitkomst: () => uitkomst.replaceChildren() };
}

// --- Webhook -----------------------------------------------------------------

let laatsteStand: string | undefined;

async function verversEvents(): Promise<void> {
  const antwoord = await fetch('/api/nmc-test/webhook').catch(() => undefined);
  if (!antwoord?.ok) return;
  const stand = await antwoord.text();
  if (stand === laatsteStand) return;
  laatsteStand = stand;
  const events = JSON.parse(stand) as OntvangenEvent[];
  const lijst = element<HTMLElement>('#webhook-events');
  if (events.length === 0) {
    lijst.replaceChildren(maak('nldd-inline-dialog', { icon: 'clock', text: 'Nog geen events ontvangen', 'supporting-text': 'De NMC levert elke 10 seconden wat er nieuw is.' }));
    return;
  }
  lijst.replaceChildren(...events.map(({ ontvangenOp, omgevingen, cursor, dubbel, event }) => {
    const status = (event.data as { nieuweStatus?: string } | undefined)?.nieuweStatus ?? String(event.type);
    return maak('nldd-container', { gap: '8' },
      kop(`${status}${dubbel ? ' (al eerder ontvangen)' : ''}`, '3'),
      tekst(`${new Date(ontvangenOp).toLocaleString('nl-NL')} · ${omgevingen.join(' of ')} · cursor ${cursor}`),
      codeblok(JSON.stringify(event)),
    );
  }));
}

// --- Omgevingen ----------------------------------------------------------------

// Vult de keuzelijst en houdt de huidige keuze vast zolang die te kiezen is.
function vulKeuze(keuze: HTMLSelectElement, omgevingen: Omgeving[], gekozen: string | null): void {
  keuze.replaceChildren(...omgevingen.map((o) => {
    const optie = new Option(o.beschikbaar === false ? `${o.naam} (preview antwoordt niet)` : o.naam, o.id);
    optie.disabled = o.beschikbaar === false;
    return optie;
  }));
  const bruikbaar = omgevingen.filter((o) => o.beschikbaar !== false);
  keuze.value = (bruikbaar.find((o) => o.id === gekozen) ?? bruikbaar[0]).id;
}

function toonLijststand(lijst: Lijststand | undefined, fout = lijst?.fout): void {
  element<HTMLElement>('#lijst').hidden = !lijst;
  if (!lijst) return;
  const banner = element<HTMLElement>('#lijst-fout');
  banner.hidden = !fout;
  const rest = lijst.opgehaaldOp ? 'latest en de laatst bekende lijst blijven werken.' : 'latest blijft werken.';
  banner.setAttribute('supporting-text', `${fout ?? ''}. ${rest}`);
  element<HTMLElement>('#lijst-stand').textContent = lijst.opgehaaldOp
    ? `Pull requests opgehaald op ${new Date(lijst.opgehaaldOp).toLocaleString('nl-NL')}.`
    : 'De pull requests zijn nog niet opgehaald.';
}

// --- Start ---------------------------------------------------------------------

async function start(): Promise<void> {
  const antwoord = await fetch('/api/nmc-test/configuratie');
  if (antwoord.status === 404) throw new Error('De testsectie staat uit op deze server: NMC_TEST_OMGEVINGEN en NMC_TEST_URL_PATROON zijn niet gezet.');
  if (!antwoord.ok) throw new Error(`De server gaf ${antwoord.status}.`);
  const config = (await antwoord.json()) as Configuratie;

  const keuze = element<HTMLSelectElement>('#omgeving');
  vulKeuze(keuze, config.omgevingen, localStorage.getItem('nmc-test-omgeving'));
  const huidige = () => config.omgevingen.find((o) => o.id === keuze.value)!;

  const toonPoging = () => {
    const id = leesWaarden(huidige().id).notificatieId ?? '<notificatieId>';
    element<HTMLElement>('#hulp-sql').textContent =
      `SELECT p.id AS poging_id, p.notify_id\nFROM poging p JOIN notificatie n ON n.id = p.notificatie_id\nWHERE n.id = '${id}' ORDER BY p.nummer DESC LIMIT 1;`;
  };

  // Alle tabs staan op de pagina; een wissel verbergt de andere, zodat invoer, uitkomsten en lopende aanroepen blijven.
  const formulieren = config.aanroepen.map((a) => ({
    tab: a.tab,
    ...maakFormulier(a, huidige, (gewijzigd) => {
      for (const f of formulieren) f.vul(gewijzigd);
      toonPoging();
    }),
  }));
  const panelen = new Map(config.tabs.map((t) =>
    [t.id, maak('nldd-container', { gap: '24' }, ...formulieren.filter((f) => f.tab === t.id).map((f) => f.el))]));
  const runs = maakUseCases(huidige);
  panelen.get('use-cases')!.append(...runs.delen);

  const toonOmgeving = () => {
    const o = huidige();
    localStorage.setItem('nmc-test-omgeving', o.id);
    element<HTMLElement>('#omgeving-adres').textContent = `${o.nmcUrl}, ${verbindingTekst[o.verbinding]}`;
    toonPoging();
    for (const f of formulieren) {
      f.wisUitkomst();
      f.vul();
    }
    runs.toonOmgeving();
  };
  element<HTMLElement>('#aanroepen').append(...panelen.values());
  keuze.addEventListener('change', toonOmgeving);
  element<HTMLElement>('#omgeving-veld').hidden = false;
  toonLijststand(config.lijst);
  const ververs = element<HTMLElement>('#lijst-ververs');
  ververs.addEventListener('click', async () => {
    if (ververs.hasAttribute('loading')) return;
    ververs.setAttribute('loading', '');
    try {
      const a = await fetch('/api/nmc-test/omgevingen/verversen', { method: 'POST' });
      if (!a.ok) throw new Error(`De server gaf ${a.status}`);
      const nieuw = (await a.json()) as Omgevingen;
      const eerder = keuze.value;
      config.omgevingen = nieuw.omgevingen;
      config.lijst = nieuw.lijst;
      vulKeuze(keuze, config.omgevingen, eerder);
      toonLijststand(config.lijst);
      // Alleen bij een andere omgeving, anders verdwijnen de uitkomsten.
      if (keuze.value !== eerder) toonOmgeving();
    } catch (e) {
      toonLijststand(config.lijst, e instanceof Error ? e.message : String(e));
    } finally {
      ververs.removeAttribute('loading');
    }
  });
  toonOmgeving();

  element<HTMLElement>('#webhook-adres').textContent = config.webhookUrl;
  koppelTabs(config.tabs, panelen, herhaal(() => void verversEvents(), 3000), runs);
}

function koppelTabs(tabs: Tab[], panelen: Map<string, HTMLElement>, events: ReturnType<typeof herhaal>, runs: { getoond: () => void }): void {
  const links = new Map(tabs.map((t) => [t.id, maak('a', { href: tabPad(t) }, t.titel)]));
  element<HTMLElement>('#tabs').append(...[...links.values()].map((a) => maak('li', {}, a)));

  let eerste = true;
  const toonTab = (tab: Tab) => {
    document.title = `${tab.titel} · NMC testen · Mock Dienstverlener`;
    element<HTMLElement>('#kop').textContent = `NMC testen: ${tab.titel}`;
    element<HTMLElement>('#uitleg').textContent = tab.uitleg;
    for (const [id, a] of links) {
      if (id === tab.id) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    for (const [id, p] of panelen) p.hidden = id !== tab.id;
    element<HTMLElement>('#hulp').hidden = tab.id !== 'notifynl-callback';
    element<HTMLElement>('#webhook').hidden = tab.id !== 'webhook';
    if (tab.id === 'webhook') events.aan();
    else events.uit();
    if (tab.id === 'use-cases') runs.getoond();
    if (eerste) {
      eerste = false;
      return;
    }
    // Stond de focus in wat nu verborgen is, dan gaat hij naar de kop in plaats van verloren.
    const focus = document.activeElement;
    if (!focus || focus === document.body || focus.closest('[hidden]')) element<HTMLElement>('#kop').focus();
    element<HTMLElement>('#tab-melding').textContent = `${tab.titel} getoond`;
  };
  const wissel = maakTabwissel(tabs, toonTab, {
    pad: () => location.pathname,
    push: (pad) => history.pushState(null, '', pad),
  });
  for (const [id, a] of links) {
    a.addEventListener('click', (e) => {
      if (!wisseltOpPagina(e)) return;
      e.preventDefault();
      wissel.kies(id);
    });
  }
  addEventListener('popstate', () => wissel.adresGewijzigd());
}

start().catch((e: unknown) => {
  const melding = element<HTMLElement>('#melding');
  melding.setAttribute('supporting-text', e instanceof Error ? e.message : String(e));
  melding.hidden = false;
});
