// De use cases van de testsectie. Een use case erbij is hier een definitie erbij: het scherm en de
// uitvoering (run.ts) werken op deze lijst.

import { GeenEindstatus, type Hulp, type Status } from './run.ts';
import type { Uitkomst } from './sectie.ts';

export type Invoer = {
  emailAdres: string;
  identificatieType: string;
  identificatieNummer: string;
  // De templatewaarden.
  gegevens: Record<string, string>;
  limietMs: number;
};

// Wie het werk van een stap doet; het diagram zet de stap in zijn baan.
export type Baan = 'dienstverlener' | 'profielservice' | 'nmc' | 'notifynl';

export type Stap = {
  id: string;
  titel: string;
  bij: Baan;
  // Draait ook na een mislukte stap of na stoppen.
  opruimen?: boolean;
  wachtOpBezorging?: boolean;
  // De reden om de stap over te slaan.
  overslaan?: (h: Hulp) => string | undefined;
  // Gooit een fout als de stap niet lukt.
  voerUit: (h: Hulp) => Promise<void>;
};

export type UseCase = {
  id: string;
  titel: string;
  uitleg: string;
  // Of het scherm om een partij vraagt.
  metPartij: boolean;
  // De templatewaarden, met wat er vooraf is ingevuld.
  gegevens: Record<string, string>;
  stappen: Stap[];
};

export const standaardEmail = 'donald@testbv.nl';
export const standaardMinuten = 5;
// Met Profielservice de testpartij van de map e2e in moza-mock, anders een partij die al een adres heeft.
export const standaardPartij = (profielservice: boolean) => (profielservice
  ? { identificatieType: 'BSN', identificatieNummer: '999993653' }
  : { identificatieType: 'KVK', identificatieNummer: '68750110' });

const berichtType = 'Demo template';
const pollMs = 3_000;
// Hiervandaan komt een notificatie niet meer op bezorgd. Bij bezorgstatus-onbekend kan dat nog wel.
const eindstatussen = ['definitief-bezorgd', 'niet-bezorgbaar', 'technisch-mislukt', 'verlopen', 'geannuleerd'];

function lees<T>(u: Uitkomst): Partial<T> {
  try {
    return (JSON.parse(u.antwoord?.body ?? '') ?? {}) as Partial<T>;
  } catch {
    return {};
  }
}

function eisVerwacht(u: Uitkomst): void {
  if (u.zoalsVerwacht) return;
  if (!u.antwoord) throw new Error(`Geen antwoord: ${u.fout ?? 'onbekende fout'}.`);
  const { title, detail } = lees<{ title: string; detail: string }>(u);
  const uitleg = [title, detail].filter(Boolean).join(': ');
  throw new Error(`Status ${u.antwoord.status}, verwacht was ${u.verwacht}${uitleg ? ` (${uitleg})` : ''}.`);
}

// --- De feed ---------------------------------------------------------------

const tijdelijk = (u: Uitkomst) => u.antwoord?.status === 429 || u.antwoord?.status === 503;

// Herhaalt een aanroep op de feed zolang de NMC hem tijdelijk weigert en er tijd over is.
async function roepFeed(h: Hulp, ...aanroep: Parameters<Hulp['roep']>): Promise<Uitkomst> {
  for (;;) {
    const u = await h.roep(...aanroep);
    if (!tijdelijk(u) || h.tijdOver() === 0) return u;
    await h.wacht(Math.max(pollMs, (Number(u.antwoord?.headers['retry-after']) || 0) * 1000));
  }
}

const leesFeed = (h: Hulp) => roepFeed(h, 'wijzigingen-vervolg', { query: { cursor: h.bewaard.cursor ?? '', limiet: '500' } });

type FeedEvent = { id: string; subject: string; sequence: string; time: string; data: { nieuweStatus: string; reden?: string } };

