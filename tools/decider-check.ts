/**
 * The 2–2 decider: a coach's pick goes onto the raised platform, the other side
 * answers with the same element when it can, and whoever is knocked off the
 * platform loses.
 *
 *   npx tsx tools/decider-check.ts [matches]
 */
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { DUEL_RING } from '../src/data/arena';
import { LEAGUE_MATCH } from '../src/sim/zones';

const MATCHES = Number(process.argv[2] ?? 30);
let bad = 0, clashes = 0, ringOuts = 0, kos = 0, onTime = 0;
for (let m = 0; m < MATCHES; m++) {
  const seed = 900 + m;
  const rng = createRng(seed);
  const used = new Set<string>();
  const mk = (s: number) => { const g = createRng(s); return [0, 1, 2].map((i) => makeBender(g, `d${s}-${i}`, { base: 60, spread: 8 })); };
  const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: mk(seed * 3) }, away: { team: makeTeam(rng, 'a', used), lineup: mk(seed * 3 + 1) }, seed });
  const w = match.world;
  const pick = m % 3;
  const r = w.round;
  r.teamWins = [LEAGUE_MATCH.roundsToWin - 1, LEAGUE_MATCH.roundsToWin - 1];
  r.deciderPick = [pick, null];
  r.phase = 'roundOver';
  r.phaseUntil = w.tick + 1;
  if (m % 2) match.takeSeat(pick);
  let started = false, rungOut = false;
  const fell = new Set<number>();
  for (let t = 0; t < 60 * 70 && !match.done; t++) {
    match.tick();
    for (const e of w.events) {
      if (e.type === 'fall') fell.add(e.fighter);
      if (e.type === 'ringOut') rungOut = true;
    }
    if (!started && r.ring) {
      started = true;
      const on = w.fighters.filter((f) => !f.benched);
      if (on.length !== 2 || !on.includes(w.fighters[pick])) { bad += 1; console.log('wrong duelists', m, on.map((f) => f.id)); }
      if (r.clash) clashes += 1;
    }
    // Once over the rim there is no way back onto the platform.
    for (const id of fell) {
      const f = w.fighters[id];
      if ((r.phase as string) === 'fight' && f.falling && f.y < -0.5 && Math.hypot(f.pos.x, f.pos.z) < DUEL_RING.radius) { bad += 1; console.log('back on the platform', m, id); fell.delete(id); }
    }
  }
  if (!started) { bad += 1; console.log('no decider', m); }
  if (!match.done) { bad += 1; console.log('decider never ended', m); }
  if (rungOut) ringOuts += 1;
  else if (r.clock > 0) kos += 1;
  else onTime += 1;
}
console.log(`${MATCHES} deciders · ${clashes} element clashes · ${ringOuts} won by ring-out · ${kos} by knockout · ${onTime} on time`);
if (bad || !ringOuts) { console.log('FAIL'); process.exit(1); }
console.log('OK');
