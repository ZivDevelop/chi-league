/**
 * How often bot ultimates connect. Plays seeded league matches and reports,
 * per ultimate, casts and the share that hit at least one enemy.
 *
 *   npx tsx tools/ult-check.ts [matches]
 */
import { abilityOf, type ElementId } from '../src/data/elements';
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { TICK_RATE } from '../src/sim/types';

const MATCHES = Number(process.argv[2] ?? 16);
const ELEMENTS: ElementId[] = ['fire', 'water', 'earth', 'air'];
const stats = new Map<string, { casts: number; landed: number; targets: number }>();

for (let seed = 1; seed <= MATCHES; seed++) {
  const rng = createRng(seed);
  const used = new Set<string>();
  const lineup = (s: number) => {
    const r = createRng(s);
    return [0, 1, 2].map((i) => makeBender(r, `u${s}-${i}`, { element: ELEMENTS[(s + i) % 4], base: 60, spread: 8 }));
  };
  const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: lineup(seed * 3) }, away: { team: makeTeam(rng, 'a', used), lineup: lineup(seed * 3 + 1) }, seed });
  const open = new Map<number, { id: string; hit: Set<number>; until: number }>();
  const close = (f: number) => {
    const o = open.get(f);
    if (!o) return;
    const s = stats.get(o.id) ?? { casts: 0, landed: 0, targets: 0 };
    s.casts++; if (o.hit.size) s.landed++; s.targets += o.hit.size;
    stats.set(o.id, s);
    open.delete(f);
  };
  let t = 0;
  while (!match.done && t < TICK_RATE * 600) {
    match.tick(); t++;
    const w = match.world;
    for (const [f, o] of open) if (w.tick > o.until) close(f);
    for (const e of w.events) {
      if (e.type === 'release' && e.ability === abilityOf(w.fighters[e.fighter], 'ultimate').id) {
        close(e.fighter);
        open.set(e.fighter, { id: e.ability, hit: new Set(), until: w.tick + TICK_RATE * 2.5 });
      }
      if (e.type === 'hit' && e.by !== undefined && open.has(e.by) && e.damage >= 1.5) open.get(e.by)!.hit.add(e.target);
    }
  }
  for (const f of [...open.keys()]) close(f);
}

let casts = 0, landed = 0;
for (const [id, s] of [...stats].sort()) {
  casts += s.casts; landed += s.landed;
  console.log(`${id.padEnd(16)} casts ${String(s.casts).padStart(3)}  landed ${(100 * s.landed / s.casts).toFixed(0).padStart(3)}%  targets/cast ${(s.targets / s.casts).toFixed(2)}`);
}
console.log(`ALL              casts ${casts}  landed ${(100 * landed / Math.max(1, casts)).toFixed(0)}%`);
