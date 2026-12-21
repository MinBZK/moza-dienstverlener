// Scherm van de tab Use cases: een formulier per use case en de stappen van de laatste run. De stand
// van de run komt uit nmc/run.ts; dit bestand toont hem alleen.
import { bijVersturen, element, waarde, zetWaarde } from './gedeeld.ts';
import { kop, maak, oordeel, roepAan, tekst, verzoekEnAntwoord } from './nmc-delen.ts';
import { maakRunner, type Omgeving, type Run, type Stand, type StapStand, type Uitslag } from '../nmc/run.ts';
import { duurTekst, meldingVan, standTekst, statusTekst, uitslagVan } from '../nmc/run-tekst.ts';
import { controleerInvoer, standaardEmail, standaardMinuten, standaardPartij, useCases, type Invoer, type UseCase } from '../nmc/usecases.ts';
import type { Uitkomst } from '../nmc/sectie.ts';
import { herhaal } from '../nmc/tabwissel.ts';
import { baanNaam } from '../nmc/diagram.ts';
import { maakDiagram } from './diagram.ts';

const badgeKleur: Record<Stand, string> = {
  wacht: 'neutral', bezig: 'accent', geslaagd: 'success', mislukt: 'critical', overgeslagen: 'neutral',
};

const uitslagKleur: Record<Uitslag['soort'], string> = {
  geslaagd: 'success', mislukt: 'critical', 'geen-eindstatus': 'warning', gestopt: 'neutral',
};

// Zet een attribuut alleen als het verandert.
function zet(el: HTMLElement, naam: string, nieuw: string): void {
  if (el.getAttribute(naam) !== nieuw) el.setAttribute(naam, nieuw);
}

function zetTekst(el: HTMLElement, nieuw: string): void {
  if (el.textContent !== nieuw) el.textContent = nieuw;
  el.hidden = !nieuw;
}

// --- Formulier per use case ----------------------------------------------------

function maakFormulier(useCase: UseCase, huidige: () => Omgeving, start: (omgeving: Omgeving, invoer: Invoer) => boolean) {
  const form = maak('nldd-form', { name: `use-case-${useCase.id}` });
  const veld = (label: string, invoer: HTMLElement) => {
    const el = maak('nldd-form-field', { label }, invoer);
    form.append(el);
    return el;
  };
  const tekstveld = (naam: string, label: string, inhoud: string, type = 'text') =>
    veld(label, maak('nldd-text-field', { name: naam, type, value: inhoud, 'no-spellcheck': '', autocomplete: 'off' }));

  const emailveld = tekstveld('emailAdres', 'E-mailadres van de ontvanger', standaardEmail, 'email');
  const zonderEmail = tekst('Voor deze omgeving is geen Profielservice ingesteld. De run gebruikt een partij die al bekend is, en de e-mail gaat naar het adres dat die partij al heeft.');
  form.append(zonderEmail);
  if (useCase.metPartij) {
    const keuze = maak('select', { name: 'identificatieType' }, ...['BSN', 'KVK', 'RSIN'].map((t) => new Option(t, t)));
    veld('Soort nummer van de partij', maak('nldd-dropdown', {}, keuze));
    tekstveld('identificatieNummer', 'Nummer van de partij', '');
  }
  for (const [naam, inhoud] of Object.entries(useCase.gegevens)) tekstveld(`gegevens.${naam}`, `Templatewaarde: ${naam}`, inhoud);
  veld('Wachttijd op de bezorging, in minuten', maak('nldd-number-field', { name: 'minuten', min: '1', max: '1440', value: String(standaardMinuten) }));

  const knop = maak('nldd-button', { appearance: 'primary', type: 'submit', text: 'Start', 'loading-text': 'De run loopt', 'accessible-label': `Start: ${useCase.titel}` });
  form.append(maak('nldd-form-actions', {}, maak('nldd-button-group', {}, knop)));
  const fout = maak('nldd-container');
  const el = maak('nldd-card', {}, maak('nldd-container', { gap: '16', padding: '24', 'sm-padding': '16' },
    maak('nldd-title', { text: useCase.titel, 'heading-level': '2', size: 'display-4' }),
    tekst(useCase.uitleg),
    form,
    fout,
  ));

  // De ingevulde partij blijft staan; alleen de standaardpartij volgt de omgeving.
  let standaard = { identificatieType: '', identificatieNummer: '' };
  function toonOmgeving(): void {
    const profielservice = Boolean(huidige().profielUrl);
    const gebruiktEmail = !useCase.metPartij || profielservice;
    emailveld.hidden = !gebruiktEmail;
    zonderEmail.hidden = gebruiktEmail;
    if (!useCase.metPartij) return;
    const nieuw = standaardPartij(profielservice);
    const gewijzigd = standaard.identificatieNummer
      && (waarde(form, 'identificatieNummer') !== standaard.identificatieNummer || waarde(form, 'identificatieType') !== standaard.identificatieType);
    if (!gewijzigd) {
      zetWaarde(form, 'identificatieType', nieuw.identificatieType);
      zetWaarde(form, 'identificatieNummer', nieuw.identificatieNummer);
      standaard = nieuw;
    }
  }

  bijVersturen(form, async () => {
    const omgeving = huidige();
    const invoer: Invoer = {
      emailAdres: waarde(form, 'emailAdres').trim(),
      identificatieType: waarde(form, 'identificatieType'),
      identificatieNummer: waarde(form, 'identificatieNummer').trim(),
      gegevens: Object.fromEntries(Object.keys(useCase.gegevens).map((naam) => [naam, waarde(form, `gegevens.${naam}`)])),
      limietMs: Number(waarde(form, 'minuten')) * 60_000,
    };
    const mis = controleerInvoer(useCase, invoer, Boolean(omgeving.profielUrl))
      ?? (start(omgeving, invoer) ? undefined : 'Er loopt al een run. Wacht tot die klaar is of stop hem.');
    fout.replaceChildren(...(mis ? [maak('nldd-banner', { variant: 'critical', text: 'Niet gestart', 'supporting-text': mis })] : []));
  });

  return { id: useCase.id, el, toonOmgeving, bezig: (ja: boolean) => knop.toggleAttribute('loading', ja), wisFout: () => fout.replaceChildren() };
}

