/**
 * Difficulty is expressed as human limitations, never as stat cheating.
 *
 * A bot that takes reduced damage or has infinite chi is detectable within a
 * round and resented for the rest of the match. A bot that reacts slower and
 * aims looser feels like a worse player, which is the point.
 */

import { random, type RngState } from '@/sim/rng';

export type Difficulty = 'practice' | 'rookie' | 'beginner' | 'apprentice' | 'novice' | 'adept' | 'master';
export const DIFFICULTIES: Difficulty[] = ['practice', 'rookie', 'beginner', 'apprentice', 'novice', 'adept', 'master'];

export interface BotTier {
  label: string;
  /** Deliberate opening after each attack on the easier tiers. */
  attackPauseTicks: number;
  /** Ticks between decisions — the bot's reaction time. */
  reactionTicks: number;
  /** Aim error half-angle, radians. */
  aimError: number;
  /** Chance to react to a dodgeable incoming projectile, 0..1. */
  dodgeSkill: number;
  /** Bias toward closing distance, 0..1. */
  aggression: number;
  /** How well it leads a moving target, 0..1 (1 = perfect prediction). */
  leadAccuracy: number;
  /** Chance per opportunity to punish a committed opponent with the ultimate. */
  ultDiscipline: number;
}

/**
 * A PERSONALITY is orthogonal to difficulty. Difficulty is how WELL the bot
 * executes (reaction, aim, lead); personality is WHAT it chooses to do with that
 * skill — the range it wants, how much it mixes up, whether it baits. Two Adept
 * bots with different personalities should read as two different players, which
 * is the direct answer to "the opponent is always the same".
 *
 * None of these fields touch a stat the fighter has (hp, chi, damage) — they
 * only steer decisions, so a personality can never feel like the bot cheating.
 */
export interface Personality {
  label: string;
  /** Multiplier on the kit's home range: <1 crowds in, >1 hangs back. */
  rangeBias: number;
  /** Added to the tier's aggression (result clamped 0..1). */
  aggressionBias: number;
  /** 0..1 — how much it jitters its range band and varies attack timing. */
  mixup: number;
  /** 0..1 — chance to bait: fake an approach or hold a shot to draw a whiff. */
  feintChance: number;
  /** 0..1 — how sharply it reads and punishes a repeated opponent pattern. */
  adapt: number;
  /** 0..1 — tendency to answer a read with a timed guard rather than a dodge. */
  guardTendency: number;
  /**
   * Who it picks a fight with when the coach leaves targeting to it: `edge`
   * hunts whoever is closest to falling off, `protect` goes after whoever is
   * pressuring its weakest teammate. Unset keeps the lane pick.
   */
  hunt?: 'edge' | 'protect';
  /** How sure the spam read must be before it guards (default 0.5). Lower = parries sooner. */
  readThreshold?: number;
  /** Added to the tier's chance of finding the edge save on a fall. */
  clutchBonus?: number;
}

export const PERSONALITIES: Record<string, Personality> = {
  // The all-rounder: the old behaviour, roughly, plus the new adaptation.
  balanced: {
    label: 'Balanced',
    rangeBias: 1.0,
    aggressionBias: 0.0,
    mixup: 0.4,
    feintChance: 0.16,
    adapt: 0.5,
    guardTendency: 0.4,
  },
  // Crowds the pocket and never lets up. Punishes a passive player hard.
  rushdown: {
    label: 'Rushdown',
    rangeBias: 0.6,
    aggressionBias: 0.22,
    mixup: 0.3,
    feintChance: 0.12,
    adapt: 0.45,
    guardTendency: 0.28,
  },
  // Lives at the edge of the deck and makes you come to it.
  zoner: {
    label: 'Zoner',
    rangeBias: 1.3,
    aggressionBias: -0.18,
    mixup: 0.5,
    feintChance: 0.12,
    adapt: 0.5,
    guardTendency: 0.52,
  },
  // Feints, varies its range every few beats, and reads habits the hardest.
  trickster: {
    label: 'Trickster',
    rangeBias: 0.95,
    aggressionBias: 0.06,
    mixup: 0.78,
    feintChance: 0.42,
    adapt: 0.68,
    guardTendency: 0.5,
  },
  // Waits for you to swing, then parries and punishes. Rarely attacks first.
  counter: {
    label: 'Counter-puncher',
    rangeBias: 0.85,
    aggressionBias: -0.12,
    mixup: 0.35,
    feintChance: 0.3,
    adapt: 0.85,
    guardTendency: 0.8,
    readThreshold: 0.3,
  },
  // All in, all the time. Walks through fire to get close; hardly ever guards.
  brawler: {
    label: 'Brawler',
    rangeBias: 0.5,
    aggressionBias: 0.32,
    mixup: 0.2,
    feintChance: 0.05,
    adapt: 0.3,
    guardTendency: 0.12,
    clutchBonus: 0.04,
  },
  // Picks out whoever is nearest the drop and keeps shoving them toward it.
  hunter: {
    label: 'Edge Hunter',
    rangeBias: 0.8,
    aggressionBias: 0.12,
    mixup: 0.45,
    feintChance: 0.14,
    adapt: 0.5,
    guardTendency: 0.35,
    hunt: 'edge',
  },
  // Plays for the team: goes after whoever is beating up the weakest teammate.
  anchor: {
    label: 'Anchor',
    rangeBias: 1.05,
    aggressionBias: -0.04,
    mixup: 0.35,
    feintChance: 0.12,
    adapt: 0.6,
    guardTendency: 0.55,
    hunt: 'protect',
    clutchBonus: 0.1,
  },
};

