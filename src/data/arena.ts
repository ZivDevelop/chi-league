/**
 * Arena and match constants. Combat-shared fighter tuning lives here too, so
 * every element is measured against the same baseline.
 */

/**
 * The playable deck: a RECTANGULAR ring, not a disc.
 *
 * The two fighters spawn facing each other down the long (Z) axis, so length is
 * the axis of approach and width is the axis you strafe along. That asymmetry
 * is the point of the shape — retreating buys you a lot of room, circling buys
 * you very little, and the short edges are always close enough to threaten.
 *
 * Sized a little larger than the old 19-unit disc (1232 sq units against 1134)
 * because every number in elements.ts was tuned against that much room. A
 * first pass at 22x38 looked right and played terribly: the bots circle-strafe
 * at a home range of 7-13u, a 22-wide deck pinned them against the side rails
 * permanently, and the harness came back with 2.5s rounds and every mirror at
 * 36%. Width is not decoration here — it is the space the whole AI policy
 * needs in order to exist.
 */
export const ARENA = {
  /**
   * Half-extent along Z — the axis the two fighters face along, and now the
   * ONLY lethal one.
   *
   * Reshaped from 22x14 to 19x16 when the side rails became bouncy. The deck
   * keeps almost exactly its old area (1216 sq units against 1232, which every
   * number in elements.ts is tuned against), but it redistributes it: the two
   * edges that can still kill you are 3u closer, and the axis you strafe along
   * — now completely safe — is 2u wider. Without this the arena lost half its
   * lethal boundary and rounds ran ~20s instead of ~13s, because a round that
   * used to end at the rim now had to be finished by health.
   */
  // League deck: 34x24 (zones 5.7 deep, so the back zone still reads past the
  // edge band). The 38x32 duel-era deck left 3v3 teams too far apart
  // to ever trade, and long walks made matches drag.
  halfLength: 17,
  /** Half-extent along X — the strafing axis, and the roped one. */
  halfWidth: 12,
  /**
   * How far in from any edge the warning band starts. Ring-out is only lethal
   * past the edge itself; this band is the tell that you are running out of
   * deck, and the bots refuse to dodge into it.
   */
  edgeMargin: 2.7,
  /** Distance from centre each fighter starts at, facing the other. */
  spawnDistance: 9,
} as const;

/**
 * The decider's duel platform: the centre circle of the deck rises `lift`
 * metres and becomes the whole arena. Its edge (`radius`) is lethal all the way
 * round — whoever is knocked off it is rung out and loses the decider.
 */
export const DUEL_RING = {
  radius: ARENA.halfWidth - 2,
  lift: 1.6,
  /**
   * The decider is fought hand to hand. Every bolt, beam and stream dies this
   * far out from the caster, so nothing lands from across the platform: you
   * have to close in and strike.
   */
  reach: 2.6,
} as const;

/**
 * THE TWO BOUNDARIES ARE NOT THE SAME BOUNDARY.
 *
 * The long sides carry rope rails and are SAFE: they throw you back onto the
 * deck. Only the short ends — the ground behind each fighter, the axis they
 * approach along — drop away.
 *
 * That asymmetry is what makes knockback readable. Every shove now has a
 * meaning attached to its direction: sideways is a reposition (and a rail slam
 * if it is hard enough), down the long axis is a threat to the round. Before
 * this, being nudged off a side rail you were strafing along killed you for
 * reasons that had nothing to do with the fight in front of you.
 */
export const RAIL = {
  /** Fraction of the impact speed the ropes give back. Above ~0.9 it pinballs. */
  restitution: 0.62,
  /**
   * Hit the ropes faster than this and you are hurt by it. This is what turns
   * "shove them sideways" from a whiff into a play — and it is load-bearing for
   * pacing, not just flavour: making the rails safe removed half the arena's
   * lethal boundary, and with it every round that used to end at the rim. The
   * slam is where that pressure went. Knockback still converts into rounds, it
   * just converts into damage now instead of into an instant loss.
   */
  // 12, not 15: above 15 the only things that could slam were ultimates and a
  // dash into the ropes. A shove has to be able to do it, or the rail is
  // scenery that happens to bounce.
  slamSpeed: 10.5,
  /** Poise dealt by a slam, scaled by how far over the threshold you were. */
  slamPoise: 26,
  /**
   * HP dealt by a slam at the threshold, rising to ~3x that for a full-speed
   * blast into the ropes. Credited to whoever last hit you, so a ring-out
   * substitute stays a thing you DID rather than a thing that happened.
   */
  slamDamage: 6,
} as const;

