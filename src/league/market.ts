/**
 * The transfer market. Benders who leave a club — released, walked out, or
 * cut by an AI club — land in a free-agent pool anyone can sign for wages
 * alone. In the off-season AI clubs trim, sign and buy to rebuild; during the
 * mid-season window they bid for the player's in-form benders, and the
 * manager can sell, refuse or hold out for more.
 */
import { random } from '@/sim/rng';
import { aiTarget, display, leagueLevel, LINEUP, news, playerTeam, ROSTER_MAX, type Reward } from './career';
import { addLedger } from './club';
import { depart, signContract, wageDemand } from './contracts';
import { LEAGUES, makeBender } from './generate';
import { benderOvr } from './ratings';
import { tg } from './traits';
import { STAT_IDS, type Bender, type Bid, type Career, type Team } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const rand = (c: Career): number => random(c.rng);
const pick = <T,>(c: Career, list: readonly T[]): T => list[Math.floor(rand(c) * list.length)];

/** The pool keeps this many; the rest drift out of bending for good. */
const POOL_MAX = 24;
/** Weeks of the season when rival clubs bid. */
export const WINDOW = { from: 4, to: 6 } as const;
/** A bid stays on the table this many weeks. */
const BID_WEEKS = 2;
const BIDS_MAX = 3;
/** AI squads carry this many benders after the off-season. */
const AI_SQUAD = 4;

export const ensureMarket = (c: Career): void => {
  c.freeAgents = (c.freeAgents ?? []).filter((id) => c.benders[id] && !onAnyRoster(c, id));
  c.bids = (c.bids ?? []).filter((b) => c.benders[b.bender] && c.teams[b.team]);
};

const onAnyRoster = (c: Career, id: string): boolean => Object.values(c.teams).some((t) => t.roster.includes(id));

/** Puts a bender on the market. */
export const addFreeAgent = (c: Career, id: string): void => {
  c.freeAgents ??= [];
  if (!c.freeAgents.includes(id)) c.freeAgents.push(id);
};

export const freeAgents = (c: Career): Bender[] =>
  (c.freeAgents ?? []).map((id) => c.benders[id]).filter(Boolean).sort((a, b) => benderOvr(b) - benderOvr(a));

/** A free agent's signing-on bonus: a few weeks of their wage up front. */
export const signingBonus = (c: Career, b: Bender): number => wageDemand(c, b) * 3;

/**
 * Ambition: a free agent will not drop more than this far below their own
 * level. Stars cut by Grand Arena clubs want a Grand Arena club, not the
 * Mudpit — the player has to climb to them.
 */
export const AMBITION = 10;
/** Weeks of wages the club must be able to show on top of the bonus. */
const WAGE_RESERVE = 4;

/** Why the player cannot sign this free agent right now, or null if they can. */
export const signBlock = (c: Career, b: Bender): string | null => {
  if (playerTeam(c).roster.length >= ROSTER_MAX) return `Roster full (${ROSTER_MAX}). Release someone first.`;
  const level = leagueLevel(c.tier);
  if (benderOvr(b) > level + AMBITION) return `${display(b)} won't play in the ${LEAGUES[c.tier].short}. Win promotion first.`;
  const bonus = signingBonus(c, b);
  const need = bonus + wageDemand(c, b) * WAGE_RESERVE;
  if (c.money < need) return `Needs ${need}: the bonus plus ${WAGE_RESERVE} weeks' wages in the bank.`;
  return null;
};

export const signFreeAgent = (c: Career, id: string): string | null => {
  const b = c.benders[id];
  const team = playerTeam(c);
  if (!b || !(c.freeAgents ?? []).includes(id)) return 'They already signed elsewhere.';
  const blocked = signBlock(c, b);
  if (blocked) return blocked;
  const bonus = signingBonus(c, b);
  c.money -= bonus;
  addLedger(c, 'Transfers', -bonus);
  b.salary = wageDemand(c, b);
  c.freeAgents = c.freeAgents!.filter((x) => x !== id);
  team.roster.push(id);
  signContract(c, b);
  b.morale = clamp(Math.max(b.morale, 60), 5, 100);
  news(c, `${team.name} pick up free agent ${b.name} on ${b.salary} a week.`, 'good', 'transfer', `${display(b).toUpperCase()} SIGNS`);
  return null;
};

