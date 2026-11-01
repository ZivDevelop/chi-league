/**
 * Last Stands: how often each level fires, and how often it wins the round.
 *
 *   npx tsx tools/stand-check.ts [matches]
 */
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { TICK_RATE } from '../src/sim/types';

const MATCHES = Number(process.argv[2] ?? 60);
const res = { 1: { n: 0, won: 0, kos: 0, secs: 0, clock: 0 }, 2: { n: 0, won: 0, kos: 0, secs: 0, clock: 0 } } as Record<number, { n: number; won: number; kos: number; secs: number; clock: number }>;
let rounds = 0; let extended = 0;
for (let m = 0; m < MATCHES; m++) {
  const seed = 900 + m;
  const rng = createRng(seed);
  const used = new Set<string>();
  const mk = (s: number) => { const g = createRng(s); return [0, 1, 2].map((i) => makeBender(g, `c${s}-${i}`, { base: 60, spread: 8 })); };
  const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: mk(seed * 3) }, away: { team: makeTeam(rng, 'a', used), lineup: mk(seed * 3 + 1) }, seed });
  let seen = 0; let open: { seat: number; level: number; team: number; tick: number; downs: number }[] = [];
  let t = 0;
  while (!match.done && t < TICK_RATE * 900) {
    match.tick(); t++;
    const w = match.world;
    while (seen < match.lastStands.length) {
      const s = match.lastStands[seen++];
      if (s.kind !== 'start') { if (s.kind === 'extend') extended++; continue; }
      const team = w.fighters[s.seat].team ?? 0;
      open = open.filter((o) => o.seat !== s.seat);
      open.push({ seat: s.seat, level: s.level, team, tick: w.tick, downs: w.fighters.filter((f) => (f.team ?? 0) !== team && (f.state === 'down' || f.falling)).length });
    }
    for (const e of w.events) if (e.type === 'roundEnd') {
      rounds++;
      for (const o of open) {
        const r = res[o.level]; r.n++;
        if (e.winner === o.team) { r.won++; if (w.fighters.some((f) => (f.team ?? 0) !== o.team && !f.benched && f.state !== 'down' && !f.falling)) r.clock++; }
        r.kos += w.fighters.filter((f) => (f.team ?? 0) !== o.team && !f.benched && (f.state === 'down' || f.falling)).length - o.downs;
        r.secs += (w.tick - o.tick) / TICK_RATE;
      }
      open = [];
    }
  }
}
console.log('rounds', rounds);
for (const lv of [1, 2]) { const r = res[lv]; console.log(`level ${lv} (1v${lv + 1}): ${r.n} stands, won ${r.won} (${r.n ? (100 * r.won / r.n).toFixed(0) : 0}%), KOs/stand ${(r.kos / (r.n || 1)).toFixed(2)}, lasted ${(r.secs / (r.n || 1)).toFixed(1)}s, wins on the clock ${r.clock}`); }
console.log('knockouts that extended a surge', extended);
