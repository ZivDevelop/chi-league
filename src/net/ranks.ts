/**
 * The ranked ladder: visible ranks, RR and how a match moves them. Shared by
 * the server (which does the maths) and the client (which shows the badges).
 *
 * Rename the tiers here: TIERS is the one table every screen reads.
 */
import type { RankView } from './protocol';

/** Placeholder names until the ladder gets its real ones. Bottom first. */
export const TIERS: readonly { name: string; color: string; icon: string }[] = [
  { name: 'Tier 1', color: '#8d7b6a', icon: '🪨' },
  { name: 'Tier 2', color: '#a8b3bd', icon: '🌫️' },
  { name: 'Tier 3', color: '#d6a740', icon: '🔥' },
  { name: 'Tier 4', color: '#4fb3a9', icon: '🌊' },
  { name: 'Tier 5', color: '#5b8de8', icon: '🌀' },
  { name: 'Tier 6', color: '#a46be0', icon: '⚡' },
  { name: 'Tier 7', color: '#e0566b', icon: '🐉' },
];
export const TOP_500 = { name: 'Top 500', color: '#ffe27a', icon: '👑', size: 500 } as const;
export const DIVISIONS = 3;
/** The highest level: Tier 7, division 3. RR keeps climbing past 100 there. */
export const MAX_LEVEL = TIERS.length * DIVISIONS - 1;
export const PLACEMENT_GAMES = 5;
/** Placements never put anyone above this level (Tier 5, division 3), however hot the streak. */
export const PLACEMENT_CAP = 14;

export const RR = {
  /** A win against an even match, before anything else. */
  base: 20,
  /** How far the gap between hidden MMR and visible rank may bend a result either way. */
  convergeMax: 8,
  /** MMR points per RR point of convergence. */
  convergePer: 40,
  /** Top damage on your side. */
  performance: 2,
  /** Each clutch 1v1 won, up to `clutchMax`. */
  clutch: 2,
  clutchMax: 4,
  /** Extra loss for leaving or going AFK, never scaled down. */
  leaver: 15,
  /** RR scale with 1 human in the match (5 bots). Rises linearly to 1 with 6 humans. */
  minScale: 0.25,
} as const;

const ROMAN = ['I', 'II', 'III'];

export const tierOfLevel = (level: number): number => Math.floor(Math.max(0, Math.min(MAX_LEVEL, level)) / DIVISIONS);

/** "Tier 3 II", "Top 500 #12", or "Unranked" during placements. */
export const rankLabel = (r: RankView): string => {
  if (r.placementsLeft > 0) return 'Unranked';
  if (r.top500) return `${TOP_500.name} #${r.top500}`;
  const t = tierOfLevel(r.level);
  return `${TIERS[t].name} ${ROMAN[r.level % DIVISIONS]}`;
};

export const rankColor = (r: RankView): string =>
  r.placementsLeft > 0 ? '#777' : r.top500 ? TOP_500.color : TIERS[tierOfLevel(r.level)].color;
export const rankIcon = (r: RankView): string =>
  r.placementsLeft > 0 ? '❔' : r.top500 ? TOP_500.icon : TIERS[tierOfLevel(r.level)].icon;

/** How much of a full RR change a match with `humans` human players is worth. */
export const rrScale = (humans: number): number => {
  const h = Math.max(1, Math.min(6, humans));
  return RR.minScale + ((1 - RR.minScale) * (h - 1)) / 5;
};

/** The MMR a visible rank stands for: the ladder spans 1000 to 2050. */
export const levelMmr = (level: number, rr: number): number => 1000 + (level + Math.min(rr, 100) / 100) * 50;

/** Where five placement games put a player, from their hidden rating. */
export const placementFrom = (mmr: number): { level: number; rr: number } => {
  const x = Math.max(0, (mmr - 1000) / 50);
  const level = Math.min(PLACEMENT_CAP, Math.floor(x));
  const rr = level === PLACEMENT_CAP && x >= PLACEMENT_CAP + 1 ? 50 : Math.min(99, Math.round((x - level) * 100));
  return { level, rr };
};

export interface RrInput {
  /** 1 win, 0 loss, 0.5 draw. */
  score: number;
  /** Hidden rating after this match. */
  mmr: number;
  level: number;
  rr: number;
  humans: number;
  topDamage: boolean;
  clutchWins: number;
  left: boolean;
}

/**
 * The RR a ranked match is worth: the result, pulled toward where the hidden
 * rating says the player belongs, plus a small performance and clutch bonus,
 * scaled by how many humans played. Leaving costs extra and never gains.
 */
export const rrChange = (i: RrInput): number => {
  const gap = i.mmr - levelMmr(i.level, i.rr);
  const converge = Math.max(-RR.convergeMax, Math.min(RR.convergeMax, gap / RR.convergePer));
  let raw: number;
  if (i.score >= 1) raw = RR.base + converge;
  else if (i.score <= 0) raw = -RR.base + converge;
  else raw = converge / 2;
  if (i.topDamage) raw += RR.performance;
  raw += Math.min(RR.clutchMax, i.clutchWins * RR.clutch);
  let delta = Math.round(raw * rrScale(i.humans));
  if (i.score >= 1 && !i.left) delta = Math.max(1, delta);
  if (i.left) delta = Math.min(0, delta) - RR.leaver;
  return delta;
};

/** Apply an RR change, promoting past 100 and demoting below 0. RR is uncapped at the top level. */
export const applyRr = (level: number, rr: number, delta: number): { level: number; rr: number } => {
  let l = level;
  let r = rr + delta;
  while (r >= 100 && l < MAX_LEVEL) { r -= 100; l += 1; }
  while (r < 0) {
    if (l === 0) { r = 0; break; }
    l -= 1;
    r += 100;
  }
  return { level: l, rr: r };
};
