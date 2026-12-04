/**
 * THE BALANCE FILE.
 *
 * Every number that decides who wins lives here and nowhere else. The sim is a
 * generic resolver over these definitions, and tools/balance.ts consumes the
 * same table — so a tuning change is one edit followed by one harness run.
 *
 * Design contract across elements:
 *   - Equal damage budget. Elements differ in RANGE, MOBILITY and UTILITY.
 *   - Mirror-match TTK target: 10-14s of sustained pressure at 100 HP.
 *   - Chi, not cooldowns, is the primary limiter on offence.
 *   - Every matchup must land in a 45-55% win band at the Adept tier.
 */

import type { MarkSpec } from './combos';

export type ElementId = 'fire' | 'water' | 'earth' | 'air';

export type AbilitySlot = 'primary' | 'secondary' | 'utility' | 'ultimate';

/**
 * The silhouette a projectile is drawn with. Declared in the data rather than
 * matched on ability id in the renderer, so a new shot only has to say what it
 * looks like — nothing in src/render needs to learn its name.
 */
export type ProjectileBody = 'dart' | 'plasma' | 'boulder' | 'shard' | 'crescent';

export type AbilityKind =
  | 'projectile' // spawns a travelling body
  | 'arc' // instant melee-range sweep through a wide cone
  | 'channel' // sustained cone while held
  | 'dash' // committed movement with a contact hitbox
  | 'hitscan' // instant line, resolved on the frame it fires
  | 'aoe' // radial burst centred on the caster
  | 'wall' // spawns a solid obstacle
  | 'selfHeal' // channelled self-repair, rooted in place
  | 'guard' // held shield that reflects projectiles
  | 'vortex' // radial pull or push centred on the caster
  | 'authored'; // Move Studio: no built-in behavior, only authored hitboxes

/** Debuffs an ability applies on hit. */
export interface StatusSpec {
  /** Movement multiplier applied to the victim (0.7 = 30% slower). */
  slow?: number;
  slowSeconds?: number;
  /** Full root — movement multiplier 0 — for this long. */
  rootSeconds?: number;
  /** Upward impulse in units/sec, launching the victim into the air. */
  knockup?: number;
  /** Adds a frost stack; the third one roots. See FROST. */
  frost?: boolean;
  /**
   * Sets the victim alight: damage over time for this long, at BURN.dps.
   *
   * Ember's signature. No other element has a lingering damage source, which is
   * what lets Fire keep an aggressor identity without simply having the biggest
   * numbers — the pressure continues after the exchange has ended, so trading
   * with Fire costs more than the hit you can see.
   */
  burnSeconds?: number;
  /**
   * Leaves a team-combo mark on the victim (see data/combos.ts). The marker may
   * then CALL the combo so a teammate's hit pays off.
   */
  mark?: MarkSpec;
}

/** Ember's burn: damage over time applied by anything with `burnSeconds`. */
export const BURN = {
  /**
   * Damage per second while alight. Deliberately small — this is chip.
   *
   * Cut from 4.5 after the harness: at 4.5 over a 2s ignition, a burn added
   * ~9 damage to a 15.5 bolt, which is a 58% damage increase on Ember's
   * primary for free. Fire went to 86% against Gale on that alone. Burn is
   * meant to be pressure that follows you, not a second attack.
   */
  dps: 2.6,
  /** Cadence of the damage ticks, in seconds. */
  tickInterval: 0.35,
  /** Longest a burn can ever run, however many times it is refreshed. */
  maxSeconds: 3,
} as const;

export interface ProjectileSpec {
  speed: number; // units/sec
  radius: number;
  lifetime: number; // seconds before it fizzles
  height: number; // spawn height above the caster's feet
  /** Downward acceleration, for arcing shots. */
  gravity?: number;
  /**
   * Initial upward velocity. With `gravity` this makes a LOB: the shot has a
   * hard maximum range where it strikes the ground, which is a different
   * spacing problem from a flat bolt that only expires on a timer.
   */
  rise?: number;
  /** Radius growth per second — a gust that fans out the further it travels. */
  growth?: number;
  /**
   * Passes through the fighter it hits instead of being consumed. It can still
   * only hit each target once, so this is a visual and spacing property, not
   * extra damage. Nothing ships with it yet — Gale's crescent was the intended
   * home and the harness rejected every version of that kit change.
   */
  pierce?: boolean;
  /**
   * Lateral acceleration, units/sec^2, perpendicular to the shot's heading. A
   * CURVING projectile can catch someone who sidestepped — worth more to Gale
   * than raw damage, because Gale already dictates the range every fight
   * happens at. Positive curves to the right of the aim line.
   */
  curve?: number;
  /** Silhouette the renderer draws. Defaults to a glowing shell. */
  body?: ProjectileBody;
}

/**
 * A secondary burst spawned wherever a projectile ends its life — on a body, a
 * wall or the floor. This is what turns a dodged shot into a threat that still
 * has to be respected.
 */
export interface ImpactSpec {
  radius: number;
  damage: number;
  poiseDamage: number;
  knockback: number;
  status?: StatusSpec;
}

/**
 * Multishot: several bodies fanned symmetrically around the aim line.
 *
 * A volley shares ONE hit between all of its bodies — the first crescent to
 * connect spends its siblings. So a fan is a wider, more forgiving hitbox, not
 * a damage multiplier, and it can be tuned purely as "how hard is this to miss
 * with" without touching the element's damage budget at all.
 */
export interface SpreadSpec {
  count: number;
  /** Angle between neighbouring shots, radians. */
  angle: number;
}

/**
 * One press of a chained ability. Each press advances the chain; these fields
 * replace the parent's for that press only, so a single button can carry a
 * rhythm — two cheap jabs into an expensive finisher — instead of one repeated
 * shot. The chain resets if you fall out of the `chainWindow`.
 */
export interface ChainStep {
  name: string;
  chiCost: number;
  castTime: number;
  recovery: number;
  damage: number;
  poiseDamage: number;
  knockback: number;
  projectile?: ProjectileSpec;
  spread?: SpreadSpec;
  status?: StatusSpec;
  /** Which hand throws it: +1 right, -1 left. Alternating reads as a combo. */
  hand?: 1 | -1;
}

export interface WallSpec {
  /** Half-width of the slab, perpendicular to the caster's facing. */
  halfWidth: number;
  /** Projectiles below this height are blocked; above it, they pass over. */
  height: number;
  thickness: number;
  hp: number;
  seconds: number;
}

export interface CombatProfile {
  weight: 'light' | 'heavy' | 'ultimate';
  castMove: number;
  recoveryMove: number;
  lateDodgeCancel: boolean;
  activeSeconds: number;
  hitstop: number;
}
export const LIGHT: CombatProfile = { weight: 'light', castMove: 0.75, recoveryMove: 1, lateDodgeCancel: true, activeSeconds: 0.067, hitstop: 2 / 60 };
export const HEAVY: CombatProfile = { weight: 'heavy', castMove: 0.25, recoveryMove: 0.55, lateDodgeCancel: false, activeSeconds: 0.1, hitstop: 4 / 60 };
export const ULTIMATE: CombatProfile = { ...HEAVY, weight: 'ultimate', hitstop: 5 / 60 };

/**
 * An authored hitbox from Move Studio.
 *
 * Every other hitbox in the game is derived from an ability template. This one
 * is not: the creator drew the path, so the simulation follows the very same
 * `from -> to` line the studio draws, expressed in the fighter's own frame
 * (X sideways, Y height above the feet, -Z forward). That correspondence is the
 * whole point — what you place in the editor is what connects in the arena.
 *
 * Purely a damage volume. It does not outlive the move, cannot be reflected and
 * leaves nothing behind; a body that survives its caster is what `projectile`
 * is for.
 */
export interface StudioHitbox {
  /** Window on the move's timeline, in seconds from the cast start. */
  start: number;
  end: number;
  /** Local offset at `start` and at `end`. The sphere lerps between them. */
  from: [number, number, number];
  to: [number, number, number];
  radius: number;
  damage: number;
  poiseDamage: number;
  knockback: number;
  /**
   * Seconds between repeat hits on the SAME victim. 0 means one hit per cast,
   * which is what a swing wants; a lingering wall or a stream sets a cadence
   * instead. Without it a stationary box would deal its damage sixty times a
   * second, which is the one way an authored hitbox could outclass every
   * template in the game.
   */
  interval: number;
  /** Whose impact to draw — the effect's element, not necessarily the move's. */
  element: ElementId;
}

export interface AbilityDef {
  studioLegMode?: 'grounded' | 'walking' | 'authored' | 'directional';
  studioDuration?: number;
  studioSequence?: { at:number; definition:AbilityDef }[];
  /**
   * Authored damage volumes. Lives on the PARENT definition of a studio move,
   * because one timeline spans every beat of a combo.
   */
  studioHits?: StudioHitbox[];
  combat: CombatProfile;
  id: string;
  name: string;
  slot: AbilitySlot;
  kind: AbilityKind;

  /** One-shot chi cost, paid on cast start. */
  chiCost: number;
  /** Sustained cost for `channel` / `selfHeal` / `guard`. */
  chiPerSecond?: number;

  /** Windup before the effect happens. Interruptible by a stagger. */
  castTime: number;
  /** Locked-out frames after the effect. This is the punish window. */
  recovery: number;
  cooldown: number;
  /** Max seconds a sustained ability may be held. */
  maxChannel?: number;

  damage: number;
  /** Damage dealt to the poise buffer; high values stagger through pressure. */
  poiseDamage: number;
  /** Impulse applied to the victim, in units/sec. Ring-out pressure. */
  knockback: number;

  projectile?: ProjectileSpec;
  wall?: WallSpec;

  /** `projectile`: fires this many bodies in a fan instead of one. */
  spread?: SpreadSpec;
  /** `projectile`: burst left behind wherever the body dies. */
  onImpact?: ImpactSpec;
  /** `projectile`: press-by-press variants. See ChainStep. */
  chain?: ChainStep[];
  /** Seconds of idle after a chained cast before the chain resets to step 1. */
  chainWindow?: number;
  /** Set on a resolved chain step only; the throwing hand for this press. */
  hand?: 1 | -1;

  /** `channel` / `hitscan` / `dash` / `arc` reach. */
  range?: number;
  /** `channel` / `arc` half-angle, radians. */
  coneHalfAngle?: number;
  /** `channel` damage cadence, in seconds between ticks. */
  tickInterval?: number;
  /** `aoe` / `vortex` radius. */
  radius?: number;

  /** `dash` only. */
  dashSpeed?: number;
  dashSeconds?: number;
  /**
   * `dash`: the caster rides a rendered wave front rather than lunging. Purely
   * a presentation flag — the hitbox is the same committed dash contact box —
   * but it is what makes Tidal Surge read as a wall of water and not a shoulder
   * barge, so it lives in the data with the ability it belongs to.
   */
  surf?: boolean;

  /** `selfHeal`: HP restored per second. */
  heal?: number;
  /** `vortex`: units/sec toward the caster. Negative pushes away. */
  pull?: number;
  /** `guard`: incoming projectiles are returned to sender. */
  reflect?: boolean;

  /**
   * Leaves a patch of dangerous ground behind. On a `projectile` it drops where
   * the shot lands; on a `channel` it is laid down continuously under the cone.
   * See src/sim/hazards.ts.
   */
  hazard?: {
    radius: number;
    dps: number;
    seconds: number;
    status?: StatusSpec;
  };

  /** Debuff applied on hit. */
  status?: StatusSpec;

  /**
   * Seconds of world freeze this ability's hit is worth, overriding the
   * damage-scaled default. This is the difference between a jab that flows and
   * an ultimate that stops the match dead for a beat — weight is a timing
   * statement, not a damage statement, so it is authored per ability.
   */
  hitstop?: number;

  /** Ultimate cost, 0..100. Non-ultimates leave this undefined. */
  ultCost?: number;

  /** One line shown in the HUD and on the character-select screen. */
  blurb: string;
}

export interface ElementKit {
  id: ElementId;
  name: string;
  /** One-word role, for the select screen. */
  role: string;
  identity: string;
  /** Base colour, used for materials, VFX and HUD accents. */
  color: number;
  /** Darker companion, for costume cloth. */
  colorDim: number;