// --- De run ------------------------------------------------------------------------

function maakStap(stap: StapStand, nummer: number, bij: string, nu: () => number) {
  const badge = maak('nldd-badge');
  const duur = maak('span', { class: 'nmc-stap-duur' });
  const reden = maak('p');
  const statussen = maak('ol');
  const inhoud = maak('nldd-container', { gap: '24' });
  const details = maak('nldd-accordion-item', {}, inhoud);
  const uitklap = maak('nldd-accordion', {}, details);
  const toelichting = maak('nldd-rich-text', {}, reden, statussen);
  const el = maak('li', { tabindex: '-1' }, maak('nldd-container', { gap: '8' },
    maak('div', { class: 'nmc-stap-kop' }, kop(`${nummer}. ${stap.titel}`, '3'), badge, duur, maak('span', {}, `bij ${bij}`)),
    toelichting,
    uitklap,
  ));

  // Alleen wat verandert, zodat een geopende aanroep tijdens het volgen blijft staan.
  const getoond = new Map<Uitkomst, HTMLElement>();
  function toonAanroepen(): void {
    if (!details.hasAttribute('open')) return;
    for (const [u, blok] of getoond) {
      if (stap.aanroepen.includes(u)) continue;
      blok.remove();
      getoond.delete(u);
    }
    for (const u of stap.aanroepen) {
      if (getoond.has(u)) continue;
      const { titel, duur: duurMs } = oordeel(u);
      const blok = maak('nldd-container', { gap: '8' }, tekst(`${titel} · ${duurMs}`), ...verzoekEnAntwoord(u, '4'));
      getoond.set(u, blok);
      inhoud.append(blok);
    }
  }
  details.addEventListener('toggle', () => requestAnimationFrame(toonAanroepen));

  const toonDuur = () => zetTekst(duur, duurTekst(stap, nu()));
  function toon(): void {
    zet(badge, 'text', standTekst[stap.stand]);
    zet(badge, 'color', badgeKleur[stap.stand]);
    toonDuur();
    zetTekst(reden, stap.reden ?? '');
    for (const s of stap.statussen.slice(statussen.children.length)) statussen.append(maak('li', {}));
    stap.statussen.forEach((s, i) => zetTekst(statussen.children[i] as HTMLElement, `${statusTekst(s)}, ${new Date(s.tijd).toLocaleTimeString('nl-NL')}`));
    statussen.hidden = stap.statussen.length === 0;
    toelichting.hidden = reden.hidden && statussen.hidden;
    uitklap.hidden = stap.aanroepen.length === 0;
    zet(details, 'text', stap.aantalAanroepen <= 1
      ? 'Verzoek en antwoord'
      : `Verzoeken en antwoorden (${stap.aanroepen.length} van ${stap.aantalAanroepen} aanroepen bewaard)`);
    toonAanroepen();
  }
  // Vanuit het diagram: de stap in beeld, met zijn verzoeken en antwoorden open.
  function open(): void {
    if (!uitklap.hidden) details.setAttribute('open', '');
    requestAnimationFrame(toonAanroepen);
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  return { el, toon, toonDuur, open };
}

function maakRunkaart(nu: () => number, stop: () => void) {
  const titel = maak('h2', { tabindex: '-1' });
  const omgeving = maak('p');
  // Geen banner: die meldt zichzelf aan de schermlezer, en dat doet #run-melding al.
  const uitslagTitel = kop('', '3');
  const uitslagStip = maak('nldd-badge', { decorative: '' });
  const uitslagTekst = maak('p');
  const uitslag = maak('nldd-box', {}, maak('nldd-container', { gap: '4', padding: '16' },
    maak('div', { class: 'nmc-stap-kop' }, uitslagStip, uitslagTitel),
    maak('nldd-rich-text', {}, uitslagTekst),
  ));
  // Met list-style none ziet Safari zonder rol geen lijst meer.
  const lijst = maak('ol', { class: 'nmc-stappen', role: 'list' });
  const stopknop = maak('nldd-button', { appearance: 'secondary', text: 'Stop de run', 'loading-text': 'Bezig met stoppen' });
  const knoppen = maak('nldd-button-group', {}, stopknop);
  const diagram = maakDiagram(nu, (nr) => stappen[nr].open());
  const el = maak('nldd-card', { hidden: '' }, maak('nldd-container', { gap: '16', padding: '24', 'sm-padding': '16' },
    maak('nldd-title', { size: 'display-4' }, titel),
    maak('nldd-rich-text', {}, omgeving),
    uitslag,
    knoppen,
    diagram.el,
    lijst,
  ));
  stopknop.addEventListener('click', stop);

  let getoond: Run | undefined;
  let useCase: UseCase;
  let stappen: ReturnType<typeof maakStap>[] = [];
  return {
    el,
    volgen: diagram.volgen,
    focus: () => titel.focus(),
    toonDuur(): void {
      stappen.forEach((s) => s.toonDuur());
      diagram.toonDuur();
    },
    bij: () => diagram.bij(),
    toon(run: Run): void {
      if (run !== getoond) {
        getoond = run;
        titel.textContent = `Run: ${run.useCase.titel}`;
        omgeving.textContent = `Omgeving: ${run.omgeving.naam}`;
        useCase = useCases.find((u) => u.id === run.useCase.id)!;
        stappen = run.stappen.map((s, i) => maakStap(s, i + 1, baanNaam(useCase.stappen[i].bij), nu));
        lijst.replaceChildren(...stappen.map((s) => s.el));
        el.hidden = false;
      }
      for (const s of stappen) s.toon();
      diagram.toon(run, useCase);
      stopknop.toggleAttribute('loading', run.stopt);
      const tekstVanUitslag = uitslagVan(run);
      uitslag.hidden = !tekstVanUitslag;
      if (run.uitslag && tekstVanUitslag) {
        zet(uitslagStip, 'color', uitslagKleur[run.uitslag.soort]);
        zet(uitslagTitel, 'text', tekstVanUitslag.titel);
        zetTekst(uitslagTekst, tekstVanUitslag.tekst);
        // De stopknop verdwijnt; de focus hoort dan niet verloren te gaan.
        if (knoppen.contains(document.activeElement)) titel.focus();
      }
      knoppen.hidden = Boolean(run.uitslag);
    },
  };
}

// --- De tab --------------------------------------------------------------------------

export function maakUseCases(huidige: () => Omgeving) {
  const runner = maakRunner(roepAan);
  const kaart = maakRunkaart(runner.nu, () => runner.stop());
  const klok = herhaal(kaart.toonDuur, 1000);
  const melding = element<HTMLElement>('#run-melding');
  let loopt = false;

  const formulieren = useCases.map((useCase) => maakFormulier(useCase, huidige, (omgeving, invoer) => {
    if (!runner.start(useCase, omgeving, invoer)) return false;
    klok.aan();
    kaart.focus();
    return true;
  }));

  runner.volg((run) => {
    loopt = !run.uitslag;
    kaart.toon(run);
    for (const f of formulieren) f.bezig(loopt && f.id === run.useCase.id);
    const nieuw = meldingVan(run);
    if (melding.textContent !== nieuw) melding.textContent = nieuw;
    if (loopt) return;
    klok.uit();
    for (const f of formulieren) f.wisFout();
  });

  // Wie de pagina sluit, stopt de run zonder dat het adres wordt opgeruimd.
  addEventListener('beforeunload', (e) => {
    if (loopt) e.preventDefault();
  });

  return {
    delen: [kaart.volgen, kaart.el, ...formulieren.map((f) => f.el)],
    toonOmgeving: () => formulieren.forEach((f) => f.toonOmgeving()),
    getoond: () => kaart.bij(),
  };
}