/** What a bender is worth to a rival club. */
export const valuation = (c: Career, b: Bender): number => {
  const ovr = benderOvr(b);
  const k = b.career;
  const recent = (k.log ?? []).slice(0, 4);
  const form = recent.length ? recent.reduce((s, l) => s + l.rating, 0) / recent.length : 6;
  const age = b.age <= 22 ? 1.25 : b.age >= 31 ? 0.6 : 1;
  const years = b.contract ? 0.85 + Math.min(3, b.contract.years) * 0.1 : 1;
  const raw = (40 + Math.pow(ovr / 10, 2.3) * 9 + Math.max(0, b.potential - ovr) * 3) * (1 + c.tier * 0.6);
  return Math.round(raw * age * years * (0.8 + Math.max(0, form - 5) * 0.12));
};

// ------------------------------------------------------------------ bids --

const bidId = (c: Career): string => `bid${c.nextId++}`;

export const openBids = (c: Career): Bid[] => (c.bids ?? []).filter((b) => playerTeam(c).roster.includes(b.bender));

export const windowOpen = (c: Career): boolean => c.phase === 'season' && c.week >= WINDOW.from && c.week <= WINDOW.to;

/** Rival clubs that could afford and use this bender: same tier or above. */
const suitors = (c: Career, b: Bender): Team[] => {
  const ovr = benderOvr(b);
  const out: Team[] = [];
  c.tiers.forEach((ids, tier) => {
    if (tier < c.tier) return;
    if (aiTarget(c, tier) < ovr - 12) return;
    for (const id of ids) if (id !== c.playerTeam) out.push(c.teams[id]);
  });
  return out;
};

const makeBid = (c: Career, b: Bender, rewards?: Reward[]): Bid | null => {
  const teams = suitors(c, b).filter((t) => !(c.bids ?? []).some((x) => x.team === t.id));
  if (!teams.length) return null;
  const team = pick(c, teams);
  const bid: Bid = { id: bidId(c), team: team.id, bender: b.id, fee: Math.round(valuation(c, b) * (0.85 + rand(c) * 0.35)), season: c.season, week: c.week };
  (c.bids ??= []).push(bid);
  news(c, `${team.name} have tabled a ${bid.fee}-coin offer for ${b.name}.`, 'neutral', 'transfer', `${team.mascot.toUpperCase()} WANT ${display(b).toUpperCase()}`);
  rewards?.push({ kind: 'news', label: `${team.name} bid ${bid.fee} for ${display(b)}`, bender: b.id, good: true });
  return bid;
};

/**
 * Weekly: inside the window, in-form benders draw bids. Bids that sat too
 * long lapse. Called from advanceWeek.
 */
export const marketWeek = (c: Career, rewards: Reward[]): void => {
  ensureMarket(c);
  for (const bid of [...c.bids!]) {
    if (bid.season === c.season && c.week - bid.week < BID_WEEKS) continue;
    lapse(c, bid);
  }
  if (!windowOpen(c) || openBids(c).length >= BIDS_MAX) return;
  const roster = playerTeam(c).roster.map((id) => c.benders[id]);
  if (roster.length <= LINEUP) return;
  for (const b of roster) {
    if (openBids(c).some((x) => x.bender === b.id)) continue;
    const recent = (b.career.log ?? []).slice(0, 3);
    if (recent.length < 2 && !b.request) continue;
    const form = recent.length ? recent.reduce((s, l) => s + l.rating, 0) / recent.length : 6;
    // A transfer request puts them in the shop window.
    const chance = (form >= 7.5 ? 0.45 : form >= 6.5 ? 0.22 : 0.04) + (b.request ? 0.5 : 0);
    if (rand(c) < chance) makeBid(c, b, rewards);
    if (openBids(c).length >= BIDS_MAX) break;
  }
};

/** At the end of a season the big clubs come shopping for the stars. */
export const offseasonBids = (c: Career): void => {
  ensureMarket(c);
  c.bids = [];
  const roster = playerTeam(c).roster.map((id) => c.benders[id]).filter((b) => !b.retiring && (b.contract?.years ?? 0) > 0);
  const stars = roster.filter((b) => b.request || (b.career.rated && (b.career.ratingSum ?? 0) / b.career.rated! >= 6.4))
    .sort((a, b) => benderOvr(b) - benderOvr(a)).slice(0, 2);
  for (const b of stars) if (rand(c) < 0.55) makeBid(c, b);
};

const lapse = (c: Career, bid: Bid): void => {
  c.bids = (c.bids ?? []).filter((x) => x.id !== bid.id);
};