  /**
   * Per-element physical identity. These are what make a tank feel like a tank
   * without giving anyone extra health — the damage budget stays equal, the
   * body does not.
   */
  moveSpeedScale: number;
  poiseScale: number;
  /**
   * Multiplier on FIGHTER.jumpSpeed. Apex scales with the SQUARE of this, so
   * small numbers go a long way — and it changes which projectiles a kit can
   * clear, so it is a combat stat, not a movement flourish.
   */
  jumpScale: number;

  /** 0-100 bars on the select screen. Presentation only. */
  ratings: { damage: number; range: number; mobility: number; control: number };

  /**
   * Every ability the discipline can bring, grouped by the button it binds to.
   * A fighter equips exactly one per slot (see Loadout) — the alternatives are
   * not upgrades, they are different answers to the same question, so the kit
   * stays a set of trade-offs rather than a power ladder.
   */
  options: Record<AbilitySlot, AbilityDef[]>;

  /**
   * The first option in each slot: the discipline as it plays out of the box,
   * and the fallback whenever a loadout names something that does not exist.
   */
  abilities: Record<AbilitySlot, AbilityDef>;
}

/** One ability id per slot. This is what a fighter actually walks in with. */
export type Loadout = Record<AbilitySlot, string>;

/** Anything the sim/renderer can resolve an equipped ability from. */
export interface LoadoutOwner {
  studioBeat?: number;
  element: ElementId;
  loadout: Loadout;
}

/** Water's frost mechanic: this many stacks roots the victim. */
export const FROST = {
  stacksToRoot: 3,
  /** Stacks decay if no new one lands within this window. */
  decaySeconds: 4,
  rootSeconds: 0.9,
} as const;

/** Kits are authored as option pools; the default kit is derived, never typed. */
type KitSpec = Omit<ElementKit, 'abilities'>;

const kit = (spec: KitSpec): ElementKit => ({
  ...spec,
  abilities: {
    primary: spec.options.primary[0],
    secondary: spec.options.secondary[0],
    utility: spec.options.utility[0],
    ultimate: spec.options.ultimate[0],
  },
});

/* ------------------------------------------------------------------ */
/* FIRE — aggressive burst. Best raw damage, worst defensive options.  */
/* ------------------------------------------------------------------ */

const FIRE: ElementKit = kit({
  id: 'fire',
  name: 'Ember',
  role: 'Aggressor',
  identity: 'Wins the trade, loses the war of attrition.',
  color: 0xff6a1f,
  colorDim: 0x4a2414,
  // Slightly quicker than baseline: an aggressor that cannot close is just a
  // worse zoner, and against Gale that was exactly what Fire became.
  moveSpeedScale: 1.05,
  poiseScale: 1.0,
  jumpScale: 1.0,
  ratings: { damage: 88, range: 62, mobility: 66, control: 34 },
  options: {
    primary: [{
      id: 'fire_bolt',
      name: 'Fire Fan',
      slot: 'primary',
      combat: LIGHT,
      kind: 'projectile',
      // A THREE-PRESS CHAIN, not a repeated bolt: jab, jab, palm blast. The
      // full cycle is 6+6+11 chi over 0.27+0.27+0.55s = 21 chi/s and 25.5 dps,
      // roughly the budget the old single bolt spent — but it is now a rhythm
      // you can be knocked out of. Losing the third press to a stagger costs
      // you the payoff, which is exactly the risk an aggressor should carry.
      //
      // These top-level fields MUST mirror chain[0]: they are what the HUD and
      // the smoke harness read as the ability's headline numbers, and an
      // unchained caster would fall back to them.
      chiCost: 6,
      castTime: 0.07,
      recovery: 0.2,
      cooldown: 0,
      damage: 7.2,
      poiseDamage: 4.5,
      knockback: 2,
      // height + radius must stay under the jump apex (see FIGHTER.jumpSpeed)
      // or the bolt becomes unjumpable.
      projectile: { speed: 36, radius: 0.3, lifetime: 1.5, height: 1.0, body: 'dart' },
      chainWindow: 0.75,
      chain: [
        {
          name: 'Fire Jab',
          hand: 1,
          chiCost: 6,
          castTime: 0.07,
          recovery: 0.2,
          damage: 7.2,
          poiseDamage: 4.5,
          knockback: 2,
          projectile: { speed: 36, radius: 0.3, lifetime: 1.5, height: 1.0, body: 'dart' },
        },
        {
          // Same shot from the other hand — the alternation is what makes the
          // chain readable at a glance, for both players.
          name: 'Fire Jab',
          hand: -1,
          chiCost: 6,
          castTime: 0.07,
          recovery: 0.2,
          damage: 7.2,
          poiseDamage: 4.5,
          knockback: 2,
          projectile: { speed: 36, radius: 0.3, lifetime: 1.5, height: 1.0, body: 'dart' },
        },
        {
          // The payoff: slower, fatter, and it staggers through pressure. Fired
          // as a three-body VOLLEY that shares one hit — it is not three times
          // the damage, it is one hit that is much harder to sidestep. Fire has
          // paid two presses to get here and cannot afford the finisher to be
          // the easiest press in the chain to whiff.
          name: 'Palm Blast',
          hand: 1,
          chiCost: 11,
          castTime: 0.15,
          recovery: 0.4,
          damage: 13.4,
          poiseDamage: 11,
          knockback: 5.5,
          projectile: { speed: 26, radius: 0.5, lifetime: 1.6, height: 1.05, body: 'plasma' },
          // Tight. At 0.055 the three bodies covered half a metre of extra
          // width at 10u and that alone swung Fire's matchups by ~20 points —
          // accuracy is the most expensive thing you can hand anyone in this
          // game. 0.022 keeps the triple-burst read and barely widens the box.
          spread: { count: 3, angle: 0.022 },
          // Only the FINISHER ignites. Putting burn on the jabs would let Fire
          // maintain it for free with the cheapest press in the game; on the
          // payoff it rewards actually landing the full chain.
          status: { burnSeconds: 1.5 },
        },
      ],
      blurb: 'Jab, jab, palm blast. The third one sets them alight.',
      hitstop: 0.0333333333,
    },
    {
      // The un-chained answer to the fan: one heavy bolt on a slower cadence.
      // Same chi-per-second and near-identical dps (25.8 vs 25.5), but it is
      // paid in a single press, so a stagger costs you one shot rather than the
      // payoff of three. Take it when you cannot hold a rhythm — against Stone's
      // poise-breaking mortar, or when you are the one being rushed.
      id: 'fire_lance',
      name: 'Flame Lance',
      slot: 'primary',
      combat: LIGHT,
      kind: 'projectile',
      chiCost: 12,
      castTime: 0.18,
      recovery: 0.42,
      cooldown: 0,
      damage: 15.5,
      poiseDamage: 10,
      knockback: 5.5,
      projectile: { speed: 32, radius: 0.4, lifetime: 1.7, height: 1.05, body: 'plasma' },
      status: { burnSeconds: 1.6 },
      blurb: 'One heavy bolt that sets them alight. No rhythm to lose.',
      hitstop: 0.0333333333,
    }],
    secondary: [{
      id: 'flame_jet',
      name: 'Flame Jet',
      slot: 'secondary',
      combat: HEAVY,
      kind: 'channel',
      chiCost: 6,
      chiPerSecond: 22,
      castTime: 0.18,
      recovery: 0.32,
      cooldown: 0.5,
      maxChannel: 3.0,
      // 6.6 damage every 0.2s = 33 dps, inside 7.0 units. This is Fire's actual
      // win condition; the bolt just buys the ground to use it. Trimmed from
      // 37dps/7.5u: Fire was the strongest element overall (winning every
      // non-mirror matchup on the harness, ~82% vs Water), and the jet is where
      // that dominance lived. The mirror is untouched — both sides shred equally
      // — so this lowers Fire against the field without changing Fire vs Fire.
      damage: 6.6,
      poiseDamage: 3,
      knockback: 1.2,
      range: 7.0,
      coneHalfAngle: 0.36,
      tickInterval: 0.2,
      blurb: 'Close-range shred. Melts chi as fast as it melts opponents.',
      hitstop: 0,
    },
    {
      // Fire's only zoning tool. A high lob that shatters into a burst, so it
      // taxes the ground behind cover rather than the line in front of you —
      // the flame jet's exact opposite, for the matchups you cannot close.
      id: 'cinder_fall',
      name: 'Cinder Fall',
      slot: 'secondary',
      combat: HEAVY,
      kind: 'projectile',
      chiCost: 20,
      castTime: 0.3,
      recovery: 0.4,
      cooldown: 1.5,
      damage: 13,
      poiseDamage: 9,
      knockback: 4,
      projectile: {
        speed: 22,
        radius: 0.45,
        lifetime: 2.2,
        height: 1.1,
        gravity: 15,
        rise: 5.6,
        body: 'plasma',
      },
      onImpact: { radius: 2.8, damage: 6, poiseDamage: 8, knockback: 5 },
      // The pool is the point of this ability: modest burst damage, and then
      // ground the other player would rather not walk through for 3.5 seconds.
      // Area denial, which is the one axis an aggressor is meant to lack.
      hazard: { radius: 2.4, dps: 4.5, seconds: 3.0, status: { burnSeconds: 1.2 } },
      blurb: 'A lobbed ember that leaves the ground burning. Fire, from further than Fire likes.',
      hitstop: 0.0333333333,
    }],
    utility: [{
      id: 'blaze_dash',
      name: 'Blaze Dash',
      slot: 'utility',
      combat: HEAVY,
      kind: 'dash',
      // Nerfed by request: it was carrying too much of Fire's damage. Now a
      // mobility tool with a sting, not a burst button — pricier, slower to
      // come back, and with a real punish window on a whiff.
      chiCost: 24,
      castTime: 0.06,
      recovery: 0.34,
      cooldown: 2.2,
      damage: 11,
      poiseDamage: 12,
      knockback: 6.5,
      range: 1.5,
      dashSpeed: 30,
      dashSeconds: 0.26,
      blurb: 'Closes distance with a sting. Whiffing leaves you wide open.',
      hitstop: 0.0333333333,
    },
    {
      // The opposite instinct: instead of closing, blow them off you. Fire's
      // only honest answer to being pinned, and the shove is big enough to be a
      // ring-out threat in its own right near the rim.
      id: 'backdraft',
      name: 'Backdraft',
      slot: 'utility',
      combat: HEAVY,
      kind: 'aoe',
      chiCost: 22,
      castTime: 0.18,
      recovery: 0.42,
      cooldown: 3.6,
      damage: 13,
      poiseDamage: 20,
      knockback: 9.5,
      radius: 3.8,
      blurb: 'Detonates around you and throws them off. Trades your rush for breathing room.',
      hitstop: 0.0333333333,
    }],
    ultimate: [{
      id: 'lightning',
      name: 'Lightning',
      slot: 'ultimate',
      combat: ULTIMATE,
      kind: 'hitscan',
      chiCost: 0,
      ultCost: 100,
      // A 1.4s telegraphed cast. Readable, dodgeable, devastating if it lands.
      castTime: 1.4,
      recovery: 0.7,
      cooldown: 0,
      damage: 45,
      poiseDamage: 100,
      knockback: 16,
      range: 40,
      blurb: 'Long cast, instant bolt. Punishes anyone who stops moving.',
      hitstop: 0.0333333333,
    },
    {
      // Lightning's mirror image: no single lethal instant, but two full seconds
      // of cone you have to keep pointed at them. Held perfectly it out-damages
      // the bolt; held badly it is the most expensive whiff in the game, and you
      // are shuffling at channel speed the whole time.
      id: 'dragon_breath',
      name: "Dragon's Breath",
      slot: 'ultimate',
      combat: ULTIMATE,
      kind: 'channel',
      chiCost: 0,
      chiPerSecond: 0,
      ultCost: 100,
      castTime: 0.55,
      recovery: 0.8,
      cooldown: 0,
      maxChannel: 2.0,
      damage: 7.5,
      poiseDamage: 14,
      knockback: 1.6,
      range: 12,
      coneHalfAngle: 0.4,
      tickInterval: 0.22,
      status: { burnSeconds: 2.5 },
      // Scorches the ground it sweeps across. Small and short-lived per tick,
      // but the channel lays one every 0.22s while you steer it — so the TRAIL
      // is the real weapon, and aiming it is the skill the ultimate asks for.
      hazard: { radius: 1.9, dps: 3.5, seconds: 1.8, status: { burnSeconds: 1.0 } },
      blurb: 'Two seconds of dragonfire that leaves the floor burning behind it.',
      hitstop: 0.0333333333,
    },
    {
      // THE THIRD ULTIMATE. Lightning as a held stream rather than one instant
      // bolt: shorter reach than Dragon's Breath and no burning trail, but it
      // hits far harder per tick and breaks poise on every one of them, so it
      // shreds anything that tries to stand in it and cast back.
      //
      // The three Ember ultimates are now one of each shape — an aimed instant
      // (Lightning), a sweeping area denial (Dragon's Breath), and this, raw
      // sustained damage that has to be held on target.
      id: 'lightning_breath',
      name: 'Lightning Breath',
      slot: 'ultimate',
      combat: ULTIMATE,
      kind: 'channel',
      chiCost: 0,
      chiPerSecond: 0,
      ultCost: 100,
      castTime: 0.7,
      recovery: 0.85,
      cooldown: 0,
      maxChannel: 1.6,
      // ~52 dps inside 9u. Held to the end it beats Lightning's 45 outright;
      // the cost is that you must keep a narrow cone on a moving target while
      // shuffling at channel speed.
      damage: 11.5,
      poiseDamage: 26,
      knockback: 2.4,
      range: 9,
      coneHalfAngle: 0.3,
      tickInterval: 0.22,
      blurb: 'A held stream of lightning. Narrow, brutal, and it staggers through anything.',
      hitstop: 0.0333333333,
    }],
  },
});

