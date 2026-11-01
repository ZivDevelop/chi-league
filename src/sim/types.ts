import type { Vec2 } from './vec';
import type { RngState } from './rng';
import type {
  ElementId,
  ImpactSpec,
  Loadout,
  ProjectileBody,
  StatusSpec,
} from '@/data/elements';

export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;

/** Seconds -> whole ticks. All durations in data files are authored in seconds. */
export const ticks = (seconds: number): number => Math.max(1, Math.round(seconds * TICK_RATE));

export type FighterId = number;

/**
 * A fighter's action state. Only `idle` accepts new ability inputs; everything
 * else is a commitment, which is what makes reads and punishes possible.
 */
export type ActionState =
  | 'idle'
  | 'cast' // windup, interruptible by stagger
  | 'active' // the ability's damaging frames
  | 'channel' // sustained, released by letting go of the button
  | 'recovery' // locked out, cannot act
  | 'dash'
  | 'stagger'
  | 'down';

export interface Fighter {
  studioBeat?: number;
  studioReleased?: number;
  /**
   * Authored hitbox -> tick it last connected, keyed "boxIndex:targetId".
   * Cleared on every beginCast, so a repeat cadence can never leak from one
   * cast into the next. See resolveStudioHits.
   */
  studioHitLog?: Record<string, number>;
  id: FighterId;
  team?: number;
  /** League stats: multiplies outgoing damage and knockback. */
  powerScale?: number;
  /** League stats: multiplies run speed. */
  speedScale?: number;
  /** League stats: chi bar size. */
  chiCap?: number;
  /** League stats (chi): multiplies chi regeneration. */
  chiRegenScale?: number;
  /** League stats (reflexes): multiplies knockback taken — bracing for the hit. */
  stability?: number;
  /** League stats (composure): multiplies how fast lost health turns into extra knockback. */
  nerve?: number;
  /** Pro-bending zone, 1 (front) .. 3 (back). See sim/zones.ts. */
  zone?: number;
  /** Lateral spawn offset so three teammates do not stack. */
  spawnX?: number;
  maxHp?: number;
  damageResistance?: number;
  /** Boss windups resist flinching, but recovery remains interruptible. */
  superArmorUntil?: number;
  aimPitch?: number;
  aimTarget?: {x:number;y:number;z:number};
  element: ElementId;
  /**
   * Which of the discipline's options this fighter walked in with. Resolve
   * every ability through `abilityOf(f, slot)` — two Embers in the same match
   * are not holding the same four buttons.
   */
  loadout: Loadout;

  pos: Vec2;
  vel: Vec2;
  knockback: Vec2;
  hitControlAt: number;
  previousPos: Vec2;
  previousY?: number;
  bufferedActions: Record<number, number>;
  inputPrevButtons: number;
  airDashAvailable: boolean;
  airDashing: boolean;
  lastGroundedAt: number;
  jumpConsumed: boolean;
  railHitUntil: number;
  activeHitTargets: number[];
  activeStartedAt: number;
  activeOutcome: 'hit' | 'whiff' | 'parried';
  /** Height above the ground plane. 0 = standing. */
  y: number;
  /** Vertical velocity. */
  vy: number;
  grounded: boolean;
  /** Facing, radians. Follows aim; see vec.yawToDir for the convention. */
  yaw: number;
  radius: number;
  /** Hurtbox height; a fighter occupies y .. y + height. */
  height: number;

  hp: number;
  chi: number;
  /** Ultimate charge, 0..100. */
  ult: number;
  /** Stagger buffer: drains under damage, refills after a lull. */
  poise: number;

  state: ActionState;
  /** Tick at which the current state expires. */
  stateUntil: number;
  /** Exact state-entry ticks used by the presentation timeline. */
  castStartedAt: number;
  recoveryStartedAt: number;
  /** Ability driving the current state, if any. */
  activeAbility: string | null;
  /** Set when an ability has already spawned its one-shot effect this cast. */
  abilityFired: boolean;

