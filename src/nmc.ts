// Scherm van de NMC-testsectie. De tabs en aanroepen komen van de server (nmc/aanroepen.ts).
import { bijVersturen, element, waarde, zetWaarde } from './gedeeld.ts';
import type { Aanroep, Tab, WaardeNaam, Waarden } from '../nmc/aanroepen.ts';
import { bewaar, vulBodyIn, vulQueryIn } from '../nmc/invullen.ts';
import type { Lijststand } from '../nmc/omgevingslijst.ts';
import { herhaal, maakTabwissel, tabPad, wisseltOpPagina } from '../nmc/tabwissel.ts';
import type { OntvangenEvent, Uitkomst } from '../nmc/sectie.ts';

type Omgeving = { id: string; naam: string; nmcUrl: string; verbinding: string; beschikbaar?: boolean };
type Omgevingen = { omgevingen: Omgeving[]; lijst?: Lijststand };
type Configuratie = Omgevingen & { webhookUrl: string; tabs: Tab[]; aanroepen: Aanroep[] };
type Formulier = { vul: (gewijzigd?: WaardeNaam[]) => void; wisUitkomst: () => void };

const verbindingTekst: Record<string, string> = {
  direct: 'rechtstreeks, zonder FSC-token',
  'direct-met-token': 'rechtstreeks, met FSC-token',
  inway: 'via de FSC-inway',
  outway: 'via de FSC-outway',
};

function maak(tag: string, attributen: Record<string, string> = {}, ...kinderen: (Node | string)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [naam, w] of Object.entries(attributen)) el.setAttribute(naam, w);
  el.append(...kinderen);
  return el;
}

const tekst = (inhoud: string) => maak('nldd-rich-text', {}, maak('p', {}, inhoud));
const kop = (inhoud: string, niveau: string) => maak('nldd-title', { text: inhoud, 'heading-level': niveau, size: 'display-5' });

function codeblok(inhoud: string): HTMLElement {
  let opgemaakt = inhoud;
  let taal = {};
  try {
    opgemaakt = JSON.stringify(JSON.parse(inhoud), null, 2);
    taal = { language: 'json' };
  } catch {
    // geen JSON: toon de tekst zoals hij is
  }
  return maak('nldd-code-viewer', { ...taal, appearance: 'box-base', wrap: '' }, opgemaakt);
}

// --- Onthouden waarden, per omgeving --------------------------------------

const sleutel = (omgeving: string) => `nmc-test:${omgeving}`;

function leesWaarden(omgeving: string): Waarden {
  try {
    return (JSON.parse(localStorage.getItem(sleutel(omgeving)) ?? '{}') ?? {}) as Waarden;
  } catch {
    return {};
  }
}

const schrijfWaarden = (omgeving: string, waarden: Waarden) => localStorage.setItem(sleutel(omgeving), JSON.stringify(waarden));

// --- Uitkomst van een aanroep ----------------------------------------------

const headerTekst = (headers: Record<string, string>) =>
  Object.entries(headers).map(([naam, w]) => `${naam}: ${w}`).join('\n') || '(geen)';