export const acceptBid = (c: Career, id: string): string | null => {
  const bid = (c.bids ?? []).find((x) => x.id === id);
  if (!bid) return 'That offer is gone.';
  const b = c.benders[bid.bender];
  const buyer = c.teams[bid.team];
  if (playerTeam(c).roster.length <= LINEUP) return 'You need at least three benders. Sign a replacement first.';
  c.bids = c.bids!.filter((x) => x.bender !== bid.bender);
  depart(c, b, 'sold');
  c.renewals = (c.renewals ?? []).filter((r) => r.bender !== b.id);
  buyer.roster.push(b.id);
  buyer.roster.sort((x, y) => benderOvr(c.benders[y]) - benderOvr(c.benders[x]));
  b.morale = clamp(b.morale + 10, 5, 100);
  c.money += bid.fee;
  addLedger(c, 'Transfers', bid.fee);
  news(c, `${b.name} joins ${buyer.name} for ${bid.fee} coins. The club shop has already discounted the jerseys.`, 'neutral', 'transfer', `${display(b).toUpperCase()} SOLD`);
  while (buyer.roster.length > ROSTER_MAX - 1) releaseFrom(c, buyer, weakest(c, buyer));
  return null;
};

/** Turning a bid down. Ambitious (unhumble) benders take it personally. */
export const rejectBid = (c: Career, id: string): string => {
  const bid = (c.bids ?? []).find((x) => x.id === id);
  if (!bid) return 'That offer is gone.';
  c.bids = c.bids!.filter((x) => x.id !== id);
  const b = c.benders[bid.bender];
  const hurt = (tg(b, 'humble') < 0 ? 6 * -tg(b, 'humble') : 0) + (b.request ? 10 : 0);
  if (hurt) {
    b.morale = clamp(b.morale - hurt, 5, 100);
    news(c, `${b.name} wanted that move to ${c.teams[bid.team].name}. Sources say they are sulking by the koi pond.`, 'bad', 'gossip');
    return `Offer refused. ${display(b)} is upset (−${hurt} mood).`;
  }
  return `Offer refused. ${display(b)} shrugs and gets back to training.`;
};

export type HaggleResult = { kind: 'raised' | 'withdrawn'; fee: number; text: string };

/** Asking for more: once they may go up; push again and they walk. */
export const haggleBid = (c: Career, id: string): HaggleResult => {
  const bid = (c.bids ?? []).find((x) => x.id === id);
  if (!bid) return { kind: 'withdrawn', fee: 0, text: 'That offer is gone.' };
  const team = c.teams[bid.team];
  if (!bid.raised && rand(c) < 0.65) {
    bid.fee = Math.round(bid.fee * (1.12 + rand(c) * 0.13));
    bid.raised = true;
    return { kind: 'raised', fee: bid.fee, text: `${team.name} raise their offer to ${bid.fee}. Final offer, they say.` };
  }
  c.bids = c.bids!.filter((x) => x.id !== id);
  news(c, `${team.name} walk away from talks over ${c.benders[bid.bender].name}.`, 'neutral', 'transfer');
  return { kind: 'withdrawn', fee: bid.fee, text: `${team.name} withdrew their offer.` };
};

// ------------------------------------------------------ AI off-season --

const weakest = (c: Career, team: Team): Bender =>
  team.roster.map((id) => c.benders[id]).sort((a, b) => benderOvr(a) - benderOvr(b) || b.age - a.age)[0];

const releaseFrom = (c: Career, team: Team, b: Bender): void => {
  team.roster = team.roster.filter((id) => id !== b.id);
  addFreeAgent(c, b.id);
};

type Move = { text: string; headline?: string; tier: number };

/**
 * The AI clubs' off-season, run once per season before contracts close:
 * veterans retire, squads cut their weakest, a few clubs buy a star from a
 * league below, and everyone fills up from the free-agent pool (or the
 * academies when the pool has nothing good enough). Training drift toward
 * the tier's target keeps the leagues balanced.
 */
