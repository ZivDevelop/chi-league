/**
 * Contracts and the end of a career. Every bender on the player's club plays
 * on a deal of a few seasons at a fixed wage. When it runs out they come to
 * the table in the off-season with a demand — shaped by how good they are,
 * how they played, how happy they are and how humble — and the manager can
 * pay, haggle or let them walk. Veterans eventually announce a final season
 * and retire; anyone who made their mark goes into the Hall of Fame.
 */
import { random } from '@/sim/rng';
import { display, LINEUP, news, playerTeam } from './career';
import { LEAGUES, makeBender } from './generate';
import { benderOvr } from './ratings';
import { tg } from './traits';
import type { Bender, Career, Legend, Renewal } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const rand = (c: Career): number => random(c.rng);

/** Matches (or MVPs) a departing bender needs to make the Hall of Fame. */
export const LEGEND_MATCHES = 20;
const LEGEND_MVPS = 5;
/** Benders this old start thinking about retirement; at the cap they always do. */
const RETIRE_FROM = 32;
const RETIRE_CAP = 37;
/** Offers they will hear before walking out. */
const PATIENCE = 3;

/** Stable 0..1 from a string, so old saves get the same contracts every load. */
const unit = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
};

/** How many seasons a bender wants to commit for: the young want security, veterans one year at a time. */
export const preferredYears = (b: Bender): number => (b.age <= 23 ? 3 : b.age <= 29 ? 2 : 1);

/** The going rate for a bender's talent alone, before mood and form. */
export const baseWage = (b: Bender): number =>
  Math.max(4, Math.round((6 + Math.pow(benderOvr(b) / 10, 2.1) * 1.4) * (1 - 0.08 * tg(b, 'humble'))));

/** What they ask for at the table, for a deal of `years` seasons. */
export const wageDemand = (c: Career, b: Bender, years = preferredYears(b)): number => {
  const k = b.career;
  const form = k.rated ? (k.ratingSum ?? 0) / k.rated : 6;
  const mood = b.morale < 35 ? 1.2 : b.morale > 75 ? 0.92 : 1;
  const played = form >= 7.5 ? 1.15 : form >= 6.5 ? 1.05 : form < 5 ? 0.9 : 1;
  const age = b.age >= 31 ? 0.85 : 1;
  const tier = 1 + c.tier * 0.1;
  // Every season off their preference costs a little more.
  const fit = 1 + Math.abs(years - preferredYears(b)) * 0.06;
  return Math.max(4, Math.round(baseWage(b) * mood * played * age * tier * fit));
};

const ensureContract = (c: Career, b: Bender): void => {
  if (b.contract) return;
  b.contract = { years: 1 + Math.floor(unit(`${b.id}:contract`) * 3), wage: b.salary };
  b.joined ??= c.season;
};

/** Gives every bender on the player's club a contract; for saves made before contracts. */
export const ensureContracts = (c: Career): void => {
  for (const id of playerTeam(c).roster) ensureContract(c, c.benders[id]);
};

/** A fresh deal for a new signing at their current salary. */
export const signContract = (c: Career, b: Bender, years = preferredYears(b)): void => {
  b.contract = { years, wage: b.salary };
  b.joined = c.season;
  b.retiring = false;
};

export const isLegend = (b: Bender): boolean => b.career.matches >= LEGEND_MATCHES || b.career.mvps >= LEGEND_MVPS;

/** Takes a bender off the club for good, honouring the ones who earned it. */
export const depart = (c: Career, b: Bender, reason: Legend['reason']): void => {
  const team = playerTeam(c);
  team.roster = team.roster.filter((id) => id !== b.id);
  b.contract = undefined;
  b.request = false;
  b.unhappy = 0;
  // Anyone who leaves on their own feet is on the market for the other clubs.
  if (reason === 'left' || reason === 'released') {
    c.freeAgents ??= [];
    if (!c.freeAgents.includes(b.id)) c.freeAgents.push(b.id);
  }
  if (isLegend(b)) {
    c.legends ??= [];
    if (!c.legends.some((l) => l.id === b.id)) c.legends.push({ id: b.id, joined: b.joined, left: c.season, reason });
  }
};

/** Never let departures leave fewer than three: a walk-on trialist fills the gap. */
const fillRoster = (c: Career): void => {
  const team = playerTeam(c);
  while (team.roster.length < LINEUP) {
    const b = makeBender(c.rng, `b${c.nextId++}`, { base: LEAGUES[c.tier].base - 8, spread: 6, age: 17 + Math.floor(rand(c) * 4) });
    c.benders[b.id] = b;
    team.roster.push(b.id);
    signContract(c, b, 1);
    news(c, `${b.name} wandered in from the street asking for a tryout. With the squad this thin, they got one.`, 'funny', 'transfer', 'WALK-ON SIGNS');
  }
};

// ---------------------------------------------------------- end of season --

/**
 * Called once a season is over: retirements go, every contract ticks down a
 * year, and the ones that ran out open talks for the off-season.
 */