  /** Chi regen is suppressed until this tick. */
  chiLockUntil: number;
  /** Invulnerable through this tick (dodge i-frames). */
  iframesUntil: number;
  /** Poise refill is suppressed until this tick. */
  poiseLockUntil: number;
  /** Ability id -> tick at which it becomes usable again. */
  cooldowns: Record<string, number>;
  /** Next tick a held channel deals damage. */
  channelNextTick: number;

  /** Chained primaries: which press comes next. See ChainStep. */
  chainIndex: number;
  /** Past this tick the chain has lapsed and restarts from step one. */
  chainResetAt: number;
  /** The step the in-flight cast is using, so `fire` resolves the same one. */
  chainStep: number;

  /**
   * CANCEL-ON-CONFIRM. Set when a committal attack LANDS a hit (or a timed
   * parry connects): until this tick the fighter may leave `recovery` early —
   * into a dodge, a jump, or the next attack/chain step. A whiff leaves it at 0,
   * so mashing at air eats the full (whiff-extended) recovery while a confirmed
   * hit flows into a string. This is the whole skill gap between spamming and
   * comboing. See enterRecovery / canCancel in sim/abilities.ts.
   */
  cancelUntil: number;

  /**
   * IMPACT REACTION. Purely presentational state, but it lives on the fighter
   * because it is derived from the hit that caused it and the renderer must not
   * have to reconstruct that from events it may have missed during hitstop.
   *
   * `hitFlashUntil` drives the white flash, `flinchUntil` the body lean, and
   * `flinchDir*` the direction to lean away from.
   */
  hitFlashUntil: number;
  flinchUntil: number;
  flinchDirX: number;
  flinchDirZ: number;
  /** Weight of the last hit taken, 0..1. Scales flinch, flash and shake. */
  lastHitWeight: number;

  /** Ember's burn: alight through this tick, damaged every BURN.tickInterval. */
  burnUntil: number;
  burnNextTick: number;
  /** Who lit them, so the damage and the ultimate charge go to the right player. */
  burnBy: FighterId;

  /** Water's frost build-up. At FROST.stacksToRoot the victim is frozen. */
  frostStacks: number;
  frostDecayAt: number;
  /** Air Shield is up: incoming projectiles are returned to sender. */
  reflecting: boolean;
  /** Tick the guard went up, for the parry window. See REFLECT_PARRY_WINDOW. */
  guardRaisedAt: number;
  /**
   * Tick the block went up, measured on the press EDGE (not "is blocking").
   * A hit landing within BLOCK_PARRY_WINDOW of this is a timed parry — the shot
   * is deflected aside rather than eaten. See sim/projectiles.ts.
   */
  blockRaisedAt: number;
  /**
   * Tick the block BUTTON last went down, stamped whether or not the guard was
   * legal at that moment. This is the input buffer: a block pressed during cast
   * or recovery used to be swallowed whole, which is most of why the parry felt
   * arbitrary. The press is remembered here and honoured once the fighter
   * becomes actionable, provided it is still fresh (BLOCK_BUFFER_WINDOW).
   *
   * It is also what closes the held-guard exploit. Holding block through
   * recovery used to stamp blockRaisedAt the instant you became actionable,
   * handing out a free parry on the next hit; a stale press now raises the
   * guard with its parry window already expired.
   */
  blockPressedAt: number;

  /**
   * Off the deck and dropping. Not dead yet — the ring-out is called once they
   * pass FALL_DEPTH. Air steering and an unused air dash remain available;
   * the ground plane catches them only after a valid return over the deck.
   */
  falling: boolean;
  /**
   * League: the once-a-round edge save. Shift as you go over the edge and your
   * element hauls you back to zone three. Spent for the round once used.
   */
  clutchUsed?: boolean;
  /** Mid-save: the flight back onto the deck, start to finish. */
  clutch?: { start: number; until: number; from: { x: number; y: number; z: number }; to: { x: number; z: number } };
  /** League: sitting this round out (a one-on-one decider). Out of play and off the deck. */
  benched?: boolean;

