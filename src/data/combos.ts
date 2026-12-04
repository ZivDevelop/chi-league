/**
 * TEAM COMBOS: setup -> call -> payoff.
 *
 * A setup move leaves a MARK on the foe it hits (frozen, pinned, airborne,
 * scorched, drenched). The bender who marked them may CALL the combo: that
 * opens a short window in which a teammate's hit on the marked foe is boosted
 * and, for the right element pairing, sets off a reaction.
 *
 * Only a called mark pays. An uncalled mark still slows or freezes, but gives
 * nobody a bonus: the ping is the teamwork, and it costs chi and a cooldown so
 * it cannot be held down.
 */
import type { ElementId } from './elements';

export type MarkKind = 'frozen' | 'pinned' | 'airborne' | 'scorched' | 'drenched';

/** A mark a move applies on a clean hit. See StatusSpec.mark. */
export interface MarkSpec {
  kind: MarkKind;
  seconds: number;
  /**
   * A LOCK takes control away (frozen: cannot act; pinned: cannot move). Locks
   * respect lock immunity, so a target cannot be chain-locked.
   */
  lock?: boolean;
  /**
   * The caster must keep it up: they shuffle at COMBO.holdMoveScale while it
   * lasts, and casting anything, being staggered or taking a hard hit breaks it.
   */
  hold?: boolean;
}

export const COMBO = {
  /** Chi a call costs. */
  callChi: 10,
  /** Seconds before the same bender may call again. */
  callCooldown: 4,
  /** Seconds a call keeps the window open (shorter if the mark ends first). */
  window: 1.5,
  /** After any lock ends, the target cannot be locked again for this long. */
  lockImmunity: 3,
  /** Locks last this much less once a round is down to its clutch one-on-one. */
  clutchLockScale: 0.6,
  /** Projectile hit radius against a called target, for the caller's teammates. */
  aimRadius: 1.4,
  /** Radians per second a teammate's shot turns toward a called target. */
  homing: 1.6,
  /** A holding caster's movement multiplier. */
  holdMoveScale: 0.25,
  /** Post-scale damage on a holding caster that breaks their hold. */
  holdBreakDamage: 7,
  /** A hit at least this heavy (raw damage) counts as heavy for Crush. */
  heavyDamage: 12,
  heavyPoise: 16,
  /** Derived marks: how long the ambient marks last. */
  drenchedSeconds: 2.5,
  airborneSeconds: 1.1,
  scorchedMinSeconds: 2,
} as const;

export type ReactionId = 'combo' | 'steamBurst' | 'shatter' | 'skyStrike' | 'wildfire' | 'scald' | 'undertow' | 'crush';

export interface Reaction {
  id: ReactionId;
  name: string;
  /** Damage multiplier on the paying hit. */
  mult: number;
  /** Poise damage multiplier. */
  poise: number;
  /** Knockback multiplier. Negative pulls the target toward the attacker. */
  knockback: number;
  /** The mark is used up by the reaction (the ice bursts, the stone breaks). */
  endsMark?: boolean;
  /** Empties the target's poise: a guaranteed stagger. */
  poiseBreak?: boolean;
  /** Downward spike, units/sec, on an airborne target. */
  spike?: number;
  /** Seconds of burn applied to the target. */
  burn?: number;
  /** Burn spreads to the target's teammates within this radius. */
  spread?: number;
}

export const REACTIONS: Record<ReactionId, Reaction> = {
  combo: { id: 'combo', name: 'Combo', mult: 1.5, poise: 1.5, knockback: 1.15 },
  steamBurst: { id: 'steamBurst', name: 'Steam Burst', mult: 1.9, poise: 1.8, knockback: 1.3, endsMark: true },
  shatter: { id: 'shatter', name: 'Shatter', mult: 1.6, poise: 2, knockback: 1.7, endsMark: true, poiseBreak: true },
  skyStrike: { id: 'skyStrike', name: 'Sky Strike', mult: 1.6, poise: 1.6, knockback: 1.5, spike: 16 },
  wildfire: { id: 'wildfire', name: 'Wildfire', mult: 1.5, poise: 1.5, knockback: 1.15, burn: 2.5, spread: 4.5 },
  scald: { id: 'scald', name: 'Scald', mult: 1.7, poise: 1.5, knockback: 1.15, burn: 2, endsMark: true },
  undertow: { id: 'undertow', name: 'Undertow', mult: 1.5, poise: 1.5, knockback: -0.9, endsMark: true },
  crush: { id: 'crush', name: 'Crush', mult: 1.75, poise: 2, knockback: 1.2, endsMark: true, poiseBreak: true },
};

/** Which reaction a teammate's hit sets off on a called mark. */
export const reactionFor = (mark: MarkKind, element: ElementId, heavy: boolean): ReactionId => {
  if (mark === 'frozen' && element === 'fire') return 'steamBurst';
  if (mark === 'frozen' && element === 'earth') return 'shatter';
  if (mark === 'airborne' && (element === 'air' || element === 'fire')) return 'skyStrike';
  if (mark === 'scorched' && element === 'air') return 'wildfire';
  if (mark === 'drenched' && element === 'fire') return 'scald';
  if (mark === 'drenched' && element === 'water') return 'undertow';
  if (mark === 'pinned' && heavy) return 'crush';
  return 'combo';
};

/** Which mark is the best follow-up for a given element (bots read this). */
export const favouredMark = (element: ElementId): MarkKind[] => {
  switch (element) {
    case 'fire': return ['frozen', 'airborne', 'drenched'];
    case 'earth': return ['frozen', 'pinned'];
    case 'air': return ['airborne', 'scorched'];
    case 'water': return ['drenched'];
  }
};
