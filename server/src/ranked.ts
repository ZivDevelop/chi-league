/**
 * Settling a finished match: the record, and for ranked play the hidden
 * rating (Glicko-2), visible rank and RR, placements and leaver penalties.
 * Only the server's own MatchSummary ever reaches here.
 */
import { PLACEMENT_GAMES, applyRr, placementFrom, rrChange, rrScale } from '@/net/ranks';
import type { MatchResult, PlayerResult, ProfileView } from '@/net/protocol';
import type { Store, UserRow } from './db';
import type { MatchSummary } from './game';
import { BOT_RATING, teamOpponent, update } from './glicko';

export interface Settled {
  matchId: number;
  result: MatchResult;
  /** Per account: its own line (with RR) and its profile after the match. */
  perUser: Map<number, { seat: number; profile: ProfileView }>;
}

const peakOf = (u: Pick<UserRow, 'level' | 'rr' | 'peak_level' | 'peak_rr'>): { peak_level: number; peak_rr: number } =>
  u.level > u.peak_level || (u.level === u.peak_level && u.rr > u.peak_rr) ? { peak_level: u.level, peak_rr: u.rr } : { peak_level: u.peak_level, peak_rr: u.peak_rr };

export const settle = (store: Store, s: MatchSummary, cooldownMs: number): Settled => {
  const humans = s.seats.filter((x) => x.user !== null).length;
  const ranked = s.mode === 'ranked';
  const scale = rrScale(humans);
  const lines: PlayerResult[] = s.seats.map((x) => ({
    seat: x.seat, name: x.name, team: x.team, human: x.user !== null,
    damage: x.damage, knockouts: x.knockouts, clutchWins: x.clutchWins, left: x.left,
  }));
  const perUser = new Map<number, { seat: number; profile: ProfileView }>();
  let matchId = 0;

  store.db.transaction(() => {
    matchId = store.recordMatch({ mode: s.mode, started: s.started, winner: s.winner, seed: s.start.seed, humans, ticks: s.ticks, hash: s.hash, score: s.score });
    // Everyone is rated against the ratings as they stood before this match.
    const before = new Map<number, UserRow>();
    for (const x of s.seats) if (x.user !== null) { const u = store.user(x.user); if (u) before.set(x.user, u); }
    const topDamage = [0, 1].map((t) => Math.max(0, ...s.seats.filter((x) => x.team === t).map((x) => x.damage)));

    for (const x of s.seats) {
      const u = x.user !== null ? before.get(x.user) : undefined;
      const won = s.winner !== null && x.team === s.winner;
      let rrDelta: number | null = null;
      let mmrAfter: number | null = null;
      if (u && ranked) {
        // Leaving is a loss for the leaver, whatever the team went on to do.
        const score = x.left ? 0 : s.winner === null ? 0.5 : won ? 1 : 0;
        const enemies = s.seats.filter((o) => o.team !== x.team).map((o) => (o.user !== null && before.get(o.user)) || BOT_RATING);
        const r = update({ mmr: u.mmr, rd: u.rd, vol: u.vol }, [teamOpponent(enemies, score)]);
        // A match with bots in it moves the hidden rating less too.
        const mmr = u.mmr + (r.mmr - u.mmr) * scale;
        mmrAfter = mmr;
        const next = { ...u, mmr, rd: r.rd, vol: r.vol, wins: u.wins + (score === 1 ? 1 : 0), losses: u.losses + (score === 0 ? 1 : 0) };
        const line = lines[x.seat];
        if (u.placements < PLACEMENT_GAMES) {
          next.placements = u.placements + 1;
          if (next.placements >= PLACEMENT_GAMES) Object.assign(next, placementFrom(mmr));
          line.placementsLeft = Math.max(0, PLACEMENT_GAMES - next.placements);
        } else {
          rrDelta = rrChange({ score, mmr, level: u.level, rr: u.rr, humans, topDamage: x.damage > 0 && x.damage >= topDamage[x.team], clutchWins: x.clutchWins, left: x.left });
          Object.assign(next, applyRr(u.level, u.rr, rrDelta));
          line.rrDelta = rrDelta;
          line.placementsLeft = 0;
        }
        if (next.placements >= PLACEMENT_GAMES) Object.assign(next, peakOf(next));
        store.saveStanding(next);
      }
      if (u && x.left && s.mode !== 'custom') store.setCooldown(u.id, Date.now() + cooldownMs);
      if (u && x.snaps >= 20) store.flag(u.id, matchId, 'aim-snap', `${x.snaps} aim snaps past 2.6 rad in one tick`);
      if (u && x.rejected >= 30) store.flag(u.id, matchId, 'invalid-input', `${x.rejected} refused messages`);
      if (u && x.afk) store.flag(u.id, matchId, 'afk', 'benched for idle input');
      store.recordPlayer({
        match: matchId, seat: x.seat, user: x.user, team: x.team, element: x.element, won, left: x.left,
        rrDelta, mmrBefore: u && ranked ? u.mmr : null, mmrAfter, damage: x.damage, knockouts: x.knockouts, clutchWins: x.clutchWins,
      });
    }
    for (const x of s.seats) {
      if (x.user === null) continue;
      const u = store.user(x.user);
      if (!u) continue;
      const profile = store.profile(u);
      if (ranked) lines[x.seat].rankAfter = profile.rank;
      perUser.set(x.user, { seat: x.seat, profile });
    }
  })();

  const result: MatchResult = { matchId, mode: s.mode, winner: s.winner, score: s.score, players: lines };
  if (ranked) result.rrScale = scale;
  return { matchId, result, perUser };
};

/** One player's copy of the result: their own RR line, nobody else's. */
export const resultFor = (r: MatchResult, seat: number): MatchResult => ({
  ...r,
  players: r.players.map((p) => (p.seat === seat ? p : { ...p, rrDelta: undefined, rankAfter: undefined, placementsLeft: undefined })),
});