  /**
   * AVATAR STATE (league, see sim/avatar.ts and data/avatar.ts). `spirit` is
   * the meter, 0..100, carried between rounds. While `avatarUntil` is ahead
   * of the clock the bender is in the state: `stance` is the element they
   * bend right now and `harmony` which elements they have cast in it.
   */
  spirit?: number;
  avatarUntil?: number;
  /** The levitating windup at the start of the state, through this tick. */
  avatarEntryUntil?: number;
  /** Once a match. */
  avatarUsed?: boolean;
  stance?: ElementId;
  harmony?: number;
  /** The element of the cast in flight, fixed when it began. */
  castElement?: ElementId;
  /** The comedown after the state, through this tick. */
  exhaustedUntil?: number;
  /** Rung out in the state: spent for the rest of the match. */
  avatarBroken?: boolean;
  /** Four Nations in progress: the charge, then the stages down a locked line. */
  avatarCombo?: { phase: 'charge' | 'fire'; yaw: number; stage: number };
  /** Set by the league each tick while a Last Stand surge is live; the two never stack. */
  lastStand?: boolean;

  blocking: boolean;
  /** Movement multiplier from slows/roots; 1 = unimpeded. */
  moveScale: number;
  moveScaleUntil: number;

  /** Buttons held on the previous tick, for edge detection. */
  prevButtons: number;

  roundWins: number;
  /** Cumulative, for the balance harness. */
  damageDealt: number;
  damageTaken: number;
}

export interface Projectile {
  id: number;
  owner: FighterId;
  ability: string;
  element: ElementId;
  pos: Vec2;
  vel: Vec2;
  radius: number;
  damage: number;
  poiseDamage: number;
  knockback: number;
  /** Tick at which it expires harmlessly. */
  expiresAt: number;
  /** Height above the ground plane. */
  height: number;
  /** Vertical velocity, for arcing shots. */
  vy: number;
  gravity: number;
  /** Radius growth per second, for shots that fan out as they travel. */
  growth: number;
  /** Lateral acceleration; a curving shot. See ProjectileSpec.curve. */
  curve: number;
  /** Silhouette the renderer draws for this body. */
  body: ProjectileBody;
  /** Survives the fighter it hits rather than being consumed by them. */
  pierce: boolean;
  /** Set once this body has connected, so a piercing shot cannot double-dip. */
  spent: boolean;
  /**
   * Bodies fired by the same press share this. One hit spends the whole volley,
   * so a fan is a wider hitbox rather than a damage multiplier. 0 = not a fan.
   */
  volley: number;
  /** Burst left behind wherever this body dies. */
  onImpact?: ImpactSpec;
  /** Dangerous ground left where this body lands. See sim/hazards.ts. */
  hazard?: { radius: number; dps: number; seconds: number; status?: StatusSpec };
  /** Debuff carried to whatever this hits. */
  status?: StatusSpec;
  /** Freeze this body's hit is worth. See AbilityDef.hitstop. */
  hitstop?: number;
}

/**
 * A solid slab (Earth Wall). Blocks projectiles below `height` and bodies
 * outright, until its HP runs out or it expires.
 */
export interface Obstacle {
  y?: number;
  id: number;
  owner: FighterId;
  pos: Vec2;
  /** Facing of the caster; the slab extends perpendicular to this. */
  yaw: number;
  halfWidth: number;
  height: number;
  thickness: number;
  hp: number;
  maxHp: number;
  expiresAt: number;
}

/**
 * A patch of dangerous ground — Ember's fire pools and the scorched trail
 * Dragon's Breath leaves behind.
 *
 * Hazards are the first thing in the game that makes SPACE itself dangerous
 * after the attack that created it has ended. That is the point: it gives Fire
 * an area-denial tool without giving it more burst, which is exactly the axis
 * an aggressor is supposed to be weak on.
 */
