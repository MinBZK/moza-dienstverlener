// De teksten bij een run: de uitslag, en wat een schermlezer hoort.

import { verstreken, type Run, type Stand, type StapStand, type Status } from './run.ts';

export const standTekst: Record<Stand, string> = {
  wacht: 'Wacht', bezig: 'Bezig', geslaagd: 'Geslaagd', mislukt: 'Mislukt', overgeslagen: 'Overgeslagen',
};

export const statusTekst = (s: Status) => s.status + (s.reden ? ` (reden: ${s.reden})` : '');

// Van een stap die loopt de verstreken tijd, daarna hoe lang hij duurde.
export function duurTekst(stap: StapStand, nu: number): string {
  if (stap.duurMs !== undefined) return stap.duurMs < 1000 ? `${stap.duurMs} ms` : verstreken(stap.duurMs);
  if (stap.begonnenOp === undefined) return '';
  return verstreken(nu - stap.begonnenOp) + (stap.limietMs ? ` van ${verstreken(stap.limietMs)}` : '');
}

const titels = {
  geslaagd: 'Run geslaagd: de notificatie is bezorgd',
  mislukt: 'Run mislukt',
  'geen-eindstatus': 'Geen eindstatus binnen de tijd',
  gestopt: 'Run gestopt',
};

export function uitslagVan(run: Run): { titel: string; tekst: string } | undefined {
  if (!run.uitslag) return undefined;
  const { soort, stap, reden, laatsteStatus } = run.uitslag;
  const zinnen: string[] = [];
  if (stap) zinnen.push(`Stap: ${stap}.`);
  if (reden) zinnen.push(reden);
  zinnen.push(laatsteStatus ? `Laatste status: ${statusTekst(laatsteStatus)}.` : 'Er is geen status ontvangen.');
  const verstuurd = run.stappen.some((s) => s.id === 'versturen' && s.stand === 'geslaagd');
  if (soort === 'gestopt' && verstuurd) zinnen.push('De notificatie is al verstuurd en kan nog aankomen.');
  // Een stap die daarna nog misging: het opruimen.
  for (const s of run.stappen) if (s.stand === 'mislukt' && s.titel !== stap && s.reden) zinnen.push(s.reden);
  return { titel: titels[soort], tekst: zinnen.join(' ') };
}

// Verandert alleen bij een nieuwe stap, een nieuwe status of de uitslag, dus niet bij elke poll.
export function meldingVan(run: Run): string {
  const uitslag = uitslagVan(run);
  if (uitslag) return `${uitslag.titel}. ${uitslag.tekst}`;
  const nr = run.stappen.findLastIndex((s) => s.stand !== 'wacht');
  if (nr < 0) return 'De run begint.';
  const stap = run.stappen[nr];
  const laatste = stap.statussen.at(-1);
  const delen = [`Stap ${nr + 1} van ${run.stappen.length}: ${stap.titel}.`];
  if (run.stopt) delen.unshift('De run stopt.');
  if (laatste) delen.push(`Status: ${statusTekst(laatste)}.`);
  if (stap.stand !== 'bezig') delen.push(`${standTekst[stap.stand]}.`);
  return delen.join(' ');
}
