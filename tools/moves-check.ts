/**
 * Do bots get use out of every technique? Equips each learnable move on one
 * side and reports, per move, casts and the share that hit an enemy.
 *
 *   npx tsx tools/moves-check.ts [matches-per-element]
 */
import { ABILITY_SLOTS, ARENA_POOL, MOVE_BOOK, type AbilitySlot, type ElementId } from '../src/data/elements';
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { TICK_RATE } from '../src/sim/types';

const MATCHES = Number(process.argv[2] ?? 4);
const ELEMENTS: ElementId[] = ['fire', 'water', 'earth', 'air'];
const stats = new Map<string, { casts: number; landed: number }>();

for (const el of ELEMENTS) {
  // Each match equips one "round" of the element's learnable-only moves, one per slot.
  const extra = Object.fromEntries(ABILITY_SLOTS.map((s) => [s, MOVE_BOOK[el][s].filter((id) => !ARENA_POOL[el][s].includes(id))])) as Record<AbilitySlot, string[]>;
  const rounds = Math.max(...ABILITY_SLOTS.map((s) => extra[s].length));
  for (let r = 0; r < rounds; r++) for (let m = 0; m < MATCHES; m++) {
    const seed = 1000 + ELEMENTS.indexOf(el) * 100 + r * 10 + m;
    const rng = createRng(seed);
    const used = new Set<string>();
    const mk = (s: number, element?: ElementId) => {
      const g = createRng(s);
      return [0, 1, 2].map((i) => makeBender(g, `u${s}-${i}`, { element: element ?? ELEMENTS[(s + i) % 4], base: 60, spread: 6 }));
    };
    const home = mk(seed * 3, el);
    const moves = Object.fromEntries(ABILITY_SLOTS.map((s) => [s, extra[s][r % Math.max(1, extra[s].length)] ?? MOVE_BOOK[el][s][0]]));
    for (const b of home) { b.learned = Object.values(moves); b.moves = moves as never; }
    const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: home }, away: { team: makeTeam(rng, 'a', used), lineup: mk(seed * 3 + 1) }, seed });
    const open = new Map<number, { id: string; hit: boolean; until: number }>();
    const close = (f: number) => {
      const o = open.get(f); if (!o) return;
      const s = stats.get(o.id) ?? { casts: 0, landed: 0 };
      s.casts++; if (o.hit) s.landed++;
      stats.set(o.id, s); open.delete(f);
    };
    let t = 0;
    while (!match.done && t < TICK_RATE * 600) {
      match.tick(); t++;
      const w = match.world;
      for (const [f, o] of open) if (w.tick > o.until) close(f);
      for (const e of w.events) {
        if (e.type === 'release' && e.fighter < 3 && Object.values(moves).includes(e.ability)) {
          close(e.fighter);
          open.set(e.fighter, { id: e.ability, hit: false, until: w.tick + TICK_RATE * 4.5 });
        }
        if (e.type === 'hit' && e.by !== undefined && open.has(e.by) && e.damage >= 0.5) open.get(e.by)!.hit = true;
      }
    }
    for (const f of [...open.keys()]) close(f);
  }
}

for (const el of ELEMENTS) for (const slot of ABILITY_SLOTS) for (const id of MOVE_BOOK[el][slot]) {
  if (ARENA_POOL[el][slot].includes(id)) continue;
  const s = stats.get(id) ?? { casts: 0, landed: 0 };
  console.log(`${el.padEnd(6)} ${slot.padEnd(9)} ${id.padEnd(20)} casts ${String(s.casts).padStart(4)}  landed ${s.casts ? (100 * s.landed / s.casts).toFixed(0).padStart(3) : '  -'}%`);
}