/** Distance to the nearest rope rail (the X axis). Positive inside. */
export const distanceToRail = (x: number): number => ARENA.halfWidth - Math.abs(x);

/**
 * Distance to the nearest LETHAL edge — the short ends, along Z. This is the
 * one the ring-out, the edge warning and every AI safety check care about.
 */
export const distanceToDrop = (z: number): number => ARENA.halfLength - Math.abs(z);

/**
 * Shortest distance to any edge of the deck, lethal or not. Used for culling
 * things that have left the playfield (projectiles), never for scoring.
 */
export const distanceToEdge = (x: number, z: number): number =>
  Math.min(distanceToRail(x), distanceToDrop(z));

/**
 * How far below the deck a fighter must drop before the ring-out is called.
 *
 * Going over the edge is not the loss — LANDING is. Crossing the rim puts you
 * into a real fall with your momentum intact, and roughly a second later the
 * round is scored. That second is the whole point: it is the beat where the
 * shove that sent you out actually reads as having sent you out.
 */
export const FALL_DEPTH = 11;

export const MATCH = {
  roundsToWin: 2,
  /** Seconds per round before it times out and the higher-HP fighter wins. */
  roundSeconds: 99,
  introSeconds: 1.5,
  roundOverSeconds: 2.2,
} as const;