/* ------------------------------------------------------------------ */
/* WATER — attrition and control. Out-lasts rather than out-damages.   */
/* ------------------------------------------------------------------ */

const WATER: ElementKit = kit({
  id: 'water',
  name: 'Tide',
  role: 'Controller',
  identity: 'Never the faster kill. Always the longer fight.',
  color: 0x35b7e8,
  colorDim: 0x15384f,
  // Bumped 1.0 -> 1.07 so the controller can actually stick to a target it has
  // reeled in, rather than being shoved back out to zoner range immediately.
  moveSpeedScale: 1.07,
  // Raised across passes (1.0 -> 1.18 -> 1.28): Tide is the attrition kit —
  // "always the longer fight" — and was the weakest element on the harness
  // (~35% average). More poise is exactly its identity: it out-lasts, so it
  // should be among the hardest to interrupt. The bigger fix for its blowout
  // matchups was making the ranged Tide Bolt its default primary; this is the
  // supporting durability bump. Mirror-neutral.
  poiseScale: 1.28,
  jumpScale: 1.0,
  // Range dropped hard when the whip became a lash: Tide now has to win the
  // pocket, and Ice Shard is the only thing it can throw across the arena.
  ratings: { damage: 62, range: 48, mobility: 58, control: 92 },
  options: {
    primary: [{
      id: 'water_whip',
      name: 'Water Whip',
      slot: 'primary',
      combat: LIGHT,
      kind: 'arc',
      chainWindow: 0.65,
      chain: [
        { name: 'Opening lash', chiCost: 5, castTime: 0.13, recovery: 0.28, damage: 8, poiseDamage: 6, knockback: -4, hand: 1, status: { slow: 0.9, slowSeconds: 0.5 } },
        { name: 'Returning lash', chiCost: 5, castTime: 0.14, recovery: 0.28, damage: 8, poiseDamage: 6, knockback: -4, hand: -1, status: { slow: 0.9, slowSeconds: 0.5 } },
        { name: 'Undertow finish', chiCost: 10, castTime: 0.22, recovery: 0.4, damage: 12, poiseDamage: 22, knockback: -6, hand: 1, status: { slow: 0.78, slowSeconds: 1.4 } },
      ],
      // An actual WHIP: a wide instant lash, not a thrown ball. It has no
      // travel time and a 110-degree sweep, so sidestepping does not beat it —
      // but it reaches 7.2u and not one unit further. Tide's ranged option is
      // now Ice Shard, which is the trade that makes the kit a pocket
      // controller instead of a second zoner.
      chiCost: 9,
      castTime: 0.13,
      recovery: 0.3,
      cooldown: 0,
      // At 12 damage this was the highest sustained primary DPS in the game AND
      // it could not miss, which showed up as a 60/40 beating on Stone — the
      // one kit that cannot walk out of the pocket. An unmissable attack has to
      // be paid for somewhere, and this is where.
      damage: 10.5,
      poiseDamage: 8,
      // NEGATIVE knockback: the lash catches and YANKS them a step closer
      // instead of shoving them away. This is the answer to being kited — the
      // harness had Gale beating Tide 72/28 by simply walking backwards out of
      // an 7.2u melee primary, and no amount of damage would have fixed that.
      // A controller has to be able to close the gap it needs. Deepened -3.8 ->
      // -5.5: Air was still kiting Water ~77% because one whip hit only reeled
      // it in a step. A harder yank means landing the lash once drags a
      // backpedalling zoner into the pocket where Water actually wins.
      knockback: -5.5,
      range: 8.0,
      coneHalfAngle: 0.95,
      // A 28% slow was crippling to melee-range kits and made the Tide mirror
      // a 27-second stalemate of two half-speed fighters.
      status: { slow: 0.78, slowSeconds: 1.4 },
      blurb: 'Two flowing lashes draw them in; a committed undertow finishes the chain.',
      hitstop: 0.0333333333,
    },
    {
      // Trades the unmissable lash for actual reach: slightly less dps than the
      // whip and it CAN be sidestepped, but it works at every range instead of
      // exactly one. This is the build for the Gale matchup, where a melee
      // primary spends the whole round out of position.
      id: 'tide_bolt',
      name: 'Tide Bolt',
      slot: 'primary',
      combat: LIGHT,
      kind: 'projectile',
      chiCost: 8,
      castTime: 0.12,
      recovery: 0.3,
      cooldown: 0,
      damage: 9.5,
      poiseDamage: 6,
      knockback: 3,
      projectile: { speed: 30, radius: 0.32, lifetime: 1.6, height: 1.0, body: 'plasma' },
      status: { slow: 0.85, slowSeconds: 1.0 },
      blurb: 'A thrown slug of water. Less than the whip, from anywhere on the deck.',
      hitstop: 0.0333333333,
    }],
    secondary: [{
      id: 'ice_shard',
      name: 'Ice Shard',
      slot: 'secondary',
      combat: LIGHT,
      kind: 'projectile',
      chiCost: 15,
      castTime: 0.24,
      recovery: 0.34,
      cooldown: 0.7,
      damage: 16,
      poiseDamage: 13,
      knockback: 3,
      projectile: { speed: 23, radius: 0.4, lifetime: 2.0, height: 1.05, body: 'shard' },
      // Third stack roots — the setup that makes the ultimate land.
      status: { frost: true },
      blurb: 'Slow and heavy. Three stacks of frost freeze them solid.',
      hitstop: 0.0333333333,
    },
    {
      // The answer to being kited, taken to its logical end: instead of throwing
      // something at them, take the ground back and drag them into the pocket.
      // It stacks frost on the way in, so it is also ultimate setup.
      id: 'riptide',
      name: 'Riptide',
      slot: 'secondary',
      combat: HEAVY,
      kind: 'vortex',
      chiCost: 22,
      castTime: 0.35,
      recovery: 0.45,
      cooldown: 6,
      damage: 6,
      poiseDamage: 10,
      knockback: 0,
      radius: 8,
      pull: 12,
      status: { frost: true },
      blurb: 'Hauls them into whip range and frosts them on the way. Control, not damage.',
      hitstop: 0.0333333333,
    }],
    utility: [{
      id: 'healing_flow',
      name: 'Healing Flow',
      slot: 'utility',
      combat: HEAVY,
      kind: 'selfHeal',
      chiCost: 8,
      chiPerSecond: 20,
      castTime: 0.3,
      recovery: 0.45,
      cooldown: 7,
      maxChannel: 1.8,
      damage: 0,
      poiseDamage: 0,
      knockback: 0,
      // ~25 HP over the 1.8s channel. At 16/s over 2.2s the mirror became
      // unkillable; at 12 Tide had no answer to Stone's pressure at all.
      heal: 40,
      // Rooted while channelling: ~35 HP back, but you are a stationary target
      // for a second and a half. Using it in the open is how you lose.
      blurb: 'Restores health. Roots you while it works — pick your moment.',
    },
    {
      // No healing, no root: a ring of freezing spray that buys the pocket back
      // instantly. Tide's fastest button by a distance, and the frost stack it
      // lands is often worth more than the damage.
      id: 'frost_nova',
      name: 'Frost Nova',
      slot: 'utility',
      combat: HEAVY,
      kind: 'aoe',
      chiCost: 20,
      castTime: 0.16,
      recovery: 0.34,
      cooldown: 3.4,
      damage: 12,
      poiseDamage: 18,
      knockback: 5,
      radius: 4.4,
      status: { frost: true, slow: 0.8, slowSeconds: 1.4 },
      blurb: 'Freezing spray in every direction. Instant, and it stacks frost.',
      hitstop: 0.0333333333,
    },
    {
      // THE SETUP. A line of ice runs along the deck and freezes the first foe it
      // reaches solid, for as long as you hold it: you shuffle at a quarter speed
      // and cannot bend, and a hard hit on you breaks the ice. Barely any damage —
      // it exists so a teammate can call the shot. Press Call Combo once it lands.
      id: 'frost_line',
      name: 'Frost Line',
      slot: 'utility',
      combat: HEAVY,
      kind: 'projectile',
      chiCost: 24,
      castTime: 0.32,
      recovery: 0.4,
      cooldown: 8,
      damage: 4,
      poiseDamage: 6,
      knockback: 0,
      projectile: { speed: 22, radius: 0.7, lifetime: 1.15, height: 0.3, body: 'crescent' },
      status: { mark: { kind: 'frozen', seconds: 2.2, lock: true, hold: true } },
      blurb: 'A line of ice along the deck freezes the first foe it reaches. Hold it, call it, let a teammate cash it in.',
      hitstop: 0.0333333333,
    }],
    ultimate: [{
      id: 'tidal_coil',
      name: 'Tidal Coil',
      slot: 'ultimate',
      combat: ULTIMATE,
      kind: 'vortex',
      chiCost: 0,
      ultCost: 100,
      castTime: 0.95,
      recovery: 0.6,
      cooldown: 0,
      damage: 30,
      poiseDamage: 100,
      knockback: 0,
      radius: 12,
      pull: 15,
      status: { rootSeconds: 1.15 },
      blurb: 'Drags them to you and freezes them there. Setup, not a finisher.',
      hitstop: 0.0333333333,
    },
    {
      // You raise a wall of water and RIDE IT across the arena. Mechanically a
      // long committed dash whose contact box is the face of the wave, which
      // means it is Tide's only way to cross the deck — the whole kit is built
      // around a pocket it normally has to walk to. Aim it: the wave goes where
      // you were pointing when it broke, and you cannot steer once you are on it.
      id: 'tidal_surge',
      name: 'Tidal Surge',
      slot: 'ultimate',
      combat: ULTIMATE,
      kind: 'dash',
      chiCost: 0,
      ultCost: 100,
      castTime: 0.6,
      recovery: 0.75,
      cooldown: 0,
      damage: 32,
      poiseDamage: 100,
      knockback: 13,
      // The wave's face is wide — you do not have to thread it, you have to
      // point it. That forgiveness is paid for by an 0.85s ride you cannot cancel.
      range: 3.6,
      dashSpeed: 23,
      dashSeconds: 0.85,
      surf: true,
      status: { slow: 0.7, slowSeconds: 1.6 },
      blurb: 'Ride a wall of water across the arena. Whatever it catches, it carries.',
      hitstop: 0.0333333333,
    }],
  },
});

/* ------------------------------------------------------------------ */
/* EARTH — the zoner. Slow, tough, and owns the ground it stands on.   */
/* ------------------------------------------------------------------ */

