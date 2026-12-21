// Voert een use case stap voor stap uit en houdt de stand bij, los van hoe die getoond wordt.

import type { Uitkomst } from './sectie.ts';
import type { Invoer, UseCase } from './usecases.ts';

export type Stand = 'wacht' | 'bezig' | 'geslaagd' | 'mislukt' | 'overgeslagen';
export type Status = { eventId: string; status: string; reden?: string; volgnummer: string; tijd: string };

export type StapStand = {
  id: string;
  titel: string;
  stand: Stand;
  // Waarom de stap is mislukt of overgeslagen, of wat er bijzonder aan was.
  reden?: string;
  begonnenOp?: number;
  duurMs?: number;
  // Zo lang mag de stap op de bezorging wachten.
  limietMs?: number;
  // De aanroepen die iets opleverden, en altijd de laatste.
  aanroepen: Uitkomst[];
  aantalAanroepen: number;
  // Statussen van de notificatie, op volgnummer.
  statussen: Status[];
};

export type Uitslag = {
  soort: 'geslaagd' | 'mislukt' | 'geen-eindstatus' | 'gestopt';
  // De titel van de stap waar het misging of stopte.
  stap?: string;
  reden?: string;
  laatsteStatus?: Status;
};

export type Omgeving = { id: string; naam: string; profielUrl?: string };

export type Run = {
  useCase: { id: string; titel: string };
  omgeving: { id: string; naam: string };
  stappen: StapStand[];
  // De gebruiker heeft gestopt; de run kan nog bezig zijn met een aanroep of met opruimen.
  stopt: boolean;
  uitslag?: Uitslag;
};

type Delen = { body?: unknown; query?: Record<string, string>; padwaarden?: Record<string, string> };
export type Verzoek = Omit<Delen, 'body'> & { omgeving: string; aanroep: string; body?: string };
export type Roep = (verzoek: Verzoek) => Promise<Uitkomst>;
export type Klok = { nu: () => number; wacht: (ms: number, signaal: AbortSignal) => Promise<void> };

// Wat een stap kan gebruiken.
export type Hulp = {
  invoer: Invoer;
  profielservice: boolean;
  // Wat eerdere stappen opleverden.
  bewaard: { cursor?: string; notificatieId?: string; contactgegevenId?: string; toevoegenOnbekend?: boolean };
  roep: (aanroep: string, delen?: Delen) => Promise<Uitkomst>;
  // Bewaart de laatste aanroep, ook als er nog een volgt.
  houdVast: () => void;
  meldStatussen: (nieuw: Status[]) => void;
  statussen: () => Status[];
  zetReden: (reden: string) => void;
  // Wacht hooguit tot de tijdslimiet van de stap.
  wacht: (ms: number) => Promise<void>;
  tijdOver: () => number;
};

export class GeenEindstatus extends Error {}
class Gestopt extends Error {}

const echteKlok: Klok = {
  nu: () => performance.now(),
  wacht: (ms, signaal) => new Promise((klaar) => {
    const einde = () => {
      clearTimeout(timer);
      signaal.removeEventListener('abort', einde);
      klaar();
    };
    const timer = setTimeout(einde, ms);
    signaal.addEventListener('abort', einde);
    if (signaal.aborted) einde();
  }),
};

export function verstreken(ms: number): string {
  const seconden = Math.floor(ms / 1000);
  return `${Math.floor(seconden / 60)}:${String(seconden % 60).padStart(2, '0')}`;
}