export interface Hazard {
  y?: number;
  id: number;
  owner: FighterId;
  element: ElementId;
  pos: Vec2;
  radius: number;
  /** Damage per second to anyone standing in it. */
  dps: number;
  /** Applied on each damage tick. Usually a burn. */
  status?: StatusSpec;
  expiresAt: number;
  /** Next tick this hazard checks who is standing in it. */
  nextTick: number;
}

export type RoundPhase = 'intro' | 'fight' | 'roundOver' | 'matchOver';

export interface RoundState {
  phase: RoundPhase;
  /** 1-based. */
  number: number;
  /** Tick at which the current phase ends (intro/roundOver only). */
  phaseUntil: number;
  /** Winner of the round just ended, or null for a double-KO/timeout draw. */
  lastWinner: FighterId | null;
  matchWinner: FighterId | null;
  /** Ticks remaining in the round clock. */
  clock: number;
  /** League only: rounds won per team. Winners above are TEAM ids in league mode. */
  teamWins?: [number, number];
  /** League decider at 2-2: the element whose benders settle it one on one (the rest sit out). */
  clash?: ElementId | null;
  /** League decider with no shared element: each side's hardest hitter, one on one. */
  duel?: boolean;
  /** League decider: the fighter each team (by team index) sends into the ring, when its coach picked one. */
  deciderPick?: (number | null)[];
  /** League decider: the duel ring is up, and nobody leaves its circle. */
  ring?: boolean;
}