const EARTH: ElementKit = kit({
  id: 'earth',
  name: 'Stone',
  role: 'Bulwark',
  identity: 'Slow to move, hard to move. Fights on its own terms.',
  color: 0xc08a3e,
  colorDim: 0x4a3418,
  // The tank identity comes from poise, not health: Stone shrugs off pressure
  // that would stagger anyone else, and pays for it in footspeed. Nudged 0.92 ->
  // 0.99 across two passes: Stone was the second-weakest element (~39% average),
  // and the reason was almost always the same — too slow to ever close on a
  // kiter, so Air and Water simply walked away and threw. It is still the
  // slowest kit, just no longer helplessly so.
  moveSpeedScale: 0.99,
  poiseScale: 1.45,
  jumpScale: 0.94,
  ratings: { damage: 76, range: 54, mobility: 30, control: 78 },
  options: {
    primary: [{
      id: 'rock_throw',
      name: 'Boulder Toss',
      slot: 'primary',
      combat: HEAVY,
      kind: 'projectile',
      chiCost: 11,
      castTime: 0.22,
      recovery: 0.34,
      cooldown: 0,
      damage: 12.3,
      // Huge poise damage: Stone staggers people through their own offence.
      poiseDamage: 15,
      knockback: 5,
      // LOBBED, not thrown flat. rise/gravity give it a 0.69s hang time and a
      // hard 14.6u ground-strike range, so Stone has a maximum range as well as
      // a minimum one — you must be lead-aiming a mortar, not tracking a laser.
      // Apex sits at 2.0u with a 0.55 radius, i.e. its lower edge stays inside
      // a 1.85u hurtbox for the whole flight: it arcs, but it never sails over
      // a standing target's head.
      // Heavier and slower: mass over speed. The ground-strike range is
      // (2*rise/gravity)*speed, so dropping the speed and raising the rise
      // together keeps roughly the same 14.6u reach while adding a third to
      // the hang time — you have to lead the mortar further than before.
      projectile: {
        speed: 18,
        radius: 0.68,
        lifetime: 2.6,
        height: 1.1,
        gravity: 15,
        rise: 6.1,
        body: 'boulder',
      },
      // And it SHATTERS wherever it lands. A dodge beats the boulder but not
      // the debris, which is what stops Stone's slow shot from being free to
      // walk out of.
      // Trimmed twice, from 6/2.7: the harness kept showing Stone ahead in
      // every matchup. The debris is meant to tax a dodge, not to be a second
      // attack — most of its value is the slow, not the damage.
      onImpact: {
        radius: 2.2,
        damage: 2.5,
        poiseDamage: 7,
        knockback: 3,
        status: { slow: 0.82, slowSeconds: 1.0 },
      },
      blurb: 'A lobbed mortar that shatters where it lands. Dodging the rock is not enough.',
      hitstop: 0.0333333333,
    },
    {
      // Stone as a brawler instead of a mortar. It cannot miss and it breaks
      // poise faster than anything else in the game, so it simply deletes
      // channels and chains — but the slowest kit now has to be IN the pocket
      // to do any damage at all, which is a real bet against Fire and Gale.
      id: 'stone_fist',
      name: 'Stone Fist',
      slot: 'primary',
      combat: HEAVY,
      kind: 'arc',
      chiCost: 10,
      castTime: 0.2,
      recovery: 0.34,
      cooldown: 0,
      damage: 12.5,
      poiseDamage: 18,
      knockback: 6.5,
      range: 5.6,
      coneHalfAngle: 0.8,
      blurb: 'A boulder-clad haymaker. Cannot miss, cannot reach — staggers through anything.',
      hitstop: 0.0333333333,
    }],
    secondary: [{
      id: 'earth_wall',
      name: 'Earth Wall',
      slot: 'secondary',
      combat: HEAVY,
      kind: 'wall',
      chiCost: 24,
      castTime: 0.3,
      recovery: 0.32,
      // COOLDOWN MUST EXCEED DURATION. At 9s up on a 5s cooldown the slab was
      // simply always there, and Stone paid for that permanent uptime only by
      // accident: the wall used to block its own caster's shots too, so the
      // "cost" was a bug. Fixing that (see sweepAgainstWalls) took the price
      // away and left a 70% win rate against every other element. The price is
      // now an explicit gap instead — cover is a window Stone chooses, not a
      // fixture the opponent has to play around for the whole round.
      cooldown: 7,
      damage: 0,
      poiseDamage: 0,
      knockback: 0,
      // Real geometry: it blocks projectiles and bodies until it is broken.
      wall: { halfWidth: 1.9, height: 2.3, thickness: 0.45, hp: 70, seconds: 5 },
      blurb: 'Solid cover that blocks shots and bodies. Break it or go around.',
    },
    {
      // Cover for a kit that would rather not need any. The heaviest dash in the
      // game — slower than Fire's or Gale's but it hits like a truck and shreds
      // poise, and it is the only way Stone ever catches anybody.
      id: 'boulder_roll',
      name: 'Boulder Roll',
      slot: 'secondary',
      combat: HEAVY,
      kind: 'dash',
      chiCost: 26,
      castTime: 0.16,
      recovery: 0.5,
      cooldown: 4.2,
      damage: 18,
      poiseDamage: 26,
      knockback: 8,
      range: 1.6,
      dashSpeed: 26,
      dashSeconds: 0.4,
      blurb: 'Curl up and roll through them. Trades your cover for a way to close.',
      hitstop: 0.0333333333,
    }],
    utility: [{
      id: 'seismic_slam',
      name: 'Seismic Slam',
      slot: 'utility',
      combat: HEAVY,
      kind: 'aoe',
      chiCost: 24,
      castTime: 0.32,
      recovery: 0.44,
      cooldown: 3.2,
      damage: 16,
      poiseDamage: 24,
      knockback: 7,
      radius: 4.6,
      status: { knockup: 7.2 },
      blurb: 'Launches anyone close. Your answer to being rushed down.',
      hitstop: 0.0333333333,
    },
    {
      // The inverse of the slam: instead of throwing them off you, nail them to
      // the floor at range. A rooted target is a free mortar, a free wall, or a
      // free ultimate — this is the button that makes Stone's slow shots land.
      id: 'stone_grasp',
      name: 'Stone Grasp',
      slot: 'utility',
      combat: HEAVY,
      kind: 'vortex',
      chiCost: 24,
      castTime: 0.4,
      recovery: 0.45,
      cooldown: 6,
      damage: 10,
      poiseDamage: 14,
      knockback: 0,
      radius: 9,
      pull: 10,
      status: { rootSeconds: 0.7, mark: { kind: 'pinned', seconds: 1.4, lock: true } },
      blurb: 'The ground grabs them and holds. Everything slow you own now lands.',
      hitstop: 0.0333333333,
    }],
    ultimate: [{
      id: 'quake_column',
      name: 'Quake Column',
      slot: 'ultimate',
      combat: ULTIMATE,
      kind: 'aoe',
      chiCost: 0,
      ultCost: 100,
      castTime: 1.6,
      recovery: 0.95,
      cooldown: 0,
      damage: 22,
      poiseDamage: 60,
      knockback: 8,
      // A shockwave around the caster. It used to cover the whole deck, which
      // ringed out entire teams at once; now it reaches the front zone across
      // the line, and the long wind-up gives time to back off or jump it.
      radius: 10,
      status: { knockup: 6 },
      blurb: 'The floor erupts around you. Reaches across the line, but they see it coming.',
      hitstop: 0.0333333333,
    },
    {
      // The quake is a close-range shockwave. This one is thrown and can be
      // walked out of — and pays for that with a crater that hits far harder and
      // launches whatever survives it. Aimed power against guaranteed pressure.
      id: 'colossus_fall',
      name: 'Colossus Fall',
      slot: 'ultimate',
      combat: ULTIMATE,
      kind: 'projectile',
      chiCost: 0,
      ultCost: 100,
      castTime: 1.3,
      recovery: 0.9,
      cooldown: 0,
      damage: 26,
      poiseDamage: 100,
      knockback: 10,
      projectile: {
        speed: 27,
        radius: 1.1,
        lifetime: 2.6,
        height: 1.4,
        gravity: 16,
        rise: 8,
        body: 'boulder',
      },
      onImpact: {
        radius: 7,
        damage: 20,
        poiseDamage: 100,
        knockback: 12,
        status: { knockup: 8 },
      },
      blurb: 'Drops a mountain where you aimed it. The crater is the real attack.',
      hitstop: 0.0333333333,
    }],
  },
});

/* ------------------------------------------------------------------ */
/* AIR — evasion and displacement. Wins by the edge, not by the bar.   */
/* ------------------------------------------------------------------ */

