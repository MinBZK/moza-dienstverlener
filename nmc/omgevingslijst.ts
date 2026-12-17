// De omgevingen die de testsectie zelf vindt: latest en de previews van open pull requests van de NMC.

import type { Lijstbron, Omgeving } from './configuratie.ts';
import { foutTekst, verstuur } from './verstuur.ts';

const pullsPad = '/repos/MinBZK/moza-notificatiemanagementcomponent/pulls?state=open&per_page=100';
const bewaarMs = 5 * 60_000;
// Zonder token staat GitHub 60 verzoeken per uur toe.
const githubMs = 60_000;
const timeoutMs = 3_000;

export type Keuze = { omgeving: Omgeving; beschikbaar: boolean };
export type Lijststand = { opgehaaldOp?: string; fout?: string };
type Pull = { number: number; title: string; user: { type?: string } | null };

export function maakOmgevingslijst(bron: Lijstbron, log: (regel: Record<string, unknown>) => void, klok: () => number = Date.now) {
  const latest = bron.maakOmgeving('latest', 'latest');
  let previews: Keuze[] = [];
  let stand: Lijststand = {};
  let gevraagdOp = -Infinity;
  let bijgewerktOp = -Infinity;
  let bezig: Promise<void> | undefined;

  async function haal(url: string, regel: Record<string, unknown>, headers: Record<string, string>) {
    const begin = performance.now();
    let status: number | undefined;
    let fout: string | undefined;
    try {
      const antwoord = await verstuur(url, { headers, timeoutMs });
      status = antwoord.status;
      return antwoord;
    } catch (e) {
      fout = foutTekst(e);
      throw e;
    } finally {
      log({ richting: 'uit', ...regel, methode: 'GET', url, status, fout, duurMs: Math.round(performance.now() - begin) });
    }
  }

  async function haalPulls(): Promise<void> {
    gevraagdOp = klok();
    try {
      const antwoord = await haal(`${bron.githubUrl}${pullsPad}`, { aanroep: 'pull-requests' }, {
        accept: 'application/vnd.github+json', 'user-agent': 'node', 'x-github-api-version': '2022-11-28',
      });
      if (antwoord.status !== 200) throw new Error(`GitHub antwoordde ${antwoord.status}`);
      const pulls = JSON.parse(antwoord.body) as Pull[];
      if (!Array.isArray(pulls)) throw new Error('GitHub gaf geen lijst');
      // Een bekende preview houdt zijn laatste stand tot de nieuwe controle klaar is.
      const beschikbaar = new Set(previews.filter((k) => k.beschikbaar).map((k) => k.omgeving.id));
      previews = pulls
        .filter((p) => Number.isSafeInteger(p.number) && p.number > 0 && p.user?.type !== 'Bot')
        .map((p) => bron.maakOmgeving(`pr-${p.number}`, `PR ${p.number}: ${p.title}`))
        .map((omgeving) => ({ omgeving, beschikbaar: beschikbaar.has(omgeving.id) }));
      stand = { opgehaaldOp: new Date(klok()).toISOString() };
    } catch (e) {
      stand = { ...stand, fout: foutTekst(e) };
    }
  }

  async function antwoordt(o: Omgeving): Promise<boolean> {
    try {
      return (await haal(`${o.nmcUrl}/q/health/ready`, { omgeving: o.id, aanroep: 'gereed' }, {})).status === 200;
    } catch {
      return false;
    }
  }

  async function werkBij(): Promise<void> {
    if (klok() - gevraagdOp >= githubMs) await haalPulls();
    previews = await Promise.all(previews.map(async ({ omgeving }) => ({ omgeving, beschikbaar: await antwoordt(omgeving) })));
    bijgewerktOp = klok();
  }

  return {
    keuzes: (): Keuze[] => [{ omgeving: latest, beschikbaar: true }, ...previews],
    stand: () => stand,
    // Werkt de lijst bij als hij ouder is dan de bewaartijd, of meteen met `nu`.
    ververs(nu = false): Promise<void> {
      if (!bezig && (nu || klok() - bijgewerktOp >= bewaarMs)) bezig = werkBij().finally(() => (bezig = undefined));
      return bezig ?? Promise.resolve();
    },
  };
}