/** Fire-and-forget signals for the renderer and audio. Cleared every step. */
export type SimEvent =
  | { type: 'execution'; phase: 'start' | 'capture' | 'contact' | 'end'; fighter: FighterId; target: FighterId; kind: 'rear' | 'aerial' | 'combat' | 'boss'; element: ElementId }

  | { type: 'cast'; fighter: FighterId; ability: string }
  | { type: 'release'; fighter: FighterId; ability: string }
  | { type: 'miss'; fighter: FighterId; ability: string }
  | { type: 'spawn'; projectile: Projectile }
  /**
   * A hitscan line was fired — emitted whether or not it connected.
   *
   * Every combat event carries the ABILITY that produced it, not just the
   * element. The renderer used to pick effects by event type alone, which is
   * why Air's Razor Gale drew Fire's forked lightning and three different
   * elements' area attacks all heaved rock out of the floor.
   */
  | {
      type: 'beam';
      pitch?: number;
      ability: string;
      from: Vec2;
      height: number;
      yaw: number;
      range: number;
      element: ElementId;
    }
  /** A melee sweep was thrown — emitted whether or not it connected. */
  | {
      type: 'arc';
      ability: string;
      fighter: FighterId;
      from: Vec2;
      height: number;
      yaw: number;
      range: number;
      halfAngle: number;
      element: ElementId;
    }
  /** A projectile broke apart, leaving a burst behind. */
  | {
      type: 'shatter';
      ability: string;
      pos: Vec2;
      height: number;
      radius: number;
      element: ElementId;
    }
  /** `weight` is the hit normalised 0..1; see IMPACT.weightAtDamage. */
  | {
      type: 'hit';
      target: FighterId;
      /** Attacker, when one exists (burn and rails have none in the duel). */
      by?: FighterId;
      pos: Vec2;
      damage: number;
      element: ElementId;
      weight: number;
    }
  | { type: 'block'; target: FighterId; pos: Vec2 }
  /**
   * A timed block deflected a projectile aside (parry). `fighter` is the
   * blocker; `dirX/dirZ` is the direction the shot was kicked off in.
   */
  | { type: 'deflect'; fighter: FighterId; pos: Vec2; height: number; element: ElementId; dirX: number; dirZ: number }
  /** A timed block fully negated a non-projectile hit (melee/beam/aoe parry). */
  | { type: 'parry'; fighter: FighterId; pos: Vec2 }
  | { type: 'dodge'; fighter: FighterId }
  | { type: 'jump'; fighter: FighterId }
  /** Landed from a fall. `speed` is the downward velocity absorbed. */
  | { type: 'land'; fighter: FighterId; speed: number }
  | { type: 'stagger'; fighter: FighterId }
  /** Guard drained to nothing by the blow it just absorbed. See guardBreakStagger. */
  | { type: 'guardBreak'; fighter: FighterId; pos: Vec2 }
  | { type: 'expire'; pos: Vec2; element: ElementId }
  /** Two projectiles met head-on and destroyed each other. */
  | { type: 'clash'; pos: Vec2; height: number; a: ElementId; b: ElementId }
  | { type: 'reflect'; pos: Vec2; height: number; element: ElementId; by: FighterId }
  | { type: 'wallUp'; obstacle: Obstacle }
  | { type: 'wallHit'; pos: Vec2; obstacle: number }
  | { type: 'wallBreak'; pos: Vec2 }
  | {
      type: 'aoe';
      ability: string;
      pos: Vec2;
      radius: number;
      element: ElementId;
      ultimate: boolean;
    }
  | {
      type: 'vortex';
      ability: string;
      pos: Vec2;
      radius: number;
      element: ElementId;
      inward: boolean;
    }
  | { type: 'heal'; fighter: FighterId; amount: number }
  /** A channelled self-heal was shattered by a hit. The chi is gone. */
  | { type: 'healBroken'; fighter: FighterId }
  | { type: 'freeze'; fighter: FighterId }
  /** One tick of Ember's burn. Small and frequent; do not shake the camera. */
  | { type: 'burn'; fighter: FighterId; damage: number }
  /** A ground hazard was created (a fire pool, a scorched patch). */
  | { type: 'hazardUp'; hazard: Hazard }
  /** Hit the ropes. `speed` is the lateral speed of arrival, before the bounce. */
  | { type: 'railHit'; fighter: FighterId; pos: Vec2; height: number; speed: number }
  /** Went over the edge. The ring-out itself follows about a second later. */
  | { type: 'fall'; fighter: FighterId }
  | { type: 'ringOut'; fighter: FighterId }
  /** The edge save fires (start) and the bender is back on the deck (land). */
  | { type: 'clutch'; fighter: FighterId; element: ElementId; phase: 'start' | 'land' }
  /** League: knocked back across a zone line. */
  | { type: 'zonePush'; fighter: FighterId; zone: number }
  /**
   * Fighters were teleported back to their spawns. The renderer must snap
   * rather than interpolate, or they visibly slide across the arena.
   */
  | { type: 'respawn' }
  | { type: 'roundStart'; number: number; clash?: ElementId | null; duel?: boolean }
  /** Avatar State: the windup began (start), the stance moved on (stance), it ran out or was traded for the combo (end). */
  | { type: 'avatar'; fighter: FighterId; phase: 'start' | 'burst' | 'stance' | 'end'; stance?: ElementId }
  /** Rung out in the Avatar State: the cycle is broken for the rest of the match. */
  | { type: 'avatarBroken'; fighter: FighterId }
  /** One stage of Four Nations went off. */
  | { type: 'comboStage'; fighter: FighterId; stage: number; element: ElementId; pos: Vec2; yaw: number }
  | { type: 'roundEnd'; winner: FighterId | null }
  | { type: 'matchEnd'; winner: FighterId | null };

export interface WorldState {
  tick: number;
  fighters: Fighter[];
  mode?: 'invasion' | 'league';
  sceneryRay?: (from: Vec2 & { y: number }, to: Vec2 & { y: number }) => boolean;
  sceneryBlocked?: (from: Vec2, to: Vec2, height: number, radius?: number) => boolean;
  floorAt?: (x: number, z: number, below: number) => number;
  projectiles: Projectile[];
  obstacles: Obstacle[];
  hazards: Hazard[];
  events: SimEvent[];
  round: RoundState;
  rng: RngState;
  /** Ticks of global freeze remaining — the impact "crunch". */
  hitstop: number;
  /** League: the Avatar State is in play this match. */
  avatar?: boolean;
  nextProjectileId: number;
  nextObstacleId: number;
  nextHazardId: number;
}