const AIR: ElementKit = kit({
  id: 'air',
  name: 'Gale',
  role: 'Skirmisher',
  identity: 'Lowest damage in the game. Highest chance you fall off the map.',
  color: 0x9fe6d0,
  colorDim: 0x2c4a45,
  // Still the fastest kit, but 1.18 let Gale kite Fire indefinitely — an 80/20
  // matchup that no amount of ability tuning could reach.
  moveSpeedScale: 1.1,
  poiseScale: 0.8,
  // The signature airbender trait. Apex goes as the SQUARE of this, so 1.3
  // takes Gale from 1.69u to 2.85u — high enough to clear projectiles that
  // nobody else can jump, and high enough that its hang time is a real
  // repositioning tool rather than a hop.
  jumpScale: 1.3,
  ratings: { damage: 44, range: 74, mobility: 96, control: 70 },
  options: {
    primary: [{
      id: 'air_blast',
      name: 'Wind Crescent',
      slot: 'primary',
      combat: LIGHT,
      kind: 'projectile',
      // A flat curved BLADE, not a ball, that starts as a needle and broadens
      // into a wide gust as it travels.
      //
      // Gale's numbers are deliberately unchanged from before the redesign, and
      // it is the one kit that gets no new mechanic here. Three separate
      // attempts to give this slot a multishot all wrecked the matchup table:
      // as double damage the fan won every matchup from 10u; priced down to be
      // fair it forced Gale to 7.5u, inside Ember's flame jet, where it lost
      // 87%; and as a one-hit volley the pure accuracy gain alone was worth
      // ~25 points of win rate. Any accuracy Gale gains is worth more than it
      // is to anyone else, because Gale already dictates the range every fight
      // happens at. Its identity is the silhouette and the shove.
      chiCost: 6,
      castTime: 0.07,
      recovery: 0.22,
      cooldown: 0,
      damage: 9,
      poiseDamage: 6,
      // Buffed 6.5 -> 8.4. The shove IS Gale's damage: it does not out-trade
      // anyone, it wins by where it leaves you standing, and on a rectangular
      // deck the short edges are close enough that this actually threatens.
      // (Pulling it to 7.0 was tried to curb Gale's kiting of slow kits and did
      // nothing measurable — Gale kites on footspeed, not the shove — so the
      // identity number stands.)
      knockback: 8.4,
      projectile: {
        speed: 38,
        radius: 0.26,
        lifetime: 1.3,
        height: 1.0,
        // ~0.2u wider by the time it reaches Gale's 13u home range: sharp in
        // your face, broad at the distance it actually wants to fight from.
        growth: 0.55,
        // A CURVED blade should fly on a curve. Gentle — at 13u it walks the
        // shot about a metre off the aim line, enough to catch someone who
        // sidestepped without making it hard to aim deliberately. Accuracy is
        // the most expensive thing you can hand Gale (see the note above), so
        // this is tuned to the low end and re-checked on the harness.
        curve: 3.5,
        body: 'crescent',
      },
      blurb: 'A crescent blade that broadens as it flies. Barely hurts. Shoves hard.',
      hitstop: 0.0333333333,
    },
    {
      // Gale's damage was never the point, so this option stops pretending: the
      // lowest dps of any primary in the game attached to the biggest shove.
      // Instant, wide, and it reaches nothing — you have to be in their face,
      // which for Gale means you are also one step from putting them off the deck.
      id: 'cyclone_sweep',
      name: 'Cyclone Sweep',
      slot: 'primary',
      combat: LIGHT,
      kind: 'arc',
      chiCost: 8,
      castTime: 0.1,
      recovery: 0.28,
      cooldown: 0,
      // 8 damage over 0.38s is ~21 dps: still the lowest primary in the game,
      // but at 6 the harness had every Gale holding this losing its own
      // matchups by 13 points. A shove has to come with SOMETHING attached.
      damage: 8,
      poiseDamage: 7,
      knockback: 11.5,
      range: 6.5,
      coneHalfAngle: 1.15,
      blurb: 'A spinning shove at close quarters. Almost no damage. Everything goes flying.',
      hitstop: 0.0333333333,
    }],
    secondary: [{
      id: 'air_shield',
      name: 'Air Shield',
      slot: 'secondary',
      combat: HEAVY,
      kind: 'guard',
      // A short, expensive window on a real cooldown. Held for 2.5s at 21 chi/s
      // it was simply always up, and Fire had no way through it at all.
      chiCost: 6,
      chiPerSecond: 26,
      castTime: 0.14,
      recovery: 0.34,
      cooldown: 2.4,
      maxChannel: 1.5,
      damage: 0,
      poiseDamage: 0,
      knockback: 0,
      reflect: true,
      blurb: 'Returns projectiles to sender. Useless against anyone in melee.',
    },
    {
      // Not a mirror — a headwind. Chip damage on a fast tick, and every tick
      // shoves them another step back, so a held stream walks them steadily
      // toward the rim. It is the shield's opposite: it does nothing about
      // incoming shots and everything about where the fight is happening.
      id: 'tempest',
      name: 'Tempest',
      slot: 'secondary',
      combat: HEAVY,
      kind: 'channel',
      chiCost: 6,
      chiPerSecond: 20,
      castTime: 0.16,
      recovery: 0.34,
      cooldown: 1.0,
      maxChannel: 2.0,
      // ~23 dps against the flame jet's 37, for the same chi — you are paying
      // the difference for the shove on every tick, and for giving up the only
      // reflector in the game.
      damage: 4.2,
      poiseDamage: 3,
      knockback: 4.6,
      range: 9.5,
      coneHalfAngle: 0.5,
      tickInterval: 0.18,
      blurb: 'A held headwind. Barely scratches — and walks them backwards off the deck.',
      hitstop: 0,
    }],
    utility: [{
      id: 'air_scooter',
      name: 'Air Scooter',
      slot: 'utility',
      combat: HEAVY,
      kind: 'dash',
      chiCost: 16,
      castTime: 0.05,
      recovery: 0.18,
      cooldown: 1.2,
      damage: 8,
      poiseDamage: 8,
      knockback: 7.8,
      range: 1.3,
      // The longest, fastest movement in the game.
      dashSpeed: 34,
      dashSeconds: 0.42,
      blurb: 'The fastest movement in the game. Reposition, then punish.',
      hitstop: 0.0333333333,
    },
    {
      // Gale's kit is horizontal; this is the vertical answer. A column of air
      // that throws them well above their own jump apex, where they cannot act,
      // cannot dodge and cannot steer — and where a crescent lands on a target
      // that has no say in it. Almost no damage of its own.
      id: 'updraft',
      name: 'Updraft',
      slot: 'utility',
      combat: HEAVY,
      kind: 'aoe',
      chiCost: 18,
      castTime: 0.22,
      recovery: 0.4,
      cooldown: 3.4,
      damage: 6,
      poiseDamage: 16,
      knockback: 4,
      radius: 5.0,
      status: { knockup: 10.5, mark: { kind: 'airborne', seconds: 1.3, lock: true } },
      blurb: 'Throws them straight up. They land where you decide, not where they want.',
      hitstop: 0.0333333333,
    }],
    ultimate: [{
      id: 'vacuum_vortex',
      name: 'Vacuum Vortex',
      slot: 'ultimate',
      combat: ULTIMATE,
      kind: 'vortex',
      chiCost: 0,
      ultCost: 100,
      castTime: 1.1,
      recovery: 0.7,
      cooldown: 0,
      // Low damage for an ultimate — the kill is the rim, not the number.
      damage: 20,
      poiseDamage: 100,
      knockback: 0,
      radius: 14,
      // Negative pull = a hard shove outward, straight toward the edge.
      pull: -26,
      status: { knockup: 5.5 },
      blurb: 'Blows everything away from you. Near the rim, it simply wins.',
      hitstop: 0.0333333333,
    },
    {
      // The vortex needs them near you and near the rim. This needs neither: a
      // rail of compressed air down the crosshair that hits for less than
      // Lightning does and shoves twice as hard as anything else in the game.
      // It is a ring-out from across the deck, if you can hold the line.
      id: 'razor_gale',
      name: 'Razor Gale',
      slot: 'ultimate',
      combat: ULTIMATE,
      kind: 'hitscan',
      chiCost: 0,
      ultCost: 100,
      castTime: 1.15,
      recovery: 0.7,
      cooldown: 0,
      damage: 26,
      poiseDamage: 100,
      knockback: 30,
      range: 40,
      blurb: 'A rail of wind down your crosshair. The damage is incidental — the distance is not.',
      hitstop: 0.0333333333,
    }],
  },
});

/* ------------------------------------------------------------------ */

const KITS: Record<ElementId, ElementKit> = {
  fire: FIRE,
  water: WATER,
  earth: EARTH,
  air: AIR,
};

export const PLAYABLE_ELEMENTS: ElementId[] = ['fire', 'water', 'earth', 'air'];

/* ------------------------------------------------------------------ */
/*  THE ARENA POOL                                                     */
/* ------------------------------------------------------------------ */

const kitAbility = (id: ElementId, abilityId: string): AbilityDef => {
  for (const options of Object.values(KITS[id].options)) {
    const def = options.find((d) => d.id === abilityId);
    if (def) return def;
  }
  throw new Error(`no ability ${abilityId}`);
};

/**
 * Ranged variants built for the pro-bending deck, where nobody crosses the
 * centre line: an element whose duel kit only had a dash or a point-blank burst
 * in a slot gets a shot it can throw across the zones instead.
 */
const ARENA_VARIANTS: [ElementId, AbilitySlot, AbilityDef][] = [
  ['fire', 'utility', {
    ...kitAbility('fire', 'fire_lance'), id: 'flare_volley', name: 'Flare Volley', slot: 'utility',
    chiCost: 16, cooldown: 3.5, damage: 9, knockback: 7.5, status: undefined,
    projectile: { speed: 42, radius: 0.34, lifetime: 1.4, height: 1.05, body: 'plasma' },
    blurb: 'A fast, flat fireball built to shove, not to burn.',
  }],
  ['earth', 'primary', {
    ...kitAbility('earth', 'rock_throw'), id: 'stone_disc', name: 'Stone Disc', combat: LIGHT,
    chiCost: 9, castTime: 0.18, recovery: 0.3, damage: 9.5, poiseDamage: 9, knockback: 6, onImpact: undefined,
    projectile: { speed: 30, radius: 0.5, lifetime: 1.6, height: 1.05, body: 'boulder' },
    blurb: 'A flat disc punched straight across the deck. The league classic.',
  }],
  ['earth', 'secondary', {
    ...kitAbility('earth', 'rock_throw'), id: 'disc_barrage', name: 'Slab Shot', slot: 'secondary',
    chiCost: 20, cooldown: 3, damage: 14, knockback: 9, onImpact: undefined,
    projectile: { speed: 26, radius: 0.62, lifetime: 1.8, height: 1.05, body: 'boulder' },
    blurb: 'A heavy slab that hits like a cart. Slow to throw, slow to dodge.',
  }],
  ['air', 'utility', {
    ...kitAbility('air', 'air_blast'), id: 'gale_lance', name: 'Gale Lance', slot: 'utility',
    chiCost: 15, cooldown: 4, damage: 6, knockback: 14,
    projectile: { ...kitAbility('air', 'air_blast').projectile!, speed: 46, lifetime: 1.1 },
    blurb: 'A spear of wind. Barely stings; sends them a zone back.',
  }],
  ['water', 'utility', {
    ...kitAbility('water', 'tide_bolt'), id: 'geyser_shot', name: 'Geyser Shot', slot: 'utility',
    chiCost: 15, cooldown: 3.5, damage: 8, knockback: 10,
    blurb: 'A hard jet of water from range. Shoves more than it hurts.',
  }],
  ['fire', 'secondary', {
    ...kitAbility('fire', 'cinder_fall'), id: 'comet_kick', name: 'Comet Kick', combat: HEAVY,
    chiCost: 22, castTime: 0.36, recovery: 0.42, cooldown: 3, damage: 15, poiseDamage: 16, knockback: 10.5,
    onImpact: undefined, hazard: undefined,
    projectile: { speed: 25, radius: 0.55, lifetime: 1.8, height: 1.05, body: 'plasma' },
    blurb: 'A wheel kick that throws a fireball the size of a melon. Slow, and it moves people.',
  }],
  ['water', 'secondary', {
    ...kitAbility('water', 'ice_shard'), id: 'hail_burst', name: 'Hail Burst', combat: LIGHT,
    chiCost: 12, castTime: 0.14, recovery: 0.26, cooldown: 0.9, damage: 7.5, poiseDamage: 7, knockback: 4.5,
    status: { slow: 0.8, slowSeconds: 0.8 },
    projectile: { speed: 38, radius: 0.3, lifetime: 1.3, height: 1.0, body: 'shard' },
    blurb: 'A quick spray of hail. Chips and slows, so the next shot lands.',
  }],
  ['earth', 'utility', {
    ...kitAbility('earth', 'rock_throw'), id: 'tremor_line', name: 'Tremor Line', slot: 'utility', combat: HEAVY,
    chiCost: 20, castTime: 0.3, recovery: 0.42, cooldown: 4.5, damage: 8, poiseDamage: 14, knockback: 5,
    onImpact: undefined, status: { knockup: 5.5, mark: { kind: 'airborne', seconds: 1.1 } },
    // Rolls along the floor: low enough that a jump clears it.
    projectile: { speed: 24, radius: 0.5, lifetime: 1.7, height: 0.35, body: 'boulder' },
    blurb: 'A ridge of stone that rolls along the deck and pops them up. Jump it or eat it.',
  }],
  ['air', 'primary', {
    ...kitAbility('air', 'air_blast'), id: 'wind_darts', name: 'Wind Darts',
    chiCost: 5, castTime: 0.06, recovery: 0.17, damage: 7.5, poiseDamage: 5, knockback: 8.4,
    projectile: { ...kitAbility('air', 'air_blast').projectile!, speed: 48, radius: 0.22, growth: 0.3, body: 'dart' },
    blurb: 'Tiny, fast and endless. Death by a thousand gusts.',
  }],
  // ---- team-combo setups: light on damage, built to be called.
  ['fire', 'utility', {
    ...kitAbility('fire', 'fire_lance'), id: 'searing_brand', name: 'Searing Brand', slot: 'utility', combat: HEAVY,
    chiCost: 16, castTime: 0.24, recovery: 0.36, cooldown: 5, damage: 6, poiseDamage: 8, knockback: 3,
    status: { burnSeconds: 2.5, mark: { kind: 'scorched', seconds: 3.5 } },
    projectile: { speed: 34, radius: 0.36, lifetime: 1.4, height: 1.05, body: 'plasma' },
    blurb: 'A brand of fire that sticks. Call it and a Gale turns it into Wildfire.',
  }],
  ['air', 'utility', {
    ...kitAbility('air', 'air_blast'), id: 'sky_hook', name: 'Sky Hook', slot: 'utility', combat: HEAVY,
    chiCost: 18, castTime: 0.26, recovery: 0.38, cooldown: 6, damage: 4, poiseDamage: 10, knockback: 2,
    status: { knockup: 9.5, mark: { kind: 'airborne', seconds: 1.3, lock: true } },
    projectile: { ...kitAbility('air', 'air_blast').projectile!, speed: 34, radius: 0.55, lifetime: 1.2, height: 0.4, growth: 0 },
    blurb: 'A hook of wind under their feet hangs them in the air. Call it: Sky Strike.',
  }],
  ['earth', 'utility', {
    ...kitAbility('earth', 'rock_throw'), id: 'stone_shackle', name: 'Stone Shackle', slot: 'utility', combat: HEAVY,
    chiCost: 20, castTime: 0.3, recovery: 0.4, cooldown: 7, damage: 5, poiseDamage: 8, knockback: 0, onImpact: undefined,
    status: { rootSeconds: 1.4, mark: { kind: 'pinned', seconds: 1.4, lock: true } },
    projectile: { speed: 26, radius: 0.55, lifetime: 1.5, height: 0.3, body: 'boulder' },
    blurb: 'Stone cuffs snap shut round their ankles from range. Call it, and a heavy hit Crushes.',
  }],
  ['water', 'ultimate', {
    ...kitAbility('water', 'tidal_coil'), id: 'tsunami_wall', name: 'Tsunami Wall', kind: 'projectile',
    castTime: 1.25, recovery: 0.85, damage: 18, poiseDamage: 80, knockback: 12,
    radius: undefined, pull: undefined, status: undefined,
    projectile: { speed: 16, radius: 1.5, lifetime: 2.4, height: 0.9, body: 'crescent', pierce: true },
    blurb: 'A wide, slow wall of water. Hard to sidestep, harder to stand in front of.',
  }],
];
/**
 * Ultimates made for the pro-bending deck. In a duel an ultimate is a damage
 * spike; here the score is ground and ring-outs, so every one of these is built
 * around SHOVING: a wide or piercing body with the knockback to move someone a
 * zone or two, on a cast long enough to see coming. Two per element, one
 * "wall" (a wide fan that is hard to step out of) and one "ram" (a single
 * heavy body that goes through the whole line).
 */
