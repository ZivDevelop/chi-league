/**
 * Career <-> match glue: builds a LeagueMatch for a fixture and turns a
 * finished match into the MatchReport the career records.
 */
import { lineupOf, type MatchReport } from './career';
import { bondEdge, lineupBond } from './squad';
import { LeagueMatch } from './match';
import type { PlayDifficulty } from '@/ai/tiers';
import type { Career, Fixture } from './types';
import { AVATAR } from '@/data/avatar';

/** Avatar State arrives mid-season one for a new career, for both sides at once; after that it is always on. */
export const avatarUnlocked = (c: Career): boolean =>
  !c.flags.onboarding || c.season > 1 || c.phase !== 'season' || c.week >= AVATAR.unlockWeek;

export const fixtureSeed = (c: Career, f: Fixture): number =>
  (c.seed * 7919 + c.season * 104729 + f.week * 131 + f.home.length * 17 + f.away.charCodeAt(f.away.length - 1)) >>> 0;

export const buildMatch = (c: Career, f: Fixture, humanSeat?: number, difficulty?: PlayDifficulty): LeagueMatch => {
  const home = c.teams[f.home];
  const away = c.teams[f.away];
  const side = (team: typeof home) => {
    const lineup = lineupOf(c, team);
    return { team, lineup, bond: team.isPlayer ? bondEdge(lineupBond(c, lineup)) : 0 };
  };
  return new LeagueMatch({
    home: side(home),
    away: side(away),
    seed: fixtureSeed(c, f),
    playoffs: c.phase === 'playoffs',
    humanSeat,
    difficulty,
    avatar: avatarUnlocked(c),
  });
};

export const reportOf = (m: LeagueMatch, played: MatchReport['played']): MatchReport => {
  const wins = m.world.round.teamWins ?? [0, 0];
  const winner = m.winner === 1 ? 'away' : 'home';
  return {
    homeRounds: wins[0],
    awayRounds: wins[1],
    winner,
    mvp: m.mvp(),
    box: [...m.box, ...m.benched].map((b) => ({ bender: b.bender, damage: Math.round(b.damage), taken: Math.round(b.taken), knockouts: b.knockouts, pushes: b.pushes, parries: b.parries, ringOuts: b.ringOuts, stands: b.stands, avatars: b.avatars })),
    played,
    highlights: m.highlights().map((h) => h.text),
  };
};

/** Instant result: the full deterministic sim, headless. */
export const simFixture = (c: Career, f: Fixture): { match: LeagueMatch; report: MatchReport } => {
  const match = buildMatch(c, f);
  match.simulate();
  return { match, report: reportOf(match, 'sim') };
};
