/**
 * Flair: a look that tells a dud from a star at a glance. The worst benders in
 * a league get something silly over their head (flies, a rain cloud, a sock),
 * the best get something grand (a crown, a halo, orbiting orbs).
 *
 * Purely cosmetic: nothing here touches the sim, so career and online play are
 * unaffected. Tiers are relative to the bender's own league, since OVR climbs
 * with every promotion; which item they get comes from a hash of their id, so a
 * bender keeps the same look for as long as they stay in a tier.
 */
import type { ElementId } from '@/data/elements';
import { LEAGUES } from './generate';
import { benderOvr } from './ratings';
import type { Bender, Career } from './types';

export type FlairTier = 'dud' | 'shaky' | 'star' | 'legend';

export const BAD_ITEMS = [
  'flies', 'cloud', 'dizzy', 'dunce', 'bandage', 'pot', 'nest', 'stink',
  'question', 'sock', 'sprout', 'propeller', 'sweat', 'banana', 'battery', 'snail',
] as const;
export const GOOD_ITEMS = [
  'crown', 'halo', 'laurel', 'flamecrown', 'sparkles', 'orbs', 'circlet', 'feather',
  'headband', 'tiara', 'dragon', 'aura', 'mane', 'sparks', 'crescent', 'trophy',
] as const;
export type FlairItem = (typeof BAD_ITEMS)[number] | (typeof GOOD_ITEMS)[number];

/** Colour sets per side; the variant and tint together keep two benders from matching. */
const BAD_TINTS = ['#9aa3ad', '#8b6b4a', '#a8c06a', '#c9a0dc', '#e0a35a', '#7fb0c9'];
const GOOD_TINTS = ['#ff4d6d', '#4dabf7', '#51cf66', '#be4bdb', '#ffd43b', '#f8f9fa'];
const ELEMENT_TINT: Record<ElementId, string> = { fire: '#ff6a3d', water: '#3fb6ff', earth: '#8fd35a', air: '#ffe08a' };

export interface Flair {
  tier: FlairTier;
  item: FlairItem;
  /** 0..3: count, size or colourway, depending on the item. */
  variant: number;
  tint: string;
  /** The bender's element colour, for items that glow in it. */
  element: string;
  /** 1 for shaky/star, 2 for dud/legend: more flies, a taller crown. */
  level: 1 | 2;
  /** A per-bender phase offset, so two looks never move in step. */
  phase: number;
}

export const TIER_INFO: Record<FlairTier, { icon: string; name: string; text: string }> = {
  dud: { icon: '🪰', name: 'Dud', text: 'One of the weakest benders in this league. Train them up and the flies will clear off.' },
  shaky: { icon: '😬', name: 'Shaky', text: 'Below the league average. A little training and that look goes away.' },
  star: { icon: '⭐', name: 'Star', text: 'One of the best benders in this league.' },
  legend: { icon: '👑', name: 'Legend', text: 'The very top of this league. Everyone knows the name.' },
};

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return h >>> 0;
};

// Each league's OVRs, sorted, plus which league every rostered bender plays in.
let pools: number[][] = [];
let homeTier = 0;
const leagueOf = new Map<string, number>();
const lastTier = new Map<string, FlairTier | null>();
let careerSeen: Career | null = null;

/** Where an OVR sits in a sorted pool, 0 (worst) to 1 (best); ties share a rank. */
const percentile = (pool: number[], o: number): number => {
  let below = 0; let equal = 0;
  for (const v of pool) { if (v < o) below++; else if (v === o) equal++; }
  return pool.length ? (below + equal / 2) / pool.length : 0.5;
};

/** No career loaded (exhibitions, online): guess the league from the nearest tier base. */
const fallbackPct = (o: number): number => {
  let best: { base: number; spread: number } = LEAGUES[0];
  for (const l of LEAGUES) if (Math.abs(o - l.base) < Math.abs(o - best.base)) best = l;
  return Math.max(0, Math.min(1, (o - (best.base - 9)) / 18));
};

const tierFromPct = (p: number): FlairTier | null =>
  p >= 0.95 ? 'legend' : p >= 0.82 ? 'star' : p < 0.12 ? 'dud' : p < 0.25 ? 'shaky' : null;

/** The bender's tier right now, or null for the middle of the pack. */
export const flairTier = (b: Bender, standalone = false): FlairTier | null => {
  const o = benderOvr(b);
  const t = leagueOf.get(b.id) ?? homeTier;
  const pool = pools[t];
  return tierFromPct(pool?.length && !standalone ? percentile(pool, o) : fallbackPct(o));
};

/**
 * Rebuild the league pools from the career. Returns the benders who just moved
 * into a better tier since the last refresh of the same career (for the toast).
 */
export const refreshFlair = (c: Career): string[] => {
  pools = c.tiers.map((ids) => ids.flatMap((id) => c.teams[id]?.roster ?? []).map((bid) => c.benders[bid]).filter(Boolean).map(benderOvr).sort((a, b) => a - b));
  homeTier = c.tier;
  leagueOf.clear();
  c.tiers.forEach((ids, t) => ids.forEach((id) => c.teams[id]?.roster.forEach((bid) => leagueOf.set(bid, t))));
  const fresh = careerSeen !== c;
  careerSeen = c;
  const rank = (t: FlairTier | null | undefined) => (t === 'legend' ? 3 : t === 'star' ? 2 : t === 'shaky' ? -1 : t === 'dud' ? -2 : 0);
  const risen: string[] = [];
  for (const b of Object.values(c.benders)) {
    const now = flairTier(b);
    const before = lastTier.get(b.id);
    if (!fresh && before !== undefined && rank(now) > rank(before) && rank(now) >= 2) risen.push(b.id);
    lastTier.set(b.id, now);
  }
  return risen;
};

/** The look itself, or null for a mid-table bender. */
/** standalone ignores the loaded career (online matches, where every player must see the same looks). */
export const flairOf = (b: Bender, standalone = false): Flair | null => {
  const tier = flairTier(b, standalone);
  if (!tier) return null;
  const good = tier === 'star' || tier === 'legend';
  const h = hash(`${b.id}:${good ? 'good' : 'bad'}`);
  const items = good ? GOOD_ITEMS : BAD_ITEMS;
  const tints = good ? GOOD_TINTS : BAD_TINTS;
  return {
    tier,
    item: items[h % items.length],
    variant: (h >>> 5) % 4,
    tint: tints[(h >>> 9) % tints.length],
    element: ELEMENT_TINT[b.element],
    level: tier === 'dud' || tier === 'legend' ? 2 : 1,
    phase: ((h >>> 13) % 1000) / 1000,
  };
};

/** Items drawn in the bender's element colour rather than their tint. */
export const ELEMENT_ITEMS: ReadonlySet<FlairItem> = new Set(['flamecrown', 'orbs', 'aura', 'sparks']);

/** Two benders "share a look" when every visible part matches. */
export const flairKey = (f: Flair): string => `${f.item}:${f.variant}:${ELEMENT_ITEMS.has(f.item) ? f.element : f.tint}:${f.level}`;