export const FIGHTER = {
  coyoteSeconds: 0.1,
  airDashSeconds: 0.18,
  airDashSpeed: 22.2,
  heavyLandingSpeed: 15,
  maxHp: 100,
  maxChi: 100,
  maxUlt: 100,
  maxPoise: 40,

  radius: 0.55,
  /** Hurtbox height. A fighter occupies y .. y + height. */
  height: 1.85,

  /** Ground movement. */
  moveSpeed: 8.5,
  acceleration: 80,
  friction: 48,
  /**
   * Backpedalling is slower, so closing distance is a real commitment. Held near
   * the original 0.72 ON PURPOSE: raising it let a fast zoner (Gale) simply walk
   * backwards out of a melee controller (Tide) forever, re-opening a 77/23
   * blowout. A faster forward stride is the mobility win; a fast retreat is not.
   */
  backpedalScale: 0.75,
  strafeScale: 0.95,

  /**
   * Jump. Quick lift and landing, while remaining a commitment: you trade ground
   * control and dodge access for the chance to clear a low projectile.
   *
   * Measured apex is ~1.83u at ~0.32s, air time ~0.65s.
   * The projectile evade window remains about 0.32s in the simulation. Tight enough to be a read, wide enough to be fair.
   * These three numbers are coupled: changing jumpSpeed, gravity or a
   * projectile's height without re-checking the others silently breaks the
   * mechanic. tools/smoke.ts asserts the window still exists.
   */
  jumpSpeed: 11.5,
  gravity: 34.4,
  /**
   * A RING-OUT FALL USES ITS OWN GRAVITY. The number above is tuned for a
   * snappy jump (apex 1.83u at 0.32s); applied to an 11-unit drop it reads as a
   * plummet — ~0.8s of straight-line acceleration, still speeding up at ~27u/s
   * when the round is scored. But the fall is the beat where the shove that
   * sent you out actually lands, so it is meant to be watched. At 18 the same
   * drop takes ~1.1s and settles near the terminal speed instead.
   *
   * Only the "falling" branch of sim/fighter.ts integrate() reads these. The
   * jump is deliberately untouched, so the projectile-evade window that every
   * element in elements.ts is tuned against still holds.
   */
  fallGravity: 18,
  fallTerminalSpeed: 17,
  /**
   * Steering authority while airborne — caps the top air speed as a fraction of
   * ground speed. Deliberately DECOUPLED from how fast that speed is reached
   * (airAccelScale). Before, one number scaled both, so its effect was
   * quadratic and a jump barely steered at all; splitting them lets a jump feel
   * responsive without becoming full ground control.
   */
  airControl: 0.8,
  /** Airborne acceleration/friction, as a fraction of the ground rate. */
  airAccelScale: 0.7,
  /**
   * Air resistance, per second. Without it a fighter knocked back mid-jump
   * kept that velocity for the whole 0.75s flight with no way to arrest it,
   * which is what was turning ~75% of rounds into ring-outs. Knockback should
   * threaten the edge, not guarantee it.
   *
   * Eased from 1.6 now that only the two short ends are lethal: a shove has to
   * travel far enough to matter, and most of the deck it travels across is safe.
   */
  airDrag: 1.3,

  /**
   * GLOBAL DAMAGE MULTIPLIER.
   *
   * Applied once, in applyDamage, to every source of damage in the game. Every
   * ability's damage in elements.ts therefore stays a statement about how it
   * compares to the others, and this decides how long a round lasts.
   *
   * It exists because making the side rails safe deleted a whole category of
   * fast round-enders: rounds that used to finish at the rim now have to be
   * finished by health, and round length went from ~13s to ~20s without a
   * single ability changing. Rather than re-tune 32 damage numbers to claw that
   * back — which would have quietly rewritten every matchup — the throughput is
   * corrected here and the relative balance is left exactly as authored.
   *
   * Nudged 1.3 -> 1.35 (with chiRegen 12 -> 13 in step) after the faster
   * movement + wider jump-evade lengthened fights: quicker fighters land fewer
   * hits, so throughput had to come up to hold TTK near the 10-14s band.
   */
  damageScale: 0.6,

  /**
   * GLOBAL KNOCKBACK MULTIPLIER.
   *
   * Applied once, in applyDamage, to every push in the game. Every ability's
   * knockback in elements.ts stays a relative statement — "Gale's crescent
   * shoves four times as hard as a fire jab" — and this decides how much that
   * relationship is worth in metres. Turn it up to make position the fight;
   * turn it down to make health the fight.
   */
  knockbackScale: 1.0,

  /**
   * How much knockback carries while GROUNDED, as a fraction of the airborne
   * push. Ground friction used to eat a sideways shove almost immediately,
   * which is why knockback only ever mattered on a target you had already
   * launched. Kept under 1 so a standing fighter is still harder to move than
   * one in the air.
   */
  groundKnockbackScale: 1.0,
  /** Landing lag, so bunny-hopping is not free movement. */
  landRecovery: 0.1,

  /**
   * Chi economy — the true limiter on offence. Tuned against tools/balance.ts.
   *
   * MUST BE KEPT IN STEP WITH `damageScale`. Chi is the attrition clock and
   * damage is the health clock; if only one of them speeds up, the fight is
   * decided by a different phase than it was designed around. Scaling damage
   * alone by 1.4 took Fire — whose whole identity is "wins the trade, loses the
   * war of attrition" — from beating Gale 56% to beating it 82%, purely because
   * fights started ending before anyone ran out of chi.
   */
  chiRegen: 18,
  chiRegenDelay: 0.3,
  /**
   * Regen delay after ABSORBING a hit on guard, as opposed to after a cast.
   * Holding the guard itself costs nothing and does not touch this — only a
   * blow that the guard actually stopped does. See blockChiPerDamage.
   */
  blockChiRegenDelay: 0.35,

  /** Poise: absorbs this much damage before a stagger, then refills. */
  poiseRegen: 22,
  poiseRegenDelay: 1.1,
  staggerSeconds: 0.45,

  /**
   * WHIFF PUNISH. A committal, instantly-resolved attack (melee sweep, beam,
   * shockwave, dash) that connects with NOTHING pays this much extra recovery.
   * This is the anti-spam lever now that chi stays the sustain limiter: throwing
   * a big move at air is a real risk, so mashing loses to reads. A shot that
   * lands pays base recovery and opens a cancel window instead.
   */
  whiffRecoveryScale: 1.4,
  /**
   * CANCEL-ON-CONFIRM. Seconds after a landed committal hit (or a timed parry)
   * during which the attacker may leave recovery early — into a dodge, a jump,
   * or the next attack/chain step. Tight enough that a cancel is a confirm, not
   * a mash. See Fighter.cancelUntil.
   */
  cancelWindow: 0.22,
  /** Extra recovery heaped on an attacker whose blow was timed-parried. */
  parryPunishRecovery: 0.35,
  /** Chi refunded to a fighter who lands a timed parry — reward for the read. */
  parryChiReward: 18,

  /** Dodge. */
  dodgeSpeed: 26,
  dodgeSeconds: 0.35,
  dodgeIframeSeconds: 0.15,
  dodgeChi: 18,
  dodgeCooldown: 0.9,

  /**
   * Block. PAY ON IMPACT, NOT PER SECOND. Standing in guard is free — the
   * per-second drain is gone. What costs chi is what the guard actually stops:
   * every absorbed blow bills blockChiPerDamage per point of damage it would
   * have dealt. A jab is almost free to eat; a boulder or an ultimate takes a
   * chunk of the bar with it.
   *
   * This is the whole difference between guard as a posture and guard as a
   * resource. Before, the clock punished you for being patient and a fight you
   * were reading well still bled you dry. Now the only thing that empties the
   * bar is being hit, so the cost scales with the pressure you are under rather
   * than with how long you were careful.
   */
  blockReduction: 0.75,
  blockChiPerDamage: 1.25,
  blockMoveScale: 0.55,
  /**
   * GUARD BREAK. A hit whose chi bill the guard cannot pay shatters it: the
   * block drops, the fighter staggers for this long, and — since raising guard
   * needs chi — they cannot simply put it straight back up. This is the answer
   * to turtling now that holding guard is free. It is longer than an ordinary
   * poise stagger because it is the reward for having applied enough pressure
   * to drain a whole bar through a guard that was never opened.
   */
  guardBreakStagger: 0.8,

  /** Ultimate charge rates, as a fraction of the damage involved. */
  ultPerDamageDealt: 1.0,
  ultPerDamageTaken: 0.6,

  /** Hitstop, in seconds, scaled by hit weight. */
  hitstopPerDamage: 0.0035,
  hitstopMax: 5 / 60,
} as const;

