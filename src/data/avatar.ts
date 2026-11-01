/**
 * AVATAR STATE. Every number the surge runs on, in one place.
 *
 * The state is earned, not bought: a Spirit meter fills from fighting (and
 * fills faster when your side is losing), and a full meter lets a bender go
 * Avatar once per match. While it lasts they bend all four elements, one after
 * another, and four different elements in a row unlock the Four Nations combo.
 *
 * The balance rule is that versatility is the power. Raw stats barely move;
 * what the bender gains is four kits' worth of moves and cooldowns. What they
 * risk is a levitating body that flies further when hit, and a broken cycle if
 * they are rung out mid-state. See data/elements.ts for the combo itself.
 */
import type { ElementId } from './elements';

export const AVATAR = {
  enabled: true,
  /** Spirit meter: the bar is 100, and it carries between rounds like the ultimate. */
  maxSpirit: 100,
  spirit: {
    /** Per point of damage dealt. */
    perDamage: 0.08,
    /** Pushed back across a zone line. */
    zonePush: 5,
    /** A teammate went over the edge. */
    teammateOut: 8,
    /** Your side lost the round. */
    roundLost: 20,
  },
  /** Seconds the state lasts, and the windup before it does anything. */
  seconds: 10,
  entrySeconds: 0.9,
  /** The entry burst: a shove, never a ring-out. No damage. */
  burst: { radius: 4, knockback: 6, edgeGap: 2.5 },
  /** While in the state. Power barely moves on purpose: the four kits are the real gain. */
  power: 1.1,
  resist: 0.8,
  chiRegen: 1.5,
  /** A levitating body is lighter: it takes more knockback. */
  knockbackTaken: 1.05,
  /** After the state (or the combo): a short comedown. */
  exhausted: { seconds: 4, chiRegen: 0.6, power: 0.92 },
  /** Rung out while in the state: the cycle breaks, and the bender plays the rest of the match spent. */
  broken: { power: 0.9, speed: 0.93, resist: 1.08 },
  /** A Four Nations stopped before its first stage hands back this much ultimate. */
  comboRefund: 50,
  /** Career: the week of season one it switches on (from season two it always is). */
  unlockWeek: 6,
};

/** The order the element cycle turns through. */
export const AVATAR_CYCLE: ElementId[] = ['fire', 'air', 'water', 'earth'];

/** The element after this one in the cycle. */
export const nextStance = (e: ElementId): ElementId =>
  AVATAR_CYCLE[(AVATAR_CYCLE.indexOf(e) + 1) % AVATAR_CYCLE.length];

/** Harmony bit for each element; all four lit is 0b1111. */
export const HARMONY_BIT: Record<ElementId, number> = { fire: 1, air: 2, water: 4, earth: 8 };
export const HARMONY_FULL = 0b1111;
