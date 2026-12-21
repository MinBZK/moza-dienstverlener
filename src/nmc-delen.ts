// Bouwstenen van het scherm van de NMC-testsectie: elementen, een aanroep via de server en de uitkomst ervan.
import type { Verzoek } from '../nmc/run.ts';
import type { Uitkomst } from '../nmc/sectie.ts';

export function maak(tag: string, attributen: Record<string, string> = {}, ...kinderen: (Node | string)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [naam, w] of Object.entries(attributen)) el.setAttribute(naam, w);
  el.append(...kinderen);
  return el;
}

export const tekst = (inhoud: string) => maak('nldd-rich-text', {}, maak('p', {}, inhoud));
export const kop = (inhoud: string, niveau: string) => maak('nldd-title', { text: inhoud, 'heading-level': niveau, size: 'display-5' });

export function codeblok(inhoud: string): HTMLElement {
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

export async function roepAan(verzoek: Verzoek): Promise<Uitkomst> {
  const antwoord = await fetch('/api/nmc-test/aanroep', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(verzoek),
  });
  const uit = (await antwoord.json()) as Uitkomst;
  if (!antwoord.ok) throw new Error(uit.fout ?? `De mock gaf ${antwoord.status}.`);
  return uit;
}

const headerTekst = (headers: Record<string, string>) =>
  Object.entries(headers).map(([naam, w]) => `${naam}: ${w}`).join('\n') || '(geen)';

export function oordeel(u: Uitkomst): { titel: string; duur: string } {
  const status = u.antwoord ? `Status ${u.antwoord.status}` : 'Geen antwoord';
  return {
    titel: `${status}, ${u.zoalsVerwacht ? 'zoals verwacht' : `verwacht was ${u.verwacht}`}`,
    duur: `${u.nogNietVerwerkt ? 'De NMC verwerkt deze aanroep nog niet. ' : ''}${u.duurMs} ms${u.fout ? ` · ${u.fout}` : ''}`,
  };
}

export function verzoekEnAntwoord(u: Uitkomst, kopniveau: string): HTMLElement[] {
  const delen = [kop('Verzoek', kopniveau), codeblok(`${u.verzoek.methode} ${u.verzoek.url}\n${headerTekst(u.verzoek.headers)}`)];
  if (u.verzoek.body) delen.push(codeblok(u.verzoek.body));
  if (u.antwoord) {
    delen.push(kop('Antwoord', kopniveau), codeblok(headerTekst(u.antwoord.headers)), codeblok(u.antwoord.body || '(leeg)'));
  }
  return delen;
}

export function toonUitkomst(u: Uitkomst): HTMLElement[] {
  const { titel, duur } = oordeel(u);
  const banner = maak('nldd-banner', { variant: u.zoalsVerwacht ? 'success' : 'critical', text: titel, 'supporting-text': duur });
  return [banner, ...verzoekEnAntwoord(u, '3')];
}