const ultShot = (def: Partial<AbilityDef> & Pick<AbilityDef, 'id' | 'name' | 'blurb' | 'projectile'>): AbilityDef => ({
  combat: ULTIMATE, slot: 'ultimate', kind: 'projectile', chiCost: 0, ultCost: 100,
  castTime: 1.1, recovery: 0.8, cooldown: 0, damage: 22, poiseDamage: 90, knockback: 15, hitstop: 0.05,
  ...def,
});

const LEAGUE_ULTIMATES: [ElementId, AbilityDef][] = [
  ['fire', ultShot({
    id: 'phoenix_volley', name: 'Phoenix Volley', castTime: 1.15, damage: 20, knockback: 13,
    spread: { count: 5, angle: 0.13 },
    projectile: { speed: 30, radius: 0.5, lifetime: 1.5, height: 1.1, body: 'plasma' },
    onImpact: { radius: 2.1, damage: 8, poiseDamage: 20, knockback: 9, status: { burnSeconds: 2 } },
    status: { burnSeconds: 3 },
    blurb: 'Fire wings, then five fireballs fanned across the deck. Each one bursts where it lands.',
  })],
  ['fire', ultShot({
    id: 'solar_ram', name: 'Solar Ram', castTime: 1.35, damage: 26, knockback: 19,
    projectile: { speed: 19, radius: 1.25, lifetime: 2.2, height: 1.1, body: 'plasma', pierce: true },
    status: { burnSeconds: 3 },
    blurb: 'A small sun pushed down the deck. Slow, and it takes everyone in its path back a zone.',
  })],
  ['water', ultShot({
    id: 'glacier_spear', name: 'Glacier Spear', castTime: 1.0, damage: 24, knockback: 16,
    projectile: { speed: 48, radius: 0.7, lifetime: 0.9, height: 1.05, body: 'shard', pierce: true },
    status: { rootSeconds: 1.1 },
    blurb: 'A spear of ice the length of a boat. Fast, pierces the line, and roots whoever survives it.',
  })],
  ['water', ultShot({
    id: 'triple_tide', name: 'Triple Tide', castTime: 1.2, damage: 18, knockback: 15,
    spread: { count: 3, angle: 0.24 },
    projectile: { speed: 22, radius: 1.0, lifetime: 1.9, height: 0.8, body: 'crescent', growth: 0.35 },
    status: { slow: 0.6, slowSeconds: 1.5 },
    blurb: 'Three rolling waves that spread to cover the whole deck. Nowhere dry to stand.',
  })],
  ['earth', ultShot({
    id: 'avalanche', name: 'Avalanche', castTime: 1.25, damage: 22, knockback: 14,
    spread: { count: 5, angle: 0.12 },
    projectile: { speed: 26, radius: 0.62, lifetime: 1.6, height: 1.0, body: 'boulder' },
    onImpact: { radius: 1.8, damage: 6, poiseDamage: 24, knockback: 7, status: { knockup: 4 } },
    blurb: 'Rips five boulders out of the deck and hurls them as one. Something is going to hit.',
  })],
  ['earth', ultShot({
    id: 'mountain_ram', name: 'Mountain Ram', castTime: 1.4, damage: 28, knockback: 20,
    projectile: { speed: 18, radius: 1.35, lifetime: 2.3, height: 0.75, body: 'boulder', pierce: true },
    status: { knockup: 5 },
    blurb: 'A slab the size of a house, rolled down the lane. It does not stop for people.',
  })],
  ['air', ultShot({
    id: 'cyclone_cannon', name: 'Cyclone Cannon', castTime: 1.05, damage: 16, knockback: 22,
    projectile: { speed: 34, radius: 0.6, lifetime: 1.3, height: 1.05, body: 'crescent', growth: 1.3, pierce: true },
    blurb: 'A tornado fired sideways. Barely bruises; throws the whole line off the deck.',
  })],
  ['air', ultShot({
    id: 'sky_splitter', name: 'Sky Splitter', castTime: 1.1, damage: 20, knockback: 14,
    spread: { count: 7, angle: 0.085 },
    projectile: { speed: 40, radius: 0.42, lifetime: 1.2, height: 1.1, body: 'crescent', curve: 0 },
    blurb: 'Seven wind blades in a wall. There is no gap; that is the point.',
  })],
];
for (const [id, def] of LEAGUE_ULTIMATES) ARENA_VARIANTS.push([id, 'ultimate', def]);

/**
 * Techniques nobody walks into the league holding: a bender only gets these by
 * learning them on the Moves screen. Each one trades something away (range,
 * chi, damage) for a trick the staples do not have.
 */
const TRAINABLE_MOVES: [ElementId, AbilitySlot, AbilityDef][] = [
  ['fire', 'primary', {
    ...kitAbility('fire', 'fire_bolt'), id: 'ember_spray', name: 'Ember Spray',
    chiCost: 8, damage: 4.5, poiseDamage: 4, knockback: 4.2, spread: { count: 3, angle: 0.16 },
    projectile: { speed: 36, radius: 0.24, lifetime: 1.1, height: 1.05, body: 'plasma' },
    status: { burnSeconds: 1 },
    blurb: 'Three sparks in a fan. Weak alone, but something always catches.',
  }],
  ['fire', 'utility', {
    ...kitAbility('fire', 'fire_lance'), id: 'heat_wave', name: 'Heat Wave', slot: 'utility', combat: HEAVY,
    chiCost: 22, castTime: 0.34, recovery: 0.4, cooldown: 5, damage: 7, poiseDamage: 14, knockback: 12,
    projectile: { speed: 22, radius: 1.1, lifetime: 1.5, height: 1.0, body: 'crescent', growth: 0.5, pierce: true },
    status: { burnSeconds: 1.5 },
    blurb: 'A rolling wall of hot air that shoves the whole line back a step.',
  }],
  ['water', 'primary', {
    ...kitAbility('water', 'ice_shard'), id: 'ice_needles', name: 'Ice Needles', slot: 'primary', combat: LIGHT,
    chiCost: 7, castTime: 0.08, recovery: 0.2, cooldown: 0, damage: 4, poiseDamage: 4, knockback: 3.5,
    spread: { count: 2, angle: 0.06 }, status: { frost: true },
    projectile: { speed: 50, radius: 0.2, lifetime: 1.1, height: 1.05, body: 'shard' },
    blurb: 'Twin needles of ice. Three frosted hits and they freeze in place.',
  }],
  ['water', 'utility', {
    ...kitAbility('water', 'tide_bolt'), id: 'undertow', name: 'Undertow', slot: 'utility', combat: HEAVY,
    chiCost: 18, castTime: 0.3, recovery: 0.38, cooldown: 5, damage: 5, poiseDamage: 10, knockback: 3,
    projectile: { speed: 26, radius: 0.7, lifetime: 1.5, height: 0.35, body: 'crescent' },
    status: { rootSeconds: 0.9 },
    blurb: 'A low wave that grabs the ankles. Rooted benders are sitting ducks.',
  }],
  ['earth', 'primary', {
    ...kitAbility('earth', 'rock_throw'), id: 'pebble_spray', name: 'Gravel Spray', combat: LIGHT,
    chiCost: 9, castTime: 0.16, recovery: 0.3, cooldown: 0, damage: 4, poiseDamage: 5, knockback: 3.6, onImpact: undefined,
    spread: { count: 4, angle: 0.1 },
    projectile: { speed: 34, radius: 0.24, lifetime: 1.2, height: 1.0, body: 'boulder' },
    blurb: 'A handful of gravel thrown hard. Hard to dodge, easy to shrug off.',
  }],
  ['earth', 'secondary', {
    ...kitAbility('earth', 'rock_throw'), id: 'boulder_bowl', name: 'Boulder Bowl', slot: 'secondary', combat: HEAVY,
    chiCost: 24, castTime: 0.42, recovery: 0.45, cooldown: 4, damage: 13, poiseDamage: 18, knockback: 11, onImpact: undefined,
    projectile: { speed: 20, radius: 0.85, lifetime: 2.0, height: 0.6, body: 'boulder', pierce: true },
    blurb: 'Bowls a boulder down the lane like it is a fairground game. Strike.',
  }],
  ['air', 'secondary', {
    ...kitAbility('air', 'air_blast'), id: 'twin_gust', name: 'Twin Gust', slot: 'secondary', combat: HEAVY,
    chiCost: 18, castTime: 0.22, recovery: 0.34, cooldown: 2.5, damage: 8, poiseDamage: 10, knockback: 10,
    spread: { count: 2, angle: 0.12 },
    projectile: { ...kitAbility('air', 'air_blast').projectile!, speed: 40, lifetime: 1.2 },
    blurb: 'A gust from each palm. Covers both sides of a dodge.',
  }],
  ['air', 'utility', {
    ...kitAbility('air', 'air_blast'), id: 'updraft', name: 'Updraft', slot: 'utility', combat: HEAVY,
    chiCost: 16, castTime: 0.26, recovery: 0.36, cooldown: 4.5, damage: 4, poiseDamage: 12, knockback: 6,
    status: { knockup: 7 },
    projectile: { ...kitAbility('air', 'air_blast').projectile!, speed: 36, radius: 0.6, lifetime: 1.2, height: 0.4 },
    blurb: 'A column of wind under their feet. Airborne benders cannot dodge.',
  }],
  ['air', 'utility', {
    ...kitAbility('air', 'air_blast'), id: 'slipstream', name: 'Slipstream', slot: 'utility',
    chiCost: 10, castTime: 0.1, recovery: 0.2, cooldown: 2.2, damage: 3, poiseDamage: 3, knockback: 9,
    projectile: { ...kitAbility('air', 'air_blast').projectile!, speed: 56, radius: 0.28, lifetime: 0.9, body: 'dart' },
    blurb: 'Cheap, quick and on a short cooldown. A nudge you can throw all round.',
  }],
];

/**
 * Trick techniques: each one leans on a mechanic the staples barely touch —
 * shots that bend, lobs that leave the ground dangerous, strings that end in
 * a bang, slow things that creep across the deck — so learning one changes how
 * a bender plays, not just how hard they hit.
 */