// Geeft de events van een gelezen pagina en schuift de cursor op.
function verwerkPagina(h: Hulp, u: Uitkomst): FeedEvent[] {
  eisVerwacht(u);
  const { events, cursor } = lees<{ events: FeedEvent[]; cursor: string }>(u);
  if (!Array.isArray(events)) throw new Error('Het antwoord heeft geen lijst met events.');
  if (events.length > 0 && (!cursor || cursor === h.bewaard.cursor)) throw new Error('Het antwoord heeft events, maar geen nieuwe cursor.');
  h.bewaard.cursor = cursor ?? h.bewaard.cursor;
  return events;
}

const feedEinde: Stap = {
  id: 'feed-einde',
  bij: 'nmc',
  titel: 'Feed lezen tot het einde',
  async voerUit(h) {
    while (verwerkPagina(h, await leesFeed(h)).length > 0) {
      if (h.tijdOver() === 0) throw new Error('Het einde van de feed is niet bereikt binnen de wachttijd.');
    }
  },
};

const volgen: Stap = {
  id: 'volgen',
  bij: 'nmc',
  titel: 'Status volgen tot bezorgd',
  wachtOpBezorging: true,
  async voerUit(h) {
    for (;;) {
      const u = await leesFeed(h);
      const eigen = tijdelijk(u) ? [] : verwerkPagina(h, u).filter((e) => e.subject === h.bewaard.notificatieId);
      if (eigen.length > 0) {
        h.houdVast();
        h.meldStatussen(eigen.map((e): Status => ({ eventId: e.id, status: e.data.nieuweStatus, reden: e.data.reden, volgnummer: e.sequence, tijd: e.time })));
      }
      const statussen = h.statussen().map((s) => s.status);
      const laatste = statussen.at(-1);
      if (laatste === 'bezorgd' || (laatste === 'definitief-bezorgd' && statussen.includes('bezorgd'))) return;
      if (laatste && eindstatussen.includes(laatste)) throw new Error('De notificatie kan niet meer op bezorgd komen.');
      if (h.tijdOver() === 0) throw new GeenEindstatus('De wachttijd is voorbij.');
      await h.wacht(pollMs);
    }
  },
};

const bevestigen: Stap = {
  id: 'bevestigen',
  bij: 'nmc',
  titel: 'Laatst gelezen cursor bevestigen',
  voerUit: async (h) => eisVerwacht(await roepFeed(h, 'bevestiging', { body: { cursor: h.bewaard.cursor } })),
};

// --- Versturen ---------------------------------------------------------------

function versturen(aanroep: 'centraal' | 'decentraal', ontvanger: (i: Invoer) => object): Stap {
  return {
    id: 'versturen',
    bij: 'nmc',
    titel: aanroep === 'centraal' ? 'Centrale notificatie versturen' : 'Decentrale notificatie versturen',
    async voerUit(h) {
      const u = await h.roep(aanroep, { body: { ...ontvanger(h.invoer), berichtType, berichtgegevens: h.invoer.gegevens } });
      eisVerwacht(u);
      h.bewaard.notificatieId = lees<{ notificatieId: string }>(u).notificatieId;
      if (!h.bewaard.notificatieId) throw new Error('Het antwoord heeft geen notificatieId.');
    },
  };
}

// --- De Profielservice ---------------------------------------------------------

const partij = ({ identificatieType, identificatieNummer }: Invoer) => ({ identificatieType, identificatieNummer });

const zonderProfielservice = (h: Hulp) =>
  (h.profielservice ? undefined : 'Voor deze omgeving is geen Profielservice ingesteld. De run gebruikt een partij die al bekend is.');

const adresToevoegen: Stap = {
  id: 'adres-toevoegen',
  bij: 'profielservice',
  titel: 'E-mailadres toevoegen aan de partij',
  overslaan: zonderProfielservice,
  async voerUit(h) {
    h.bewaard.toevoegenOnbekend = true;
    const u = await h.roep('contactgegeven-toevoegen', { body: { ...partij(h.invoer), type: 'Email', waarde: h.invoer.emailAdres } });
    h.bewaard.contactgegevenId = u.zoalsVerwacht ? lees<{ id: string }>(u).id : undefined;
    h.bewaard.toevoegenOnbekend = !u.antwoord || (u.zoalsVerwacht && !h.bewaard.contactgegevenId);
    if (u.antwoord?.status === 409) return h.zetReden('De partij had dit adres al (409). Het blijft na de run staan.');
    eisVerwacht(u);
    if (!h.bewaard.contactgegevenId) throw new Error('Het antwoord heeft geen id van het contactgegeven.');
  },
};

