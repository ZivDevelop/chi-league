/**
 * Builds an online match from the host's seat plan. Every machine runs this on
 * the same MatchStart, so teams, benders and bots come out identical.
 */
import type { Loadout } from '@/data/elements';
import { makeBender, makeTeam } from '@/league/generate';
import { LeagueMatch } from '@/league/match';
import type { Bender, Team } from '@/league/types';
import { createRng } from '@/sim/rng';
import type { WorldState } from '@/sim/types';
import type { MatchStart } from './protocol';

/** Every online bender is rated the same: the fight is between the players, not the dice. */
const LEVEL = 64;

export interface OnlineMatch { match: LeagueMatch; teams: [Team, Team] }

export const buildOnlineMatch = (start: MatchStart): OnlineMatch => {
  const rng = createRng(start.seed);
  const used = new Set<string>();
  const teams: [Team, Team] = [makeTeam(rng, 'net-home', used), makeTeam(rng, 'net-away', used)];
  // Two clubs in the same colours would be hard to tell apart.
  for (let n = 0; n < 20 && teams[1].colors.primary === teams[0].colors.primary; n++) teams[1] = makeTeam(rng, 'net-away', used);
  const lineups: [Bender[], Bender[]] = [[], []];
  const customLoadouts = new Map<string, Loadout>();
  start.seats.forEach((s, seat) => {
    const b = makeBender(rng, `net-${seat}`, { element: s.element, base: LEVEL, spread: 0, age: 24 });
    // No luck of the draw online: quirks and graded traits would hand someone a free edge.
    b.quirks = [];
    b.traits = [];
    if (s.name) { b.name = s.name; b.nickname = s.name; }
    if (s.peer && s.loadout) customLoadouts.set(b.id, s.loadout);
    const team = s.team ?? (seat < 3 ? 0 : 1);
    lineups[team].push(b);
    teams[team].roster.push(b.id);
  });
  const humanSeats = start.seats.flatMap((s, i) => (s.peer ? [i] : []));
  const match = new LeagueMatch({
    home: { team: teams[0], lineup: lineups[0] },
    away: { team: teams[1], lineup: lineups[1] },
    seed: start.seed,
    humanSeats,
    customLoadouts,
  });
  return { match, teams };
};

/** A cheap fingerprint of the sim, compared between machines to catch a desync. */
export const worldHash = (w: WorldState): number => {
  let h = 0x811c9dc5;
  const mix = (n: number) => { h = Math.imul(h ^ (n | 0), 0x01000193) >>> 0; };
  mix(w.tick);
  mix(w.rng.seed);
  mix(w.projectiles.length);
  for (const f of w.fighters) {
    mix(Math.round(f.pos.x * 1000));
    mix(Math.round(f.pos.z * 1000));
    mix(Math.round(f.hp * 100));
    mix(Math.round(f.chi * 100));
  }
  return h;
};