export const aiMarket = (c: Career): void => {
  ensureMarket(c);
  const moves: Move[] = [];
  const ai = c.tiers.map((ids, tier) => ids.filter((id) => id !== c.playerTeam).map((id) => ({ team: c.teams[id], tier })));
  const all = ai.flat();

  // Retirements and cuts.
  for (const { team, tier } of all) {
    for (const b of team.roster.map((id) => c.benders[id])) {
      if (b.age >= 34 && rand(c) < 0.7) team.roster = team.roster.filter((id) => id !== b.id);
    }
    if (team.roster.length >= AI_SQUAD && rand(c) < 0.45) {
      const b = weakest(c, team);
      releaseFrom(c, team, b);
      if (tier === c.tier) moves.push({ text: `${team.name} release ${b.name}.`, tier });
    }
  }

  // A handful of big moves up the ladder.
  for (const { team, tier } of all) {
    if (tier === 0 || rand(c) > 0.18) continue;
    const below = ai[tier - 1].filter((x) => x.team.roster.length > LINEUP);
    if (!below.length) continue;
    const seller = pick(c, below).team;
    const star = seller.roster.map((id) => c.benders[id]).sort((a, b) => benderOvr(b) - benderOvr(a))[0];
    if (!star || star.age > 30) continue;
    const fee = valuation(c, star);
    seller.roster = seller.roster.filter((id) => id !== star.id);
    team.roster.push(star.id);
    if (team.roster.length > AI_SQUAD + 1) releaseFrom(c, team, weakest(c, team));
    if (tier === c.tier || tier - 1 === c.tier) {
      moves.push({ text: `${team.name} sign ${star.name} from ${seller.name} for ${fee} coins.`, headline: `${star.name.toUpperCase()} MOVES UP`, tier });
    }
  }

  // Fill from the pool: each club takes the best free agent it can use.
  const shuffled = [...all].sort(() => rand(c) - 0.5);
  for (const { team, tier } of shuffled) {
    const target = aiTarget(c, tier);
    while (team.roster.length < AI_SQUAD) {
      const fa = freeAgents(c).find((b) => b.age < 33 && Math.abs(benderOvr(b) - target) <= 7 && rand(c) < 0.7);
      if (fa) {
        c.freeAgents = c.freeAgents!.filter((id) => id !== fa.id);
        team.roster.push(fa.id);
        if (tier === c.tier) moves.push({ text: `${team.name} pick up free agent ${fa.name}.`, tier });
      } else {
        const b = makeBender(c.rng, `b${c.nextId++}`, { base: target + (rand(c) - 0.5) * 8, spread: 6 });
        c.benders[b.id] = b;
        team.roster.push(b.id);
      }
    }
  }

  // Training camp: the old drift, lighter now that rosters really change.
  for (const { team, tier } of all) {
    const target = aiTarget(c, tier) + (rand(c) - 0.5) * 8;
    for (const id of team.roster) {
      const b = c.benders[id];
      const drift = (target - benderOvr(b)) * 0.4;
      for (const s of STAT_IDS) b.stats[s] = clamp(Math.round(b.stats[s] + drift + (rand(c) - 0.5) * 4), 3, 97);
    }
    team.roster.sort((a, b) => benderOvr(c.benders[b]) - benderOvr(c.benders[a]));
  }

  // The pool: veterans retire, and only the best few stay on the market.
  c.freeAgents = freeAgents(c).filter((b) => b.age < 34).slice(0, POOL_MAX).map((b) => b.id);
  // A few unknowns turn up looking for a club, near the player's level.
  for (let k = 0; k < 3; k++) {
    const b = makeBender(c.rng, `b${c.nextId++}`, { base: LEAGUES[c.tier].base - 4 + rand(c) * 10, spread: 7, age: 19 + Math.floor(rand(c) * 12) });
    c.benders[b.id] = b;
    addFreeAgent(c, b.id);
  }

  const mine = moves.filter((m) => m.tier === c.tier || m.headline);
  if (mine.length) {
    news(c, `Off-season market: ${moves.length} move${moves.length > 1 ? 's' : ''} around the ${LEAGUES[c.tier].short}. ${mine.slice(0, 3).map((m) => m.text).join(' ')}`, 'neutral', 'transfer', 'TRANSFER ROUNDUP');
    for (const m of mine.filter((x) => x.headline).slice(0, 2)) news(c, m.text, 'neutral', 'transfer', m.headline);
  }
};

/**
 * Forgets benders nobody can reach any more: not on a roster, not on the
 * market, not in the Hall of Fame. Keeps saves from growing every season.
 */
export const pruneBenders = (c: Career): void => {
  const keep = new Set<string>([...(c.freeAgents ?? []), ...(c.legends ?? []).map((l) => l.id)]);
  for (const t of Object.values(c.teams)) for (const id of t.roster) keep.add(id);
  for (const f of [...c.fixtures, ...(c.playoff?.semis ?? []), ...(c.playoff?.final ? [c.playoff.final] : [])]) if (f.result?.mvp) keep.add(f.result.mvp);
  for (const b of c.bids ?? []) keep.add(b.bender);
  for (const id of Object.keys(c.benders)) if (!keep.has(id)) delete c.benders[id];
};