const trick = (id: ElementId, base: string, def: Partial<AbilityDef> & Pick<AbilityDef, 'id' | 'name' | 'slot' | 'blurb'>): AbilityDef => ({
  ...kitAbility(id, base), kind: 'projectile', onImpact: undefined, hazard: undefined, status: undefined, spread: undefined, chain: undefined, ...def,
});
const TRICK_MOVES: [ElementId, AbilitySlot, AbilityDef][] = [
  // ---- fire
  ['fire', 'primary', trick('fire', 'fire_bolt', {
    id: 'hook_flare', name: 'Hook Flare', slot: 'primary', combat: LIGHT,
    chiCost: 7, castTime: 0.1, recovery: 0.24, cooldown: 0, damage: 8, poiseDamage: 5, knockback: 4.5,
    projectile: { speed: 30, radius: 0.3, lifetime: 1.5, height: 1.05, body: 'plasma', curve: 16 },
    blurb: 'A fireball with spin on it. It bends right, straight into the dodge.',
  })],
  ['fire', 'secondary', trick('fire', 'cinder_fall', {
    id: 'lava_mortar', name: 'Lava Mortar', slot: 'secondary', combat: HEAVY,
    chiCost: 24, castTime: 0.4, recovery: 0.45, cooldown: 4.5, damage: 10, poiseDamage: 12, knockback: 6,
    projectile: { speed: 22, radius: 0.55, lifetime: 2, height: 1.2, gravity: 22, rise: 7, body: 'boulder' },
    onImpact: { radius: 2.2, damage: 6, poiseDamage: 10, knockback: 7 },
    hazard: { radius: 2.2, dps: 5, seconds: 3.2, status: { burnSeconds: 1 } },
    blurb: 'Lobs a glob of molten rock sky-high. Where it lands, nobody stands for three seconds.',
  })],
  ['fire', 'utility', trick('fire', 'fire_bolt', {
    id: 'firecracker_string', name: 'Firecracker String', slot: 'utility', combat: LIGHT,
    chiCost: 5, castTime: 0.07, recovery: 0.16, cooldown: 0, damage: 4, poiseDamage: 3, knockback: 2.5, chainWindow: 0.5,
    projectile: { speed: 40, radius: 0.24, lifetime: 1.2, height: 1.05, body: 'dart' },
    chain: [
      { name: 'Pop', hand: 1, chiCost: 5, castTime: 0.07, recovery: 0.16, damage: 4, poiseDamage: 3, knockback: 2.5, projectile: { speed: 40, radius: 0.24, lifetime: 1.2, height: 1.05, body: 'dart' } },
      { name: 'Pop pop', hand: -1, chiCost: 5, castTime: 0.07, recovery: 0.16, damage: 4, poiseDamage: 3, knockback: 2.5, projectile: { speed: 40, radius: 0.24, lifetime: 1.2, height: 1.05, body: 'dart', curve: -10 } },
      { name: 'BANG', hand: 1, chiCost: 14, castTime: 0.26, recovery: 0.4, damage: 11, poiseDamage: 16, knockback: 12, projectile: { speed: 30, radius: 0.5, lifetime: 1.4, height: 1.05, body: 'plasma' }, status: { burnSeconds: 1.5 } },
    ],
    blurb: 'Pop, pop, BANG. Two cheap sparks, then one that sends them a zone back.',
  })],
  ['fire', 'ultimate', ultShot({
    id: 'meteor_shower', name: 'Meteor Shower', castTime: 1.2, damage: 14, knockback: 12,
    spread: { count: 6, angle: 0.16 },
    projectile: { speed: 24, radius: 0.55, lifetime: 2.2, height: 1.4, gravity: 20, rise: 9, body: 'boulder' },
    onImpact: { radius: 2.3, damage: 9, poiseDamage: 30, knockback: 11, status: { burnSeconds: 2 } },
    hazard: { radius: 1.8, dps: 4, seconds: 2.5, status: { burnSeconds: 1 } },
    blurb: 'Six burning rocks thrown at the sky. What goes up lands on their whole zone, on fire.',
  })],
  // ---- water
  ['water', 'primary', trick('water', 'tide_bolt', {
    id: 'eel_shot', name: 'Eel Shot', slot: 'primary', combat: LIGHT,
    chiCost: 7, castTime: 0.1, recovery: 0.24, cooldown: 0, damage: 7.5, poiseDamage: 5, knockback: 5,
    projectile: { speed: 32, radius: 0.28, lifetime: 1.5, height: 1.0, body: 'crescent', curve: -15 },
    status: { slow: 0.85, slowSeconds: 0.6 },
    blurb: 'A ribbon of water that swims left mid-flight. Slippery, like its name.',
  })],
  ['water', 'secondary', trick('water', 'tide_bolt', {
    id: 'puddle_bomb', name: 'Puddle Bomb', slot: 'secondary', combat: HEAVY,
    chiCost: 18, castTime: 0.32, recovery: 0.4, cooldown: 3.5, damage: 8, poiseDamage: 10, knockback: 6,
    projectile: { speed: 22, radius: 0.5, lifetime: 2, height: 1.1, gravity: 20, rise: 6.5, body: 'plasma' },
    onImpact: { radius: 2.0, damage: 5, poiseDamage: 8, knockback: 6, status: { slow: 0.6, slowSeconds: 1.2 } },
    hazard: { radius: 2.4, dps: 1, seconds: 3.5, status: { slow: 0.55, slowSeconds: 0.5 } },
    blurb: 'A water balloon the size of a pig. Leaves a slick that turns sprinters into shufflers.',
  })],
  ['water', 'utility', trick('water', 'ice_shard', {
    id: 'frost_mine', name: 'Frost Mine', slot: 'utility', combat: HEAVY,
    chiCost: 16, castTime: 0.24, recovery: 0.34, cooldown: 4, damage: 6, poiseDamage: 12, knockback: 3,
    projectile: { speed: 11, radius: 1.05, lifetime: 3, height: 0.6, body: 'shard', pierce: true },
    status: { rootSeconds: 1.2, frost: true },
    blurb: 'A floating lump of ice that drifts across the deck at walking pace. Touch it and you are stuck.',
  })],
  ['water', 'ultimate', ultShot({
    id: 'hailstorm', name: 'Hailstorm', castTime: 1.15, damage: 12, knockback: 10,
    spread: { count: 9, angle: 0.09 },
    projectile: { speed: 24, radius: 0.45, lifetime: 2.2, height: 1.4, gravity: 20, rise: 8, body: 'shard' },
    onImpact: { radius: 1.6, damage: 6, poiseDamage: 24, knockback: 8, status: { frost: true, slow: 0.6, slowSeconds: 1.5 } },
    status: { rootSeconds: 0.8 },
    blurb: 'Nine hailstones tossed up and raining down on their zone. Bring an umbrella. It will not help.',
  })],
  // ---- earth
  ['earth', 'primary', trick('earth', 'rock_throw', {
    id: 'skipping_stones', name: 'Skipping Stones', slot: 'primary', combat: LIGHT,
    chiCost: 6, castTime: 0.12, recovery: 0.22, cooldown: 0, damage: 6, poiseDamage: 5, knockback: 3.5, chainWindow: 0.55,
    projectile: { speed: 34, radius: 0.34, lifetime: 1.5, height: 0.9, body: 'boulder' },
    chain: [
      { name: 'Skip', hand: 1, chiCost: 6, castTime: 0.12, recovery: 0.22, damage: 6, poiseDamage: 5, knockback: 3.5, projectile: { speed: 34, radius: 0.34, lifetime: 1.5, height: 0.9, body: 'boulder', curve: 9 } },
      { name: 'Skip', hand: -1, chiCost: 6, castTime: 0.12, recovery: 0.22, damage: 6, poiseDamage: 5, knockback: 3.5, projectile: { speed: 34, radius: 0.34, lifetime: 1.5, height: 0.9, body: 'boulder', curve: -9 } },
      { name: 'SPLASH', hand: 1, chiCost: 12, castTime: 0.28, recovery: 0.42, damage: 12, poiseDamage: 18, knockback: 10, projectile: { speed: 26, radius: 0.6, lifetime: 1.6, height: 0.9, body: 'boulder' }, status: { knockup: 4 } },
    ],
    blurb: 'Two flat stones curling in from either side, then a big one straight down the middle.',
  })],
  ['earth', 'secondary', trick('earth', 'rock_throw', {
    id: 'catapult', name: 'Catapult', slot: 'secondary', combat: HEAVY,
    chiCost: 24, castTime: 0.44, recovery: 0.46, cooldown: 4, damage: 13, poiseDamage: 20, knockback: 9,
    projectile: { speed: 22, radius: 0.8, lifetime: 2.2, height: 1.3, gravity: 21, rise: 7.5, body: 'boulder' },
    onImpact: { radius: 2.4, damage: 7, poiseDamage: 20, knockback: 9, status: { knockup: 5 } },
    blurb: 'Kicks a boulder over their heads and drops it on their zone. Walls do not help.',
  })],
  ['earth', 'utility', trick('earth', 'rock_throw', {
    id: 'quicksand', name: 'Quicksand', slot: 'utility', combat: HEAVY,
    chiCost: 18, castTime: 0.3, recovery: 0.38, cooldown: 5, damage: 4, poiseDamage: 8, knockback: 2,
    projectile: { speed: 22, radius: 0.5, lifetime: 2, height: 1.1, gravity: 20, rise: 6.5, body: 'boulder' },
    hazard: { radius: 2.6, dps: 0.8, seconds: 4, status: { slow: 0.45, slowSeconds: 0.5 } },
    blurb: 'Turns a patch of their zone to soup. Good luck dodging knee-deep in mud.',
  })],
  ['earth', 'ultimate', ultShot({
    id: 'landslide', name: 'Landslide', castTime: 1.3, damage: 20, knockback: 17,
    spread: { count: 3, angle: 0.22 },
    projectile: { speed: 17, radius: 1.0, lifetime: 2.4, height: 0.4, body: 'boulder', pierce: true },
    status: { knockup: 6 },
    blurb: 'Three rolling hills set loose down the deck. Jump one if you can. You cannot jump three.',
  })],
  // ---- air
  ['air', 'primary', trick('air', 'air_blast', {
    id: 'hook_gust', name: 'Hook Gust', slot: 'primary', combat: LIGHT,
    chiCost: 6, castTime: 0.08, recovery: 0.2, cooldown: 0, damage: 6.5, poiseDamage: 4, knockback: 8,
    projectile: { ...kitAbility('air', 'air_blast').projectile!, speed: 38, radius: 0.32, lifetime: 1.4, body: 'crescent', curve: 20 },
    blurb: 'A curling gust that swings in from the side. Hard to read, harder to stand against.',
  })],
  ['air', 'secondary', trick('air', 'air_blast', {
    id: 'dust_devil', name: 'Dust Devil', slot: 'secondary', combat: HEAVY,
    chiCost: 22, castTime: 0.34, recovery: 0.42, cooldown: 4.5, damage: 7, poiseDamage: 14, knockback: 13,
    projectile: { speed: 15, radius: 0.75, lifetime: 2.4, height: 0.9, body: 'crescent', growth: 0.6, pierce: true },
    status: { knockup: 4 },
    blurb: 'A little tornado that wanders across the deck, growing as it goes. Get out of its way.',
  })],
  ['air', 'utility', trick('air', 'air_blast', {
    id: 'pincer_winds', name: 'Pincer Winds', slot: 'utility', combat: LIGHT,
    chiCost: 8, castTime: 0.1, recovery: 0.22, cooldown: 0, damage: 5, poiseDamage: 4, knockback: 9, chainWindow: 0.6,
    projectile: { ...kitAbility('air', 'air_blast').projectile!, speed: 40, radius: 0.34, lifetime: 1.3, body: 'crescent' },
    chain: [
      { name: 'Left hook', hand: -1, chiCost: 8, castTime: 0.1, recovery: 0.22, damage: 5, poiseDamage: 4, knockback: 9, projectile: { speed: 40, radius: 0.34, lifetime: 1.3, height: 1.05, body: 'crescent', curve: 22 } },
      { name: 'Right hook', hand: 1, chiCost: 8, castTime: 0.1, recovery: 0.22, damage: 5, poiseDamage: 4, knockback: 9, projectile: { speed: 40, radius: 0.34, lifetime: 1.3, height: 1.05, body: 'crescent', curve: -22 } },
    ],
    blurb: 'One gust hooks in from the left, the next from the right. Dodge one, walk into the other.',
  })],
  ['air', 'ultimate', ultShot({
    id: 'twister_parade', name: 'Twister Parade', castTime: 1.15, damage: 14, knockback: 18,
    spread: { count: 3, angle: 0.3 },
    projectile: { speed: 11, radius: 0.7, lifetime: 3.2, height: 0.9, body: 'crescent', growth: 0.6, pierce: true },
    status: { knockup: 5 },
    blurb: 'Three tornadoes marching across the deck side by side. The crowd ducks. So should they.',
  })],
];
for (const entry of TRICK_MOVES) TRAINABLE_MOVES.push(entry);
for (const entry of TRAINABLE_MOVES) ARENA_VARIANTS.push(entry);


for (const [id, slot, def] of ARENA_VARIANTS) KITS[id].options[slot].push(def);

/* ------------------------------------------------------------------ */
/*  THE FIVE-HIT COMBO                                                 */
/* ------------------------------------------------------------------ */

/**
 * Every basic move (the primary slot) is a five-press combo, not one throw on
 * repeat: lead hand, kick, rear hand, spinning kick, then a finishing kick
 * that sends a heavier shot. Moves that already had a three-press chain keep
 * their own opener, second hand and payoff; the kicks slot in between.
 *
 * The four set-up presses hit a little lighter than the old single throw and
 * the finisher much harder, so a completed combo deals about what five plain
 * throws did — the reward is the stagger and the shove at the end, which you
 * lose if you are knocked out of the rhythm.
 *
 * Hands follow the sim's convention (+1 is the rig's left side): the opener
 * leaves the right hand, the third press the left.
 */
