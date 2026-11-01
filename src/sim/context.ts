import type { Fighter, WorldState } from './types';

/** IDs remain stable for a session; dead actors are retained for bodies and ownership. */
export const actor = (world: WorldState, id: number): Fighter => world.fighters[id];
export const hostile = (a: Fighter, b: Fighter): boolean =>
  a.id !== b.id && (a.team ?? a.id) !== (b.team ?? b.id);
export const targets = (world: WorldState, source: Fighter): Fighter[] =>
  world.fighters.filter(f => hostile(source, f) && f.state !== 'down');