const adresControleren: Stap = {
  id: 'adres-controleren',
  bij: 'profielservice',
  titel: 'Controleren of de partij het adres heeft',
  overslaan: zonderProfielservice,
  async voerUit(h) {
    const u = await h.roep('partij-opvragen', { body: partij(h.invoer) });
    eisVerwacht(u);
    const { contactgegevens } = lees<{ contactgegevens: { type: string; waarde: string }[] }>(u);
    // De Profielservice vergelijkt e-mailadressen ook zonder op hoofdletters te letten.
    const gezocht = h.invoer.emailAdres.toLowerCase();
    if (!contactgegevens?.some((c) => c.type === 'Email' && c.waarde.toLowerCase() === gezocht)) {
      throw new Error('De partij heeft het e-mailadres niet.');
    }
  },
};

const adresVerwijderen: Stap = {
  id: 'adres-verwijderen',
  bij: 'profielservice',
  titel: 'E-mailadres verwijderen bij de partij',
  opruimen: true,
  overslaan(h) {
    const reden = zonderProfielservice(h);
    if (reden || h.bewaard.contactgegevenId) return reden;
    return h.bewaard.toevoegenOnbekend
      ? 'Het is niet bekend of het adres is toegevoegd. Controleer de partij zelf.'
      : 'Deze run heeft geen adres toegevoegd.';
  },
  async voerUit(h) {
    try {
      eisVerwacht(await h.roep('contactgegeven-verwijderen', { body: partij(h.invoer), padwaarden: { contactgegevenId: h.bewaard.contactgegevenId! } }));
    } catch (e) {
      throw new Error(`Het e-mailadres staat nog bij de partij. ${e instanceof Error ? e.message : e}`);
    }
  },
};

// --- De lijst --------------------------------------------------------------------

export const useCases: UseCase[] = [
  {
    id: 'decentraal',
    titel: 'Decentrale notificatie',
    uitleg: 'De dienstverlener geeft het e-mailadres zelf mee.',
    metPartij: false,
    gegevens: { voornaam: 'Donald' },
    stappen: [feedEinde, versturen('decentraal', (i) => ({ emailAdres: i.emailAdres })), volgen, bevestigen],
  },
  {
    id: 'centraal',
    titel: 'Centrale notificatie',
    uitleg: 'De run zet het e-mailadres bij de partij in de Profielservice, en de NMC zoekt het daar op. Heeft de partij ook een ander e-mailadres, dan kan de NMC dat kiezen. Na afloop gaat het toegevoegde adres weer weg.',
    metPartij: true,
    gegevens: { voornaam: 'Donald', naam: 'Test BV Donald' },
    stappen: [adresToevoegen, adresControleren, feedEinde, versturen('centraal', partij), volgen, bevestigen, adresVerwijderen],
  },
];

// Wat er mis is met de invoer, of undefined als de run kan beginnen.
export function controleerInvoer(useCase: UseCase, i: Invoer, profielservice: boolean): string | undefined {
  if ((!useCase.metPartij || profielservice) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.emailAdres)) return 'Vul een geldig e-mailadres in.';
  if (useCase.metPartij) {
    const patroon = { KVK: /^\d{8}$/, BSN: /^\d{8,9}$/, RSIN: /^\d{9}$/ }[i.identificatieType];
    if (!patroon?.test(i.identificatieNummer)) return `Vul een geldig ${i.identificatieType}-nummer in, met alleen cijfers.`;
  }
  if (!(i.limietMs > 0 && i.limietMs <= 24 * 3_600_000)) return 'Vul een wachttijd in van meer dan 0 minuten en hooguit een dag.';
  return undefined;
}
