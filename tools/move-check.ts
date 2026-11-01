/**
 * Arena move balance. For each pool alternative, one side's bender of that
 * element carries it while the other side carries the slot staple; everything
 * else is equal. Reports the alternative's win rate (both seats) and its
 * ring-outs and damage per cast, next to the staple's.
 *
 *   npx tsx tools/move-check.ts [moveId ...]
 */
import { ARENA_POOL, type AbilitySlot, type ElementId } from '../src/data/elements';
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { TICK_RATE } from '../src/sim/types';

const want = process.argv.slice(2);
const SEEDS = 24;

const play = (seed: number, element: ElementId, slot: AbilitySlot, alt: string, altSide: 0 | 1) => {
  const used = new Set<string>();
  const rng = createRng(seed);
  const elements: ElementId[] = element === 'air' ? ['air', 'fire', 'water'] : [element, ...(['fire', 'water', 'earth'] as const).filter((e) => e !== element)];
  const lineup = (s: number) => {
    const r = createRng(s);
    return elements.map((e, i) => { const b = makeBender(r, `m${s}-${i}`, { element: e, base: 55, spread: 0 }); b.quirks = []; return b; });
  };
  const home = { team: makeTeam(rng, 'h', used), lineup: lineup(seed * 7 + 1) };
  const away = { team: makeTeam(rng, 'a', used), lineup: lineup(seed * 7 + 1) };
  const match = new LeagueMatch({ home, away, seed });
  const staple = ARENA_POOL[element][slot][0];
  // Same moves everywhere, so the only difference is the move under test.
  for (const f of match.world.fighters) f.loadout = { ...match.world.fighters[f.team === 0 ? f.id : f.id - 3].loadout };
  for (const f of match.world.fighters) if (f.element === element) f.loadout[slot] = f.team === altSide ? alt : staple;
  const stat = { altOuts: 0, stapleOuts: 0, altCasts: 0, altDmg: 0, stapleCasts: 0, stapleDmg: 0 };
  let last: Record<number, string> = {};
  let ticks = 0;
  while (!match.done && ticks < TICK_RATE * 600) {
    match.tick(); ticks++;
    for (const e of match.world.events) {
      if (e.type === 'cast') {
        last[e.fighter] = e.ability;
        if (e.ability === alt) stat.altCasts++;
        if (e.ability === staple) stat.stapleCasts++;
      }
      if (e.type === 'hit' && e.by !== undefined) {
        const ab = last[e.by];
        if (ab === alt) stat.altDmg += e.damage;
        if (ab === staple) stat.stapleDmg += e.damage;
      }
      if (e.type === 'ringOut') {
        const side = match.world.fighters[e.fighter].team;
        if (side === altSide) stat.stapleOuts++; else stat.altOuts++;
      }
    }
  }
  return { win: match.winner === altSide, ...stat };
};

for (const element of Object.keys(ARENA_POOL) as ElementId[]) {
  for (const slot of Object.keys(ARENA_POOL[element]) as AbilitySlot[]) {
    const pool = ARENA_POOL[element][slot];
    for (const alt of pool.slice(1)) {
      if (want.length && !want.includes(alt)) continue;
      let wins = 0, n = 0, aO = 0, sO = 0, aC = 0, aD = 0, sC = 0, sD = 0;
      for (let s = 1; s <= SEEDS; s++) for (const side of [0, 1] as const) {
        const r = play(s, element, slot, alt, side);
        n++; if (r.win) wins++;
        aO += r.altOuts; sO += r.stapleOuts; aC += r.altCasts; aD += r.altDmg; sC += r.stapleCasts; sD += r.stapleDmg;
      }
      console.log(`${element.padEnd(5)} ${slot.padEnd(9)} ${alt.padEnd(14)} vs ${pool[0].padEnd(13)} win ${(wins / n * 100).toFixed(0).padStart(3)}%  outs ${aO}:${sO}  dmg/cast ${(aD / Math.max(1, aC)).toFixed(1)} vs ${(sD / Math.max(1, sC)).toFixed(1)}  casts ${aC}:${sC}`);
    }
  }
}