/** The deterministic fallback — used by the balance harness, which rolls no persona. */
export const DEFAULT_PERSONALITY = PERSONALITIES.balanced;

/** Picks a personality from a seeded stream. */
export const rollPersonality = (rng: RngState): Personality => {
  const keys = Object.keys(PERSONALITIES);
  return PERSONALITIES[keys[Math.floor(random(rng) * keys.length)]];
};

export const TIERS: Record<Difficulty, BotTier> = {
  practice: {label:'Practice', reactionTicks:60, aimError:0.55, dodgeSkill:0, aggression:0.08, leadAccuracy:0, ultDiscipline:0, attackPauseTicks:150},
  rookie: {label:'Rookie', reactionTicks:45, aimError:0.38, dodgeSkill:0.04, aggression:0.15, leadAccuracy:0.03, ultDiscipline:0.02, attackPauseTicks:100},
  beginner: {label:'Beginner', reactionTicks:34, aimError:0.27, dodgeSkill:0.1, aggression:0.23, leadAccuracy:0.08, ultDiscipline:0.06, attackPauseTicks:65},
  apprentice: {label:'Apprentice', reactionTicks:25, aimError:0.19, dodgeSkill:0.17, aggression:0.31, leadAccuracy:0.15, ultDiscipline:0.12, attackPauseTicks:35},
  novice: {
    label: 'Novice',
    attackPauseTicks: 0,
    reactionTicks: 18, // ~300ms
    aimError: 0.13,
    dodgeSkill: 0.25,
    aggression: 0.4,
    leadAccuracy: 0.25,
    ultDiscipline: 0.2,
  },
  adept: {
    label: 'Adept',
    attackPauseTicks: 0,
    reactionTicks: 11, // ~180ms
    aimError: 0.06,
    dodgeSkill: 0.6,
    aggression: 0.62,
    leadAccuracy: 0.7,
    ultDiscipline: 0.55,
  },
  master: {
    label: 'Master',
    attackPauseTicks: 0,
    reactionTicks: 6, // ~100ms
    aimError: 0.022,
    dodgeSkill: 0.88,
    aggression: 0.78,
    leadAccuracy: 0.95,
    ultDiscipline: 0.85,
  },
};

/**
 * The player's Play-mode difficulty, applied only to the bots on the other
 * team. Like the tiers above it changes reactions and aim, never stats.
 */
export type PlayDifficulty = 'story' | 'normal' | 'hard';

export const adjustTier = (tier: BotTier, d: PlayDifficulty): BotTier => {
  if (d === 'normal') return tier;
  const k = d === 'story' ? 1 : -1;
  return {
    ...tier,
    reactionTicks: Math.round(tier.reactionTicks * (1 + 0.45 * k)),
    aimError: tier.aimError * (1 + 0.6 * k),
    dodgeSkill: Math.min(1, tier.dodgeSkill * (1 - 0.4 * k)),
    leadAccuracy: Math.min(1, tier.leadAccuracy * (1 - 0.35 * k)),
    ultDiscipline: Math.min(1, tier.ultDiscipline * (1 - 0.35 * k)),
    attackPauseTicks: Math.max(0, tier.attackPauseTicks + 30 * k),
  };
};

/**
 * A side's skill as one of seven player-facing names, from the tier whose
 * reaction time is closest. The number stays hidden; the name tells the
 * player how dangerous a side is.
 */
export const SKILL_NAMES = ['Pushover', 'Rookie', 'Scrappy', 'Solid', 'Skilled', 'Elite', 'Master'] as const;
export const skillName = (reactionTicks: number): string => {
  let best = 0;
  DIFFICULTIES.forEach((d, i) => { if (Math.abs(TIERS[d].reactionTicks - reactionTicks) < Math.abs(TIERS[DIFFICULTIES[best]].reactionTicks - reactionTicks)) best = i; });
  return SKILL_NAMES[best];
};
