/**
 * Do stats matter? Plays mirrored 3v3 matches where the only difference is
 * the benders' stats, and reports how often the better side wins.
 *
 *   npx tsx tools/stat-check.ts
 */
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { STAT_IDS, type Stats } from '../src/league/types';
import { TICK_RATE } from '../src/sim/types';

const SEEDS = 40;
const lineup = (seed: number, stats: (s: Stats) => void) => {
  const r = createRng(seed);
  return (['fire', 'water', 'earth'] as const).map((element, i) => {
    const b = makeBender(r, `s${seed}-${i}`, { element, base: 50, spread: 0 });
    b.quirks = []; b.fatigue = 0; b.morale = 50;
    for (const id of STAT_IDS) b.stats[id] = 50;
    stats(b.stats);
    return b;
  });
};
const rate = (better: (s: Stats) => void) => {
  let wins = 0, n = 0;
  for (let s = 1; s <= SEEDS; s++) for (const side of [0, 1]) {
    const used = new Set<string>(); const rng = createRng(s);
    const good = lineup(s * 5, better), plain = lineup(s * 5, () => {});
    const home = { team: makeTeam(rng, 'h', used), lineup: side === 0 ? good : plain };
    const away = { team: makeTeam(rng, 'a', used), lineup: side === 0 ? plain : good };
    const m = new LeagueMatch({ home, away, seed: s });
    for (let t = 0; !m.done && t < TICK_RATE * 600; t++) m.tick();
    n++; if (m.winner === side) wins++;
  }
  return `${Math.round(wins / n * 100)}%`.padStart(4);
};
console.log('All stats raised (vs a team of 50s):');
for (const d of [5, 10, 20, 35]) console.log(`  +${d} OVR  wins ${rate((s) => { for (const id of STAT_IDS) s[id] += d; })}`);
console.log('One stat at 85 (others 50, vs all 50s):');
for (const id of STAT_IDS) console.log(`  ${id.padEnd(10)} wins ${rate((s) => { s[id] = 85; })}`);