const FINISHER_NAME: Record<ElementId, string> = {
  fire: 'Blazing Kick',
  water: 'Crashing Wave Kick',
  earth: 'Rockfall Stomp',
  air: 'Gale Kick',
};
const COMBO_SETUP = 0.92;

const stepFromDef = (def: AbilityDef): ChainStep => ({
  name: def.name,
  chiCost: def.chiCost,
  castTime: def.castTime,
  recovery: def.recovery,
  damage: def.damage,
  poiseDamage: def.poiseDamage,
  knockback: def.knockback,
  projectile: def.projectile,
  spread: def.spread,
  status: def.status,
});

const round1 = (v: number): number => Math.round(v * 10) / 10;

/**
 * A kick needs longer on screen than a jab or nobody sees the leg. Slower
 * presses scale their damage with the extra time, so the combo's damage per
 * second stays where the move's own numbers put it.
 */
const kickTiming = (s: ChainStep, cast: number, recovery: number): Pick<ChainStep, 'castTime' | 'recovery' | 'damage'> => {
  const castTime = Math.max(s.castTime, cast), rec = Math.max(s.recovery, recovery);
  const stretch = (castTime + rec) / (s.castTime + s.recovery);
  return { castTime, recovery: rec, damage: round1(s.damage * (1 + (stretch - 1) * 0.6)) };
};

const comboize = (element: ElementId, def: AbilityDef): void => {
  if (def.studioSequence || (def.chain && def.chain.length >= 5)) return;
  const had = def.chain && def.chain.length > 0 ? def.chain : null;
  const lighter = (s: ChainStep): ChainStep => had ? s : {
    ...s, damage: round1(s.damage * COMBO_SETUP), poiseDamage: round1(s.poiseDamage * COMBO_SETUP),
  };
  const lead = lighter(had ? had[0] : stepFromDef(def));
  const rear = had && had.length > 1 ? had[1] : lead;
  const finisher: ChainStep = had && had.length > 2 ? { ...had[had.length - 1] } : {
    ...lead,
    name: FINISHER_NAME[element],
    chiCost: Math.round(def.chiCost * 1.4),
    castTime: def.castTime + 0.06,
    recovery: def.recovery + 0.1,
    damage: round1(def.damage * 1.6),
    poiseDamage: round1(def.poiseDamage * 1.8),
    knockback: round1(def.knockback * 1.6),
    projectile: def.projectile && {
      ...def.projectile,
      radius: def.projectile.radius * 1.35,
      speed: def.projectile.speed * 1.05,
    },
  };
  def.chain = [
    { ...lead, hand: -1 },
    { ...lead, name: 'Snap Kick', hand: -1, ...kickTiming(lead, 0.15, 0.3) },
    { ...rear, hand: 1 },
    { ...rear, name: 'Spinning Kick', hand: 1, ...kickTiming(rear, 0.19, 0.34) },
    { ...finisher, hand: -1, ...kickTiming(finisher, 0.22, 0.42) },
  ];
  def.chainWindow ??= 0.6;
  // The headline numbers mirror the opener (see Fire Fan).
  def.damage = lead.damage;
  def.poiseDamage = lead.poiseDamage;
};

for (const id of PLAYABLE_ELEMENTS) for (const def of KITS[id].options.primary) comboize(id, def);

/**
 * What a league bender can walk onto the deck holding: the ranged half of each
 * kit plus the arena variants. Point-blank moves (dashes, self-centred bursts,
 * short lashes) whiff from behind a zone line, so they never make the list.
 * The first entry in each slot is the league staple.
 */
export const ARENA_POOL: Record<ElementId, Record<AbilitySlot, string[]>> = {
  fire: {
    primary: ['fire_bolt', 'fire_lance'],
    secondary: ['cinder_fall', 'comet_kick', 'flame_jet'],
    utility: ['flare_volley', 'searing_brand'],
    ultimate: ['lightning', 'dragon_breath', 'phoenix_volley', 'solar_ram'],
  },
  water: {
    primary: ['tide_bolt', 'water_whip'],
    secondary: ['ice_shard', 'hail_burst', 'riptide'],
    utility: ['geyser_shot', 'healing_flow', 'frost_line'],
    ultimate: ['tidal_coil', 'tsunami_wall', 'glacier_spear', 'triple_tide'],
  },
  earth: {
    primary: ['stone_disc', 'rock_throw'],
    secondary: ['disc_barrage', 'earth_wall'],
    utility: ['stone_grasp', 'tremor_line', 'stone_shackle'],
    ultimate: ['colossus_fall', 'quake_column', 'avalanche', 'mountain_ram'],
  },
  air: {
    primary: ['air_blast', 'wind_darts'],
    secondary: ['tempest', 'air_shield'],
    utility: ['gale_lance', 'sky_hook'],
    ultimate: ['razor_gale', 'vacuum_vortex', 'cyclone_cannon', 'sky_splitter'],
  },
};

/**
 * Everything a league bender can learn on the Moves screen: the arena pool plus
 * the trainable techniques. Kept apart from ARENA_POOL so generated benders'
 * movesets do not reshuffle every time a technique is added.
 */
export const MOVE_BOOK: Record<ElementId, Record<AbilitySlot, string[]>> = (() => {
  const out = {} as Record<ElementId, Record<AbilitySlot, string[]>>;
  for (const id of Object.keys(ARENA_POOL) as ElementId[]) {
    out[id] = { primary: [...ARENA_POOL[id].primary], secondary: [...ARENA_POOL[id].secondary], utility: [...ARENA_POOL[id].utility], ultimate: [...ARENA_POOL[id].ultimate] };
  }
  for (const [id, slot, def] of TRAINABLE_MOVES) out[id][slot].push(def.id);
  return out;
})();

/**
 * A bender's moveset. A stable seed means the same bender always brings the
 * same moves. The staple turns up only ~30% of the time: when most of the
 * league walked out with the same four moves, every opponent fought the same
 * fight. Half the time it is another arena-pool option, and ~20% of the time a
 * trainable technique the bender arrived already knowing.
 */
export const arenaLoadout = (id: ElementId, seed: number): Loadout => {
  const out = {} as Loadout;
  let h = seed >>> 0;
  for (const slot of ABILITY_SLOTS) {
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    const pool = ARENA_POOL[id][slot];
    const book = MOVE_BOOK[id][slot].slice(pool.length);
    const roll = h % 10;
    const pick = h >>> 8;
    if (roll < 3) out[slot] = pool[0];
    else if (roll < 8 && pool.length > 1) out[slot] = pool[1 + (pick % (pool.length - 1))];
    else if (book.length) out[slot] = book[pick % book.length];
    else out[slot] = pool[pick % pool.length];
  }
  return out;
};

/** The pre-overhaul roll (staple 60%), kept so benders in older saves keep the moves they arrived with. */
export const legacyArenaLoadout = (id: ElementId, seed: number): Loadout => {
  const out = {} as Loadout;
  let h = seed >>> 0;
  for (const slot of ABILITY_SLOTS) {
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    const pool = ARENA_POOL[id][slot];
    out[slot] = h % 10 < 6 || pool.length === 1 ? pool[0] : pool[1 + ((h >>> 8) % (pool.length - 1))];
  }
  return out;
};

/**
 * THE EMPTY TEMPLATE. A Move Studio move whose gameplay template is "authored"
 * borrows nothing: no projectile, no sweep, no cost, no cooldown and — this is
 * the part creators kept tripping over — no visual effects of its own. The move
 * is exactly the poses and the hitboxes its author placed, and nothing else
 * turns up alongside them.
 *
 * Deliberately NOT a member of any kit: it is a studio starting point, never
 * something a fighter can walk into the arena holding.
 */
export const AUTHORED_TEMPLATE: AbilityDef = {
  id: 'authored',
  name: 'None · my effects only',
  slot: 'primary',
  combat: LIGHT,
  kind: 'authored',
  chiCost: 0,
  castTime: 0.2,
  recovery: 0.2,
  cooldown: 0,
  damage: 0,
  poiseDamage: 0,
  knockback: 0,
  blurb: 'No built-in behavior. Your effect hitboxes are the whole attack.',
};

export const getKit = (id: ElementId): ElementKit => KITS[id];

/** The DEFAULT ability in a slot. Use `abilityOf` for a specific fighter. */
export const getAbility = (id: ElementId, slot: AbilitySlot): AbilityDef =>
  KITS[id].abilities[slot];

/** Everything the discipline can bind to one button. */
export const slotOptions = (id: ElementId, slot: AbilitySlot): AbilityDef[] =>
  KITS[id].options[slot];

export const abilityById = (id: ElementId, abilityId: string): AbilityDef | undefined => {
  for (const slot of ABILITY_SLOTS) {
    const found = KITS[id].options[slot].find((def) => def.id === abilityId);
    if (found) return found;
  }
  return undefined;
};

export const defaultLoadout = (id: ElementId): Loadout => ({
  primary: KITS[id].abilities.primary.id,
  secondary: KITS[id].abilities.secondary.id,
  utility: KITS[id].abilities.utility.id,
  ultimate: KITS[id].abilities.ultimate.id,
});

/**
 * Coerces anything loadout-shaped into a valid one for this element. Saved
 * loadouts outlive the ability list they were written against, so an unknown or
 * mis-slotted id falls back to the default rather than leaving a fighter
 * holding a button that does nothing.
 */
export const normalizeLoadout = (id: ElementId, partial?: Partial<Loadout>): Loadout => {
  const out = defaultLoadout(id);
  if (!partial) return out;
  for (const slot of ABILITY_SLOTS) {
    const wanted = partial[slot];
    if (wanted && KITS[id].options[slot].some((def) => def.id === wanted)) out[slot] = wanted;
  }
  return out;
};

/** `rand` is injected so the sim and the harness stay free of Math.random. */
export const randomLoadout = (id: ElementId, rand: () => number): Loadout => {
  const out = {} as Loadout;
  for (const slot of ABILITY_SLOTS) {
    const opts = KITS[id].options[slot];
    out[slot] = opts[Math.min(opts.length - 1, Math.floor(rand() * opts.length))].id;
  }
  return out;
};

/**
 * The ability a specific fighter has equipped in a slot. Everything in the sim
 * and the renderer resolves through this — `getAbility` only ever describes the
 * default kit, which is not what anyone is actually holding.
 */
export const abilityOf = (owner: LoadoutOwner, slot: AbilitySlot): AbilityDef =>
  abilityById(owner.element, owner.loadout[slot]) ?? KITS[owner.element].abilities[slot];

/** The equipped ability driving a fighter's current cast, if any. */
export const activeAbilityOf = (
  owner: LoadoutOwner,
  abilityId: string | null,
): AbilityDef | null => {
  if (!abilityId) return null;
  for (const slot of ABILITY_SLOTS) {
    const def = abilityOf(owner, slot);
    if (def.id === abilityId) return studioStepOf(owner, def);
  }
  return null;
};

/**
 * Resolves a chained ability to the definition for one specific press.
 *
 * The sim only ever handles fully-resolved AbilityDefs, so every consumer —
 * cast logic, the projectile spawner, the VFX layer, the harness — sees a
 * normal ability and never has to know the chain exists. Unchained abilities
 * pass straight through.
 */
export const chainStepOf = (def: AbilityDef, index: number): AbilityDef => {
  const chain = def.chain;
  if (!chain || chain.length === 0) return def;
  const step = chain[((index % chain.length) + chain.length) % chain.length];
  const finisher = index % chain.length === chain.length - 1;
  return { ...def, ...step, combat: finisher ? HEAVY : def.combat,
    hitstop: finisher ? HEAVY.hitstop : LIGHT.hitstop };
};

export const ABILITY_SLOTS: AbilitySlot[] = ['primary', 'secondary', 'utility', 'ultimate'];

/** Human-readable binding per slot, for menus and the HUD. */
export const SLOT_KEYS: Record<AbilitySlot, string> = {
  primary: 'LMB',
  secondary: 'RMB',
  utility: 'E',
  ultimate: 'Q',
};

/** Resolve the current combo piece without changing the equipped move ID. */
export const studioStepOf=(owner:LoadoutOwner,def:AbilityDef):AbilityDef=>
 def.studioSequence?.[owner.studioBeat??0]?.definition??def;