function toonUitkomst(u: Uitkomst): HTMLElement[] {
  const status = u.antwoord ? `Status ${u.antwoord.status}` : 'Geen antwoord';
  const oordeel = u.zoalsVerwacht ? 'zoals verwacht' : `verwacht was ${u.verwacht}`;
  const banner = maak('nldd-banner', {
    variant: u.zoalsVerwacht ? 'success' : 'critical',
    text: `${status}, ${oordeel}`,
    'supporting-text': `${u.duurMs} ms${u.fout ? ` · ${u.fout}` : ''}`,
  });
  const delen = [banner, kop('Verzoek', '3'), codeblok(`${u.verzoek.methode} ${u.verzoek.url}\n${headerTekst(u.verzoek.headers)}`)];
  if (u.verzoek.body) delen.push(codeblok(u.verzoek.body));
  if (u.antwoord) {
    delen.push(kop('Antwoord', '3'), codeblok(headerTekst(u.antwoord.headers)), codeblok(u.antwoord.body || '(leeg)'));
  }
  return delen;
}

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
  const leest = aanroep.onthoudt?.includes('cursor');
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
  form.append(maak('nldd-form-actions', {}, maak('nldd-button-group', {}, knop)));

  const uitkomst = maak('nldd-container', { gap: '8' });
  const el = maak('nldd-card', {}, maak('nldd-container', { gap: '16', padding: '24', 'sm-padding': '16' },
    maak('nldd-title', { text: aanroep.titel, 'heading-level': '2', size: 'display-4' }),
    tekst(`${aanroep.uitleg} Verwachte status: ${aanroep.verwacht}.`),
    codeblok(`${aanroep.methode} ${aanroep.pad}`),
    form,
    uitkomst,
  ));

  // Zonder `gewijzigd` alles, anders alleen de velden die van die waarden afhangen.
  function vul(gewijzigd?: WaardeNaam[]): void {
    const waarden = leesWaarden(huidige().id);
    const raakt = (naam: WaardeNaam) => !gewijzigd || gewijzigd.includes(naam);
    for (const [naam] of invulvelden) if (raakt(naam)) zetWaarde(form, naam, waarden[naam] ?? '');
    for (const [naam, w] of Object.entries(vulQueryIn(aanroep, waarden, gewijzigd))) zetWaarde(form, naam, w);
    if (leest && raakt('notificatieId')) zetWaarde(form, 'notificatieId', waarden.notificatieId ?? '');
    const body = vulBodyIn(aanroep, waarden, gewijzigd);
    if (body !== undefined) zetWaarde(form, 'body', body);
  }

  bijVersturen(form, async () => {
    if (knop.hasAttribute('loading')) return;
    knop.setAttribute('loading', '');
    const omgeving = huidige();
    const verstuurd = waarde(form, 'body');
    const volg = leest ? waarde(form, 'notificatieId').trim() : '';
    try {
      const antwoord = await fetch('/api/nmc-test/aanroep', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          omgeving: omgeving.id,
          aanroep: aanroep.id,
          body: heeftBody ? verstuurd : undefined,
          query: Object.fromEntries(queryvelden.map((naam) => [naam, waarde(form, naam).trim()])),
        }),
      });
      const uit = (await antwoord.json()) as Uitkomst;
      if (!antwoord.ok) throw new Error(uit.fout ?? `De mock gaf ${antwoord.status}.`);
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

  const toonOmgeving = () => {
    const o = huidige();
    localStorage.setItem('nmc-test-omgeving', o.id);
    element<HTMLElement>('#omgeving-adres').textContent = `${o.nmcUrl}, ${verbindingTekst[o.verbinding]}`;
    toonPoging();
    for (const f of formulieren) {
      f.wisUitkomst();
      f.vul();
    }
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
      // Alleen bij een andere omgeving, anders gaat weg wat er is ingevuld.
      if (keuze.value !== eerder) toonOmgeving();
    } catch (e) {
      toonLijststand(config.lijst, e instanceof Error ? e.message : String(e));
    } finally {
      ververs.removeAttribute('loading');
    }
  });
  toonOmgeving();

  element<HTMLElement>('#webhook-adres').textContent = config.webhookUrl;
  koppelTabs(config.tabs, panelen, herhaal(() => void verversEvents(), 3000));
}

function koppelTabs(tabs: Tab[], panelen: Map<string, HTMLElement>, events: ReturnType<typeof herhaal>): void {
  const links = new Map(tabs.map((t) => [t.id, maak('a', { href: tabPad(t) }, t.titel)]));
  element<HTMLElement>('#tabs').append(...[...links.values()].map((a) => maak('li', {}, a)));

  let eerste = true;
  const toonTab = (tab: Tab) => {
    document.title = `${tab.titel} · NMC testen · TestDienstverlener`;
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