export function maakRunner(roep: Roep, klok: Klok = echteKlok) {
  const volgers = new Set<(run: Run) => void>();
  let run: Run | undefined;
  let stop = new AbortController();

  async function voerUit(useCase: UseCase, omgeving: Omgeving, invoer: Invoer, r: Run): Promise<Run> {
    const meld = () => volgers.forEach((v) => v(r));
    const bewaard: Hulp['bewaard'] = {};
    const signaal = stop.signal;
    let uitslag: Uitslag | undefined;

    for (const [i, stap] of useCase.stappen.entries()) {
      const stand = r.stappen[i];
      let vluchtig = false;
      // Opruimen gaat door, ook als de gebruiker al gestopt heeft.
      const gestopt = () => signaal.aborted && !stap.opruimen;
      const begin = klok.nu();
      const tijdOver = () => Math.max(0, invoer.limietMs - (klok.nu() - begin));
      const hulp: Hulp = {
        invoer, bewaard, tijdOver,
        profielservice: Boolean(omgeving.profielUrl),
        async roep(aanroep, { body, ...rest } = {}) {
          if (gestopt()) throw new Gestopt();
          const uitkomst = await roep({ omgeving: omgeving.id, aanroep, ...rest, body: body === undefined ? undefined : JSON.stringify(body, null, 2) });
          if (vluchtig) stand.aanroepen.pop();
          vluchtig = true;
          stand.aanroepen.push(uitkomst);
          stand.aantalAanroepen++;
          meld();
          return uitkomst;
        },
        houdVast: () => void (vluchtig = false),
        meldStatussen(nieuw) {
          const onbekend = nieuw.filter((s) => !stand.statussen.some((t) => t.eventId === s.eventId));
          stand.statussen = [...stand.statussen, ...onbekend].sort((a, b) => a.volgnummer.localeCompare(b.volgnummer));
          meld();
        },
        statussen: () => stand.statussen,
        zetReden: (reden) => void (stand.reden = reden),
        async wacht(ms) {
          await klok.wacht(Math.min(ms, tijdOver()), signaal);
          if (gestopt()) throw new Gestopt();
        },
      };

      if (gestopt()) uitslag ??= { soort: 'gestopt', stap: stap.titel };
      const nietMeer = uitslag?.soort === 'gestopt' ? 'De run is gestopt.' : 'Een eerdere stap is niet gelukt.';
      const overslaan = stap.overslaan?.(hulp) ?? (uitslag && !stap.opruimen ? nietMeer : undefined);
      if (overslaan) {
        stand.stand = 'overgeslagen';
        stand.reden = overslaan;
        meld();
        continue;
      }

      stand.stand = 'bezig';
      stand.begonnenOp = begin;
      if (stap.wachtOpBezorging) stand.limietMs = invoer.limietMs;
      meld();
      try {
        await stap.voerUit(hulp);
        stand.stand = 'geslaagd';
      } catch (e) {
        if (e instanceof Gestopt) {
          stand.stand = 'overgeslagen';
          stand.reden = 'Afgebroken: de run is gestopt.';
          uitslag ??= { soort: 'gestopt', stap: stap.titel };
        } else {
          stand.stand = 'mislukt';
          stand.reden = e instanceof Error ? e.message : String(e);
          uitslag ??= { soort: e instanceof GeenEindstatus ? 'geen-eindstatus' : 'mislukt', stap: stap.titel, reden: stand.reden };
        }
      }
      stand.duurMs = Math.round(klok.nu() - begin);
      meld();
    }

    r.uitslag = { ...(uitslag ?? { soort: 'geslaagd' }), laatsteStatus: r.stappen.flatMap((s) => s.statussen).at(-1) };
    meld();
    return r;
  }

  return {
    nu: klok.nu,
    // Geeft undefined als er al een run loopt.
    start(useCase: UseCase, omgeving: Omgeving, invoer: Invoer): Promise<Run> | undefined {
      if (run && !run.uitslag) return undefined;
      stop = new AbortController();
      run = {
        useCase: { id: useCase.id, titel: useCase.titel },
        omgeving: { id: omgeving.id, naam: omgeving.naam },
        stappen: useCase.stappen.map(({ id, titel }) => ({ id, titel, stand: 'wacht', aanroepen: [], aantalAanroepen: 0, statussen: [] })),
        stopt: false,
      };
      return voerUit(useCase, { ...omgeving }, structuredClone(invoer), run);
    },
    stop(): void {
      if (!run || run.uitslag || run.stopt) return;
      run.stopt = true;
      stop.abort();
      for (const v of volgers) v(run);
    },
    // De volger krijgt bij elke verandering dezelfde run, met de nieuwe stand.
    volg: (volger: (run: Run) => void) => void volgers.add(volger),
  };
}