/**
 * HOW A HIT READS.
 *
 * Damage was being applied without the victim ever acknowledging it: no flinch,
 * no flash, no change in what the camera was doing. The numbers went down and
 * nothing else happened, which is most of why the attacks felt weightless.
 *
 * `weight` throughout is a 0..1 normalisation of a hit's damage against
 * `weightAtDamage`, so one number drives the flash, the lean, the shake and the
 * damage text together and they can never disagree about how big a hit was.
 */
export const IMPACT = {
  /** Damage that counts as a full-weight hit. Above this everything caps out. */
  weightAtDamage: 26,
  /** White-flash duration on the victim, in seconds, at full weight. */
  flashSeconds: 0.11,
  /** Body-lean duration, in seconds, at full weight. */
  flinchSeconds: 0.22,
  /** Maximum lean, in radians, at full weight. */
  flinchLean: 0.42,
  /** Camera kick along the hit direction, in units, at full weight. */
  cameraKick: 0.3,
  /**
   * Seconds of slow motion after a K.O. or ring-out, and how far time is
   * slowed. The beat where you watch it land is the payoff for the whole round.
   */
  koSlowSeconds: 1.5,
  koSlowScale: 0.28,
} as const;

/** Normalises a hit's damage to the 0..1 weight everything else is scaled by. */
export const hitWeight = (damage: number): number =>
  Math.min(1, damage / FIGHTER.damageScale / IMPACT.weightAtDamage);

/**
 * League tuning. Pro-bending is about ground, so knockback is stronger than in
 * the duel: a clean heavy hit should cost a zone, and a combo at the back zone
 * should send someone into the pool.
 */
export const LEAGUE = {
  knockbackScale: 1.8,
  damageScale: 1,
  /**
   * Smash rules: damage never knocks a bender out. It wears their health down,
   * and every point missing makes them fly further: at zero health a hit
   * throws them (1 + vulnerability) times as far as it would fresh. The only
   * way off the deck is out the back.
   */
  vulnerability: 1.8,
} as const;
