/**
 * How hard is the career? A greedy manager — always signs the best benders it
 * can afford, auto-trains every week, quick-sims its own matches (no human
 * play at all) — over several seasons and seeds. Prints, per season, where
 * they finish and how their lineup compares with the league.
 *
 *   npx tsx tools/difficulty-check.ts [careers] [seasons]
 */
import {
  advanceWeek, autoTrain, endSeason, leagueTeams, lineupOf, newCareer, nextFixture, playerTeam, position,
  progressPlayoffs, recordPlayerMatch, release, seasonOver, sign, startNewSeason, teamOvr,
} from '../src/league/career';
import { LEAGUES } from '../src/league/generate';
import { freeAgents, signFreeAgent, signingBonus } from '../src/league/market';
import { simFixture } from '../src/league/play';
import { benderOvr } from '../src/league/ratings';
import type { Career } from '../src/league/types';

const CAREERS = Number(process.argv[2] ?? 6);
const SEASONS = Number(process.argv[3] ?? 4);

const shop = (c: Career): void => {
  for (let guard = 0; guard < 6; guard++) {
    const team = playerTeam(c);
    const mine = team.roster.map((id) => c.benders[id]).sort((a, b) => benderOvr(a) - benderOvr(b));
    const worst = mine[0];
    const options = [
      ...c.prospects.map((p, i) => ({ ovr: benderOvr(p.bender), cost: p.askingFee, buy: () => sign(c, i) })),
      ...freeAgents(c).map((b) => ({ ovr: benderOvr(b), cost: signingBonus(c, b), buy: () => signFreeAgent(c, b.id) })),
    ].filter((o) => o.cost <= c.money - 60 && o.ovr > benderOvr(worst) + 2).sort((a, b) => b.ovr - a.ovr);
    if (!options.length) return;
    if (team.roster.length >= 6) release(c, worst.id);
    if (options[0].buy()) return;
  }
};

const rows: string[] = [];
for (let k = 0; k < CAREERS; k++) {
  const c = newCareer(4000 + k * 77);
  const line: string[] = [];
  for (let season = 1; season <= SEASONS; season++) {
    let wins = 0, played = 0, guard = 0;
    const tier = c.tier;
    while (!seasonOver(c) && guard++ < 200) {
      shop(c);
      autoTrain(c, lineupOf(c, playerTeam(c)).map((b) => b.id));
      const f = nextFixture(c);
      if (f) {
        const { report } = simFixture(c, f);
        const home = f.home === c.playerTeam;
        if ((report.winner === 'home') === home) wins += 1;
        played += 1;
        recordPlayerMatch(c, f, report);
      }
      if (c.phase === 'season') advanceWeek(c);
      else progressPlayoffs(c);
      if (c.phase === 'playoffs' && !nextFixture(c) && !seasonOver(c)) progressPlayoffs(c);
    }
    const rivals = leagueTeams(c).filter((id) => id !== c.playerTeam).map((id) => teamOvr(c, c.teams[id]));
    const champ = c.playoff?.champion === c.playerTeam;
    line.push(`${LEAGUES[tier].short} #${position(c)}${champ ? '🏆' : ''} ${wins}/${played} ovr ${teamOvr(c, playerTeam(c))} vs ${Math.round(rivals.reduce((a, b) => a + b, 0) / rivals.length)}..${Math.max(...rivals)}`);
    if (c.phase !== 'offseason') endSeason(c);
    else endSeason(c);
    startNewSeason(c);
  }
  rows.push(`career ${k}: ${line.join(' | ')}`);
}
console.log(rows.join('\n'));
