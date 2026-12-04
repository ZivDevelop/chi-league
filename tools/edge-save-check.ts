/**
 * The edge save: bots should find it rarely, and every save that starts must
 * land the bender back on the deck in zone three.
 *
 *   npx tsx tools/edge-save-check.ts [matches]
 */
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { ARENA } from '../src/data/arena';
import { TICK_RATE } from '../src/sim/types';

const MATCHES = Number(process.argv[2] ?? 30);
let falls = 0, starts = 0, lands = 0, bad = 0;
const byEl: Record<string, number> = {};
for (let m = 0; m < MATCHES; m++) {
  const seed = 500 + m;
  const rng = createRng(seed);
  const used = new Set<string>();
  const mk = (s: number) => { const g = createRng(s); return [0, 1, 2].map((i) => makeBender(g, `c${s}-${i}`, { base: 60, spread: 8 })); };
  const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: mk(seed * 3) }, away: { team: makeTeam(rng, 'a', used), lineup: mk(seed * 3 + 1) }, seed });
  let t = 0;
  while (!match.done && t < TICK_RATE * 900) {
    match.tick(); t++;
    const w = match.world;
    for (const e of w.events) {
      if (e.type === 'fall') falls++;
      if (e.type === 'clutch' && e.phase === 'start') { starts++; byEl[e.element] = (byEl[e.element] ?? 0) + 1; }
      if (e.type === 'clutch' && e.phase === 'land') {
        lands++;
        const f = w.fighters[e.fighter];
        if (f.falling || f.zone !== 3 || Math.abs(f.pos.z) > ARENA.halfLength - 1 || Math.abs(f.pos.z) < 8) { bad++; console.log('bad landing', f.pos, f.zone, f.falling); }
      }
    }
  }
}
console.log(`falls ${falls}  saves started ${starts} (${falls ? (100 * starts / falls).toFixed(0) : 0}%)  landed ${lands}  bad ${bad}`, byEl);
if (bad || lands !== starts) process.exit(1);