export const closeContracts = (c: Career): void => {
  ensureContracts(c);
  const roster = playerTeam(c).roster.map((id) => c.benders[id]);
  for (const b of roster.filter((x) => x.retiring)) {
    depart(c, b, 'retired');
    news(c, `${b.name} takes a final bow after ${b.career.matches} matches. The crowd threw flowers, and only one cabbage.`, 'good', 'club', `${display(b).toUpperCase()} RETIRES`);
  }
  c.renewals = [];
  for (const id of playerTeam(c).roster) {
    const b = c.benders[id];
    b.contract!.years -= 1;
    if (b.contract!.years <= 0) {
      const years = preferredYears(b);
      c.renewals.push({ bender: b.id, ask: wageDemand(c, b, years), years, patience: PATIENCE, status: 'open' });
    }
  }
  if (c.renewals.length) {
    news(c, `${c.renewals.length} contract${c.renewals.length > 1 ? 's are' : ' is'} up. Agents have been spotted near the noodle stand.`, 'neutral', 'transfer', 'CONTRACT TALKS OPEN');
  }
  fillRoster(c);
};

export const openRenewals = (c: Career): Renewal[] => (c.renewals ?? []).filter((r) => r.status === 'open' && playerTeam(c).roster.includes(r.bender));

export type OfferResult = { kind: 'accept' | 'counter' | 'walk' | 'refuse'; ask: number; text: string };

/** Re-asks for a different length of deal. */
export const changeYears = (c: Career, r: Renewal, years: number): void => {
  r.years = clamp(years, 1, 3);
  r.ask = wageDemand(c, c.benders[r.bender], r.years);
};

/**
 * The manager names a wage. Meet the ask and they sign; come close and they
 * meet you partway; lowball them and they lose patience — and a little love.
 */
export const offerContract = (c: Career, r: Renewal, wage: number): OfferResult => {
  const b = c.benders[r.bender];
  if (r.status !== 'open') return { kind: 'refuse', ask: r.ask, text: 'Talks are over.' };
  const close = wage >= r.ask * 0.85;
  // A coin apart: close enough, they take it.
  if (wage >= r.ask || (close && Math.ceil((r.ask + wage) / 2) >= r.ask)) {
    r.status = 'agreed';
    b.contract = { years: r.years, wage };
    b.salary = wage;
    b.morale = clamp(b.morale + (wage > r.ask ? 8 : 4), 5, 100);
    news(c, `${b.name} signs on for ${r.years} more season${r.years > 1 ? 's' : ''} at ${wage} coins a week.`, 'good', 'transfer', `${display(b).toUpperCase()} STAYS`);
    return { kind: 'accept', ask: r.ask, text: `${display(b)} signs! ${r.years} season${r.years > 1 ? 's' : ''} at ${wage}/wk.` };
  }
  r.patience -= close ? 1 : 2;
  if (!close) b.morale = clamp(b.morale - 6, 5, 100);
  if (r.patience <= 0) return walk(c, r);
  if (close) {
    // Meet them partway: the ask comes down toward the offer.
    r.ask = Math.ceil((r.ask + wage) / 2);
    return { kind: 'counter', ask: r.ask, text: `${display(b)} counters at ${r.ask}/wk.` };
  }
  return { kind: 'counter', ask: r.ask, text: `${display(b)} is insulted. Still ${r.ask}/wk — and getting impatient.` };
};

const walk = (c: Career, r: Renewal): OfferResult => {
  const b = c.benders[r.bender];
  r.status = 'walked';
  depart(c, b, 'left');
  news(c, `Talks with ${b.name} collapsed. They packed their bag and left without saying goodbye to the turtle-duck.`, 'bad', 'transfer', `${display(b).toUpperCase()} WALKS OUT`);
  fillRoster(c);
  return { kind: 'walk', ask: r.ask, text: `${display(b)} walked out.` };
};

/** The manager ends the talks: thanks for everything, the door is that way. */
export const letGo = (c: Career, r: Renewal): void => {
  const b = c.benders[r.bender];
  r.status = 'walked';
  depart(c, b, 'released');
  news(c, `${b.name}'s contract will not be renewed. The club thanks them for their service and their towels.`, 'neutral', 'transfer');
  fillRoster(c);
};

// -------------------------------------------------------- new season --

/**
 * Starting the new season: anyone still unsigned leaves (unless the squad
 * would drop below three, in which case they grudgingly take a year at their
 * ask), and the veterans decide whether this will be their last.
 */
export const openSeasonContracts = (c: Career): void => {
  ensureContracts(c);
  for (const r of openRenewals(c)) {
    const b = c.benders[r.bender];
    if (playerTeam(c).roster.length <= LINEUP) {
      r.status = 'agreed';
      b.contract = { years: 1, wage: r.ask };
      b.salary = r.ask;
      news(c, `${b.name} agrees a one-year deal at ${r.ask}/wk. Nobody else was answering the phone.`, 'neutral', 'transfer');
    } else {
      walk(c, r);
    }
  }
  c.renewals = undefined;
  for (const id of playerTeam(c).roster) {
    const b = c.benders[id];
    b.salary = b.contract!.wage;
    b.retiring = false;
    if (b.age < RETIRE_FROM) continue;
    const chance = b.age >= RETIRE_CAP ? 1 : (0.15 + (b.age - RETIRE_FROM) * 0.15) * (b.morale > 70 ? 0.6 : 1) * (b.quirks.includes('veteran') ? 0.5 : 1);
    if (rand(c) < chance) {
      b.retiring = true;
      news(c, `${b.name} announces this will be their final season. Farewell tour tickets are already sold out.`, 'neutral', 'club', `${display(b).toUpperCase()}'S FAREWELL TOUR`);
    }
  }
};

/** Contract status in a word or two, for cards. */
export const contractLabel = (b: Bender): string | null => {
  if (b.retiring) return 'Final season';
  if (!b.contract) return null;
  if (b.contract.years <= 0) return 'Up for renewal';
  return b.contract.years <= 1 ? 'Expiring' : `${b.contract.years} seasons`;
};
