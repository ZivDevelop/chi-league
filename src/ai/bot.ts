import { ARENA, FIGHTER, distanceToDrop } from '@/data/arena';
import { COMBO, favouredMark } from '@/data/combos';
import { openCallFor } from '@/sim/marks';
import { clutchRadius } from '@/sim/zones';
import { abilityOf, type AbilityDef, type ElementId } from '@/data/elements';
import { BUTTON, emptyCommand, type InputCommand } from '@/input/command';
import { blockedByWall } from '@/sim/obstacles';
import { hostile } from "@/sim/context";
import type { Fighter } from "@/sim/types";
import { random, randomSpread, type RngState } from '@/sim/rng';
import { TICK_RATE, type FighterId, type WorldState } from '@/sim/types';

/** The last ticks of an ultimate's windup, when the aim is set and readable. */
const ULT_AIM_FREEZE_TICKS = 6;
import { dirToYaw } from '@/sim/vec';
import {
  DEFAULT_PERSONALITY,
  TIERS,
  type BotTier,
  type Difficulty,
  type Personality,
} from './tiers';

/** How far a point is from a lethal edge: the short ends, or the clutch ring's rim. */
const edgeGap = (world: WorldState, x: number, z: number): number => {
  const ring = clutchRadius(world);
  return ring > 0 ? Math.min(distanceToDrop(z), ring - Math.hypot(x, z)) : distanceToDrop(z);
};

/** The range band each kit fights from. Everything else bends around this. */
const HOME_RANGE: Record<ElementId, number> = {
  fire: 10.5,
  // Tide's whip only reaches 8u, so its home is now inside that. It still has
  // Ice Shard for the times it gets pushed out.
  water: 7,
  earth: 8.5,
  // Gale's fan shares one hit between its blades, so its damage no longer
  // varies with range and it can go back to fighting from the edge of the
  // arena. At 7.5 it stood inside Ember's flame jet and lost ~87% of everything.
  air: 13,
};

/**
 * A bot is just another producer of InputCommand — it plays through exactly the
 * same interface a human does, with no privileged access to the world state it
 * could not observe on screen.
 *
 * Its structure is deliberately a range-band policy rather than a behaviour
 * tree: in a 1v1 duel, almost every decision reduces to "am I at the distance
 * my kit wants, and is something about to hit me?"
 */
export class Bot {
  private tier: BotTier;

  /** Swap the skill profile mid-match: a timeout pep talk or a tactics change. */
  /** Swaps the playing style mid-match, e.g. when the coach changes the game plan. */
  setPersona(persona: Personality): void { this.persona = persona; }

  setTier(tier: BotTier): void { this.tier = tier; }

  /** Decisions are held between reaction windows — this is the reaction time. */
  private nextDecisionTick = 0;
  private nextAimTick = 0;
  private heldAim = 0;
  private nextAttackTick = 0;
  private strafeDirection = 1;
  private wantsDodge = false;
  private dodgeUntilTick = 0;
  /** Air only: hold the reflective shield through this tick. */
  private shieldUntilTick = 0;
  /** Seconds until the threat that triggered the last dodge intent lands. */
  private threatEta = 0;
  /** The edge save: rolled once per fall, and only rarely a yes. */
  private clutchFall = -1;
  private clutchAt = -1;
  private committedRange = 10;

  /** Hold a defensive guard (a parry read on a spammer) through this tick. */
  private guardUntilTick = 0;
  /** Stay committed to the current strafe direction until this tick. */
  private strafeUntilTick = 0;
  /** Feinting: give ground and hold fire through this tick to bait a whiff. */
  private feintUntilTick = 0;

  /** The foe's recent attack starts, newest last — the basis for reading spam. */
  private foeAttackLog: { ability: string; tick: number }[] = [];
  private lastFoeState: string = 'idle';
  /**
   * 0..1 read on how repetitive the opponent is being right now. Rises when they
   * lean on one attack and feeds straight into dodging earlier and guarding the
   * pattern — this is what makes mashing one button stop working.
   */
  private spamRead = 0;

  /**
   * League targeting. `lane` takes the enemy most nearly across from us, which
   * spreads three bots over three opponents; `weakest` gangs up on low health;
   * `focus` hunts one named fighter while they are standing.
   */
  targetPolicy: "lane" | "weakest" | "focus" = "lane";
  focusId: FighterId | null = null;
  /**
   * The coach's shape call. `group` closes in on teammates (focused fire, but
   * one wide ultimate catches everybody), `spread` holds wide lanes (harder
   * to sweep, slower to help), `free` plays its own game.
   */
  formation: "free" | "group" | "spread" = "free";
  /** Extra range to keep, e.g. while waiting out an enemy's Last Stand surge. */
  standoff = 0;
  private currentFoe: FighterId | null = null;
  private foeUntilTick = 0;

  constructor(
    private readonly id: FighterId,
    difficulty: Difficulty | BotTier = "adept",
    private persona: Personality = DEFAULT_PERSONALITY,
  ) {
    this.tier = typeof difficulty === "string" ? TIERS[difficulty] : difficulty;
  }

  /** The opponent this bot is fighting. In a duel there is only ever one. */
  private foeOf(world: WorldState): Fighter {
    const me = world.fighters[this.id];
    if (world.fighters.length === 2) return world.fighters[this.id === 0 ? 1 : 0];
    const enemies = world.fighters.filter((f) => hostile(me, f) && f.state !== "down" && !f.falling);
    if (!enemies.length) return world.fighters.find((f) => hostile(me, f)) ?? me;
    // A teammate called a combo: drop whoever we were on and cash it in.
    const called = enemies.find((f) => f.marks.length > 0 && !!openCallFor(world, f, me));
    if (called) { this.currentFoe = called.id; this.foeUntilTick = world.tick + 30; return called; }
    const held = enemies.find((f) => f.id === this.currentFoe);
    if (held && world.tick < this.foeUntilTick) return held;
    let pick: Fighter | undefined;
    if (this.targetPolicy === "focus") pick = enemies.find((f) => f.id === this.focusId);
    if (!pick && this.targetPolicy === "weakest") pick = [...enemies].sort((a, b) => a.hp - b.hp)[0];
    // Personality targeting, only when the coach left the pick to the player.
    if (!pick && this.targetPolicy === "lane" && this.persona.hunt === "edge") {
      pick = [...enemies].sort((a, b) => edgeGap(world, a.pos.x, a.pos.z) - edgeGap(world, b.pos.x, b.pos.z))[0];
    }
    if (!pick && this.targetPolicy === "lane" && this.persona.hunt === "protect") {
      const mates = world.fighters.filter((f) => f.id !== me.id && !hostile(me, f) && f.state !== "down" && !f.falling);
      const weak = mates.sort((a, b) => a.hp - b.hp)[0];
      if (weak && weak.hp < me.hp) {
        pick = [...enemies].sort((a, b) =>
          Math.hypot(a.pos.x - weak.pos.x, a.pos.z - weak.pos.z) - Math.hypot(b.pos.x - weak.pos.x, b.pos.z - weak.pos.z))[0];
      }
    }
    if (!pick) {
      pick = [...enemies].sort((a, b) =>
        Math.abs(a.pos.x - me.pos.x) + Math.hypot(a.pos.x - me.pos.x, a.pos.z - me.pos.z) * 0.35 -
        (Math.abs(b.pos.x - me.pos.x) + Math.hypot(b.pos.x - me.pos.x, b.pos.z - me.pos.z) * 0.35))[0];
    }
    this.currentFoe = pick.id;
    // Re-target about once a second, so a bot commits to a fight instead of
    // twitching between three of them.
    this.foeUntilTick = world.tick + 50 + (this.id * 7) % 20;
    return pick;
  }

  /** The bot's appetite for closing, tier plus personality, clamped to 0..1. */
  private get aggression(): number {
    return Math.max(0, Math.min(1, this.tier.aggression + this.persona.aggressionBias * (this.tier.attackPauseTicks > 0 ? 0.25 : 1)));
  }

  think(world: WorldState, rng: RngState): InputCommand {
    const cmd = emptyCommand();
    const me = world.fighters[this.id];
    const foe = this.foeOf(world);

    if (me.state === 'down' || world.round.phase !== 'fight') return cmd;

    const dx = foe.pos.x - me.pos.x;
    const dz = foe.pos.z - me.pos.z;
    const distance = Math.hypot(dx, dz) || 0.001;

    // Watch the opponent: log their attacks, score how repetitive they are, and
    // snap to a fresh decision the instant they commit to something.
    this.observeFoe(world, rng);

    // --- reaction gate: re-plan every reactionTicks, jittered -------------
    // A rigid metronome was half of what made the bot readable. Adding a small
    // random spread means its cadence is never the same two beats running.
    if (world.tick >= this.nextDecisionTick) {
      const jitter = Math.round(random(rng) * 4) - 1;
      this.nextDecisionTick = world.tick + Math.max(3, this.tier.reactionTicks + jitter);
      this.plan(world, rng, distance);
    }

    // --- aim -------------------------------------------------------------
    // Commit to the telegraphed ultimate direction throughout windup and channel.
    // Previously this recalculated perfect target tracking every simulation tick.
    const ultimateCommitted = me.activeAbility === abilityOf(me, 'ultimate').id &&
      (me.state === 'cast' || me.state === 'channel');
    if (ultimateCommitted) {
      // The windup is long, so a pro keeps tracking through it and only stops
      // adjusting in the last beat before the release. Locking the aim at the
      // start of the cast is what made bot ultimates whiff on anyone walking.
      const left = me.state === 'cast' ? me.stateUntil - world.tick : 0;
      if (left > ULT_AIM_FREEZE_TICKS || me.state === 'channel') {
        if (world.tick >= this.nextAimTick) {
          this.heldAim = this.aimUltimate(world, rng, Math.max(0, left));
          this.nextAimTick = world.tick + Math.max(2, Math.round(this.tier.reactionTicks / 3));
        }
      }
    } else if (world.tick >= this.nextAimTick) {
      this.heldAim = this.aimAt(world, rng, dx, dz, distance);
      this.nextAimTick = world.tick + this.tier.reactionTicks;
    }
    cmd.aimYaw = this.heldAim;

    // --- movement --------------------------------------------------------
    // Bands are in aim-relative space: +Z closes, -Z retreats, X circles.
    // A feint gives ground for a beat to bait a whiff, then the plan resumes.
    const feinting = world.tick < this.feintUntilTick;
    const error = distance - this.committedRange;
    cmd.moveZ = feinting ? -this.aggression : Math.abs(error) < 1.0 ? 0 : Math.sign(error) * this.aggression;
    cmd.moveX = this.strafeDirection * (this.tier.attackPauseTicks > 0 ? 0.2 + this.tier.aggression : 0.85);
    if (!feinting) this.holdFormation(world, cmd);

    // Edge safety overrides everything: a bot that rings itself out is not a
    // difficulty setting, it is a bug the player has to watch. Only the short
    // ends count — the rails are safe now, and a bot that still flinched away
    // from them gave up half the deck for nothing.
    if (edgeGap(world, me.pos.x, me.pos.z) < ARENA.edgeMargin + 1.5) {
      const inwardYaw = world.round.clutchRing
        ? dirToYaw({ x: -me.pos.x, z: -me.pos.z })
        : dirToYaw({ x: 0, z: -Math.sign(me.pos.z) || 1 });
      const delta = shortestAngle(cmd.aimYaw, inwardYaw);
      cmd.moveZ = Math.cos(delta);
      cmd.moveX = Math.sin(delta);
    }

    // Recovery uses exactly the human jump/dash resources. Steering begins
    // immediately, while the tier's reaction gate governs the rescue dash.
    if (me.falling) {
      // The edge save scales with skill: a Rookie almost never finds it, a
      // Master about one fall in four. Anchors and Brawlers find it a bit more.
      if (world.mode === 'league' && !me.clutchUsed && !me.clutch) {
        if (this.clutchFall !== me.lastGroundedAt) {
          this.clutchFall = me.lastGroundedAt;
          const chance = 0.03 + this.tier.dodgeSkill * 0.2 + (this.persona.clutchBonus ?? 0);
          this.clutchAt = random(rng) < chance ? world.tick + 6 + Math.floor(random(rng) * 14) : -1;
        }
        if (this.clutchAt >= 0 && world.tick >= this.clutchAt) { cmd.buttons |= BUTTON.dodge; return cmd; }
      }
      if (!me.jumpConsumed && world.tick - me.lastGroundedAt <= 6) cmd.buttons |= BUTTON.jump;
      else if (me.airDashAvailable && me.y >= 0 && me.state === 'idle' && world.tick >= this.nextAimTick - 1) cmd.buttons |= BUTTON.dodge;
      return cmd;
    }

    const approachPrimary = abilityOf(me, 'primary');
    const foeUtility = abilityOf(foe, 'utility');
    const punishesRush = foeUtility.kind === 'aoe' && (foe.cooldowns[foeUtility.id] ?? 0) <= world.tick;
    // A mobile melee fighter must go around cover, not repeatedly dash into it.
    if (approachPrimary.kind === 'arc' && me.grounded && blockedByWall(world, me.pos, foe.pos, me.y + 1, me.id)) {
      const wall = world.obstacles.reduce<(typeof world.obstacles)[number] | undefined>((best, current) =>
        !best || Math.hypot(current.pos.x - me.pos.x, current.pos.z - me.pos.z) < Math.hypot(best.pos.x - me.pos.x, best.pos.z - me.pos.z) ? current : best, undefined);
      if (wall) {
        const tx = Math.cos(wall.yaw), tz = Math.sin(wall.yaw);
        const side = (me.pos.x - wall.pos.x) * tx + (me.pos.z - wall.pos.z) * tz >= 0 ? 1 : -1;
        const wx = wall.pos.x + tx * (wall.halfWidth + 2) * side - me.pos.x;
        const wz = wall.pos.z + tz * (wall.halfWidth + 2) * side - me.pos.z;
        const len = Math.hypot(wx, wz) || 1;
        cmd.moveX = (wx * Math.cos(cmd.aimYaw) + wz * Math.sin(cmd.aimYaw)) / len;
        cmd.moveZ = (wx * Math.sin(cmd.aimYaw) - wz * Math.cos(cmd.aimYaw)) / len;
        if (edgeGap(world, me.pos.x + wx / len * 2, me.pos.z + wz / len * 2) > 1) return cmd;
      }
    }
    if (approachPrimary.kind === 'arc' && !punishesRush && me.state === 'idle' && me.grounded &&
      distance > (approachPrimary.range ?? 6) + 1 && distance < 14 &&
      me.chi > FIGHTER.dodgeChi + approachPrimary.chiCost && (me.cooldowns.dodge ?? 0) <= world.tick &&
      edgeGap(world, me.pos.x + Math.sin(cmd.aimYaw) * FIGHTER.dodgeSpeed * FIGHTER.dodgeSeconds,
        me.pos.z - Math.cos(cmd.aimYaw) * FIGHTER.dodgeSpeed * FIGHTER.dodgeSeconds) > ARENA.edgeMargin) {
      cmd.moveX = 0; cmd.moveZ = 1; cmd.buttons = BUTTON.dodge;
      return cmd;
    }

    // --- defence ---------------------------------------------------------
    if (world.tick < this.shieldUntilTick) {
      // Holding the reflector: stand the ground, return to sender.
      cmd.buttons |= BUTTON.secondary;
      return cmd;
    }

    // Reading a spammer: hold a timed guard into their telegraphed attack. A
    // guard that comes up as the blow lands is a parry — the punish that makes
    // leaning on one attack a losing plan. Never guard with our back to the edge
    // (we want to be free to reposition) or when we have no chi to spend on it.
    if (world.tick < this.guardUntilTick && me.grounded && me.chi > 6) {
      cmd.buttons |= BUTTON.block;
      return cmd;
    }

    if (this.wantsDodge && world.tick < this.dodgeUntilTick) {
      // A dodge covers up to ~9 units. Toward a short end that is a suicide
      // button, and the bots were ringing THEMSELVES out with it often enough
      // to decide matchups. Rolling into a rail is fine — it bounces.
      const dodgeReach = FIGHTER.dodgeSpeed * FIGHTER.dodgeSeconds;
      const wishLength = Math.hypot(cmd.moveX, cmd.moveZ) || 1;
      const dodgeZ = (-Math.cos(cmd.aimYaw) * cmd.moveZ + Math.sin(cmd.aimYaw) * cmd.moveX) / wishLength;
      const dodgeX = (Math.sin(cmd.aimYaw) * cmd.moveZ + Math.cos(cmd.aimYaw) * cmd.moveX) / wishLength;
      const dodgeIsSafe =
        edgeGap(world, me.pos.x + dodgeX * dodgeReach, me.pos.z + dodgeZ * dodgeReach) > ARENA.edgeMargin;

      const canDodge =
        dodgeIsSafe && me.chi >= FIGHTER.dodgeChi && (me.cooldowns['dodge'] ?? 0) <= world.tick;
      if (canDodge) {
        cmd.buttons |= BUTTON.dodge;
        this.wantsDodge = false;
      } else if (me.grounded && this.threatEta > 0.2 && this.threatEta < 0.5) {
        // Out of dodge: hop the shot instead — but only when the timing
        // actually works. The jump apex lands ~0.37s after launch, so jumping
        // at a bolt 0.1s away just eats it standing up, and a bot that does
        // that reads as broken rather than as beatable.
        cmd.buttons |= BUTTON.jump;
        this.wantsDodge = false;
      }
    }

    // --- team combo --------------------------------------------------------
    // Our mark is on a foe and a teammate can reach them: ping it.
    if (this.wantsCall(world)) cmd.buttons |= BUTTON.call;

    // --- offence ---------------------------------------------------------
    cmd.buttons |= this.chooseAttack(world, rng, distance);

    return cmd;
  }

  /** Re-evaluates threats and picks a range band. */
  private plan(world: WorldState, rng: RngState, distance: number): void {
    const me = world.fighters[this.id];
    const foe = this.foeOf(world);

    // Circle in variable-length commitments instead of a flat per-plan coinflip.
    // A readable 16%-per-tick loop became a direction it holds for a beat, an
    // occasional pause (0), and a reversal — so the strafe stops being a metronome.
    if (world.tick >= this.strafeUntilTick) {
      const r = random(rng);
      this.strafeDirection = r < 0.15 ? 0 : r < 0.575 ? 1 : -1;
      const hold = 22 + Math.round(random(rng) * 34 * (0.6 + this.persona.mixup));
      this.strafeUntilTick = world.tick + hold;
    }

    const myPrimary = abilityOf(me, 'primary');
    const meleePrimary = myPrimary.kind === 'arc';
    // The band belongs to the KIT, not the element: a Tide holding Tide Bolt
    // wants to be out at range, and a Stone holding Stone Fist has to be in the
    // pocket. Sitting on the element's default band with the other loadout is
    // how a bot ends up holding a button that cannot reach.
    //
    // Personality then bends that band: a Rushdown crowds in, a Zoner hangs back,
    // so the range a player has to solve is no longer fixed per element.
    let home = meleePrimary
      ? Math.min(HOME_RANGE[me.element], (myPrimary.range ?? 6) * 0.68)
      : HOME_RANGE[me.element] * this.persona.rangeBias;
    const counter = abilityOf(foe, 'utility');
    if (meleePrimary && counter.kind === 'aoe' && (myPrimary.range ?? 6) > (counter.radius ?? 4) + 1) {
      home = Math.min((myPrimary.range ?? 6) - 0.5, (counter.radius ?? 4) + 1.5);
    }
    // Momentum: down on the scoreboard, an aggressor presses and a zoner turtles.
    const behindRounds = me.roundWins < foe.roundWins;
    if (behindRounds) home += this.persona.aggressionBias >= 0 ? -1.5 : 2;
    const losing = me.hp < foe.hp * 0.6;
    const mySecondary = abilityOf(me, 'secondary');
    const channelSecondary = mySecondary.kind === 'channel' ? mySecondary : null;

    // Respect a melee primary. Stone's 8.5u band sat one step INSIDE Tide's 8u
    // lash, so the slowest kit in the game was parked in the exact spot the
    // fastest-swinging one wants it and lost that matchup 60/40. Anyone whose
    // own primary out-ranges a lasher should be standing outside it.
    const foePrimary = abilityOf(foe, 'primary');
    if (foePrimary.kind === 'arc' && !meleePrimary) {
      home = Math.max(home, (foePrimary.range ?? 6) + 3);
    }

    if (losing) {
      // Play for distance when behind... unless the kit's whole plan is close
      // pressure, in which case retreating is just losing slowly. A melee
      // primary counts: backing off does not save Tide, it only stops it
      // dealing damage at all.
      this.committedRange = me.element === 'earth' || meleePrimary ? home : home + 3;
    } else if (
      // Anyone holding a cone commits to its range when they have the chi to
      // spend there — Fire's jet, and now Gale's Tempest, which is otherwise
      // never once inside its own reach from a 13u home band.
      channelSecondary &&
      me.chi > 55 &&
      distance < (channelSecondary.range ?? 7.5) + 2.5 &&
      random(rng) < this.aggression
    ) {
      this.committedRange = (channelSecondary.range ?? 7.5) * (2 / 3);
    } else if (me.element === 'air' && foe.hp < 30) {
      // Gale smells a ring-out: get close enough to shove.
      this.committedRange = 8;
    } else {
      this.committedRange = home;
    }

    // A last wobble on the band so two plans in a row are rarely identical —
    // the Trickster wobbles most, the Zoner barely at all.
    this.committedRange += randomSpread(rng, this.persona.mixup * 2.5) + this.standoff;
    this.committedRange = Math.max(2.5, this.committedRange);

    // Occasionally set up a feint: give ground for a beat while holding fire, to
    // draw a whiff we can then punish. Only from a neutral, in-range footing.
    if (
      me.state === 'idle' &&
      world.tick >= this.feintUntilTick &&
      distance < this.committedRange + 3 &&
      random(rng) < this.persona.feintChance
    ) {
      this.feintUntilTick = world.tick + 16 + Math.round(random(rng) * 12);
    }

    this.assessThreats(world, rng);
  }

  /**
   * Watches the opponent: logs each attack they start, scores how repetitive
   * they are being (spamRead), and re-plans the instant they commit so the bot
   * reacts to a telegraph rather than on its next metronome beat.
   */
  private observeFoe(world: WorldState, rng: RngState): void {
    const me = world.fighters[this.id];
    const foe = this.foeOf(world);

    const committing = foe.state === 'cast' || foe.state === 'dash' || foe.state === 'channel';
    const justCommitted = committing && this.lastFoeState !== foe.state;
    if (justCommitted && foe.activeAbility) {
      this.foeAttackLog.push({ ability: foe.activeAbility, tick: world.tick });
      if (this.foeAttackLog.length > 6) this.foeAttackLog.shift();
      // Observing a cast does not bypass the configured reaction delay.
      this.nextDecisionTick = Math.min(this.nextDecisionTick, world.tick + this.tier.reactionTicks);
    }

    // Score repetition over the last few attacks: leaning on one move drives it up.
    const recent = this.foeAttackLog.slice(-4);
    if (recent.length >= 3) {
      const last = recent[recent.length - 1].ability;
      const same = recent.filter((e) => e.ability === last).length;
      this.spamRead = (same / recent.length) * this.persona.adapt;
    } else {
      this.spamRead *= 0.9;
    }

    // Punish a read pattern with a timed guard: hold block into a close, repeated
    // commitment so it lands as a parry. Projectile spam is answered by the
    // (spamRead-boosted) dodge in assessThreats instead.
    if (this.tier.attackPauseTicks === 0 && justCommitted && this.spamRead > (this.persona.readThreshold ?? 0.5) && me.grounded && me.state === 'idle') {
      const dx = foe.pos.x - me.pos.x;
      const dz = foe.pos.z - me.pos.z;
      const dist = Math.hypot(dx, dz);
      const foePrimary = abilityOf(foe, 'primary');
      const meleeThreat = foePrimary.kind === 'arc' || foe.state === 'dash';
      if (meleeThreat && dist < 7 && random(rng) < this.persona.guardTendency) {
        this.guardUntilTick = world.tick + this.tier.reactionTicks;
      }
    }

    this.lastFoeState = foe.state;
  }

  /**
   * Looks for an incoming projectile that will actually connect, and decides
   * whether this bot is good enough to react in time.
   */
  private assessThreats(world: WorldState, rng: RngState): void {
    const me = world.fighters[this.id];

    for (const p of world.projectiles) {
      if (p.owner === this.id || !hostile(world.fighters[p.owner], me)) continue;

      const dx = me.pos.x - p.pos.x;
      const dz = me.pos.z - p.pos.z;
      const speed = Math.hypot(p.vel.x, p.vel.z) || 1;

      // Closing time along the projectile's heading.
      const along = (dx * p.vel.x + dz * p.vel.z) / (speed * speed);
      if (along <= 0) continue; // already past

      const missX = dx - p.vel.x * along;
      const missZ = dz - p.vel.z * along;
      const missDistance = Math.hypot(missX, missZ);
      if (missDistance > me.radius + p.radius + 0.35) continue; // it will miss

      // Only react inside a plausible human window, and only as often as the
      // tier allows — but a bot that has READ a repeated shot reacts to it more
      // reliably, which is what makes throwing the same bolt over and over fail.
      const timeToImpact = along;
      if (timeToImpact > 0.45) continue;
      const dodgeSkill = Math.min(1, this.tier.dodgeSkill + this.spamRead * 0.4 * this.tier.dodgeSkill);
      if (random(rng) > dodgeSkill) continue;

      // Air answers a shot with the mirror when it can afford to: reflecting
      // is both defence and its best source of real damage. Only if this Gale
      // actually brought the shield — the Tempest build has no answer here and
      // must dodge like everyone else.
      const shield = abilityOf(me, 'secondary');
      if (
        shield.kind === 'guard' &&
        me.state === 'idle' &&
        me.chi > shield.chiCost + 14 &&
        (me.cooldowns[shield.id] ?? 0) <= world.tick &&
        random(rng) < 0.6
      ) {
        this.shieldUntilTick = world.tick + Math.ceil(timeToImpact * 60) + 8;
        return;
      }

      this.wantsDodge = true;
      this.threatEta = timeToImpact;
      this.dodgeUntilTick = world.tick + this.tier.reactionTicks;
      return;
    }
  }

  /** Steers toward the lateral spot the formation call asks for. */
  private holdFormation(world: WorldState, cmd: InputCommand): void {
    if (this.formation === "free") return;
    const me = world.fighters[this.id];
    let goal: number | null = null;
    if (this.formation === "group") {
      const allies = world.fighters.filter((f) => f !== me && !hostile(me, f) && f.state !== "down" && !f.falling && !f.benched);
      if (!allies.length) return;
      const mid = allies.reduce((sum, f) => sum + f.pos.x, 0) / allies.length;
      // Shoulder to shoulder, not on top of each other.
      const side = Math.sign(me.pos.x - mid) || Math.sign(me.spawnX ?? 0) || 1;
      goal = mid + side * 1.8;
    } else {
      goal = Math.max(-ARENA.halfWidth + 1.5, Math.min(ARENA.halfWidth - 1.5, (me.spawnX ?? 0) * 1.6));
    }
    const dx = goal - me.pos.x;
    if (Math.abs(dx) < 0.8) { cmd.moveX *= 0.3; return; }
    // World +X, turned into the aim-relative stick the fighter reads.
    const push = Math.sign(dx) * Math.min(1, Math.abs(dx) / 3);
    const yaw = cmd.aimYaw;
    cmd.moveX = cmd.moveX * 0.25 + push * Math.cos(yaw) * 0.9;
    cmd.moveZ = cmd.moveZ * 0.6 + push * Math.sin(yaw) * 0.9;
  }

  /** Forget the held target so a new focus call is taken at once. */
  retarget(): void { this.foeUntilTick = 0; this.currentFoe = null; }

  /**
   * Aims the ultimate where the target will be when it arrives: the rest of the
   * windup plus the flight. Benders cannot step forward past their zone line,
   * so the lead never carries them closer than they can go.
   */
  private aimUltimate(world: WorldState, rng: RngState, castTicksLeft: number): number {
    const me = world.fighters[this.id];
    const foe = this.foeOf(world);
    const ult = abilityOf(me, 'ultimate');
    const dx = foe.pos.x - me.pos.x;
    const dz = foe.pos.z - me.pos.z;
    const distance = Math.hypot(dx, dz);
    const speed = ult.kind === 'projectile' ? (ult.projectile?.speed ?? 30) : 1e6;
    const time = castTicksLeft / TICK_RATE + distance / speed;
    // Long predictions go wrong when the target changes direction, so the lead
    // is damped the further out it reaches.
    const lead = Math.max(0.55, this.tier.leadAccuracy) * (1 / (1 + time * 0.6));
    const yaw = dirToYaw({ x: dx + foe.vel.x * time * lead, z: dz + foe.vel.z * time * lead });
    return yaw + randomSpread(rng, this.tier.aimError * 0.35);
  }

  /** Aim with lead prediction, degraded by the tier's error cone. */
  private aimAt(
    world: WorldState,
    rng: RngState,
    dx: number,
    dz: number,
    distance: number,
  ): number {
    const me = world.fighters[this.id];
    const foe = this.foeOf(world);
    const bolt = abilityOf(me, 'primary');
    // An instant lash has no flight time to lead; a lob has more of one than
    // its muzzle speed suggests, because it is climbing for half the trip.
    const speed = bolt.kind === 'arc' ? 1e6 : (bolt.projectile?.speed ?? 30);

    const flightTime = distance / speed;
    const lead = this.tier.leadAccuracy;
    const targetX = dx + foe.vel.x * flightTime * lead;
    const targetZ = dz + foe.vel.z * flightTime * lead;

    let yaw = dirToYaw({ x: targetX, z: targetZ });

    // A CURVING shot has to be aimed off. Without this the bot fires straight
    // at the target and the curve walks every shot wide — which showed up as
    // Gale losing its own mirror 35/65 and dropping ~20 points against Fire the
    // moment the crescent started to bend. The curve is a skill the player
    // learns; the bot has to be taught it explicitly or the feature reads as a
    // straight nerf.
    const curve = bolt.projectile?.curve ?? 0;
    if (curve !== 0 && Number.isFinite(flightTime)) {
      // Lateral displacement under constant acceleration, aimed off in the
      // opposite direction. Scaled by the tier's lead accuracy, so a novice
      // still misses with it.
      const drift = 0.5 * curve * flightTime * flightTime;
      yaw -= Math.atan2(drift * lead, Math.max(distance, 1));
    }

    return yaw + randomSpread(rng, this.tier.aimError);
  }

  /**
   * Call Combo: one of our marks is on a foe, the call is off cooldown, and a
   * teammate is near enough to make it pay. Locks are always worth a call;
   * soft marks only when the teammate's element has a reaction for it.
   */
  private wantsCall(world: WorldState): boolean {
    const me = world.fighters[this.id];
    if (world.tick < me.callReadyAt || me.chi < COMBO.callChi + 4) return false;
    for (const foe of world.fighters) {
      if (!hostile(me, foe) || foe.state === 'down' || foe.falling) continue;
      for (const m of foe.marks) {
        if (m.byId !== me.id || m.calledUntil > world.tick || m.until <= world.tick + 6) continue;
        if (this.mateCanFollow(world, foe, m.lock ? undefined : m.kind)) return true;
      }
    }
    return false;
  }

  /** A standing teammate within striking distance of `foe` (and, for a soft mark, one who reacts with it). */
  private mateCanFollow(world: WorldState, foe: Fighter, kind?: Fighter['marks'][number]['kind']): boolean {
    const me = world.fighters[this.id];
    return world.fighters.some((f) => f.id !== me.id && !hostile(me, f) && f.state !== 'down' && !f.falling
      && Math.hypot(f.pos.x - foe.pos.x, f.pos.z - foe.pos.z) < 22
      && (!kind || favouredMark(f.element).includes(kind)));
  }

  /** The heaviest ready button that reaches the called foe. */
  private cashIn(world: WorldState, distance: number): number {
    const me = world.fighters[this.id];
    if (me.state !== 'idle') return 0;
    const ready = (def: AbilityDef) => me.chi >= def.chiCost && (me.cooldowns[def.id] ?? 0) <= world.tick && reaches(def, distance);
    const ult = abilityOf(me, 'ultimate');
    if (me.ult >= (ult.ultCost ?? 100) && ult.kind !== 'selfHeal' && reaches(ult, distance)) return BUTTON.ultimate;
    const secondary = abilityOf(me, 'secondary');
    if (ready(secondary) && secondary.damage > 0 && secondary.kind !== 'wall' && secondary.kind !== 'guard') return BUTTON.secondary;
    const primary = abilityOf(me, 'primary');
    if (ready(primary)) return BUTTON.primary;
    return 0;
  }

  /** Picks which button to hold this tick, given the kit and the range. */
  private chooseAttack(world: WorldState, rng: RngState, distance: number): number {
    const me = world.fighters[this.id];
    const foe = this.foeOf(world);
    if (me.state !== 'idle' && me.state !== 'channel') {
      this.nextAttackTick = world.tick + this.tier.attackPauseTicks;
      return 0;
    }
    // Holding a lock (Frost Line): bending anything would let go of it.
    if (me.holdTarget >= 0) return 0;
    // A called combo on our target is worth more than any pause or feint.
    const payoff = foe.marks.length > 0 ? openCallFor(world, foe, me) : undefined;
    if (payoff) return this.cashIn(world, distance);
    if (me.state === 'idle' && world.tick < this.nextAttackTick) return 0;
    // Mid-feint: hold fire. The whole point is to look like an opening.
    if (world.tick < this.feintUntilTick) return 0;

    const ult = abilityOf(me, 'ultimate');
    const secondary = abilityOf(me, 'secondary');
    const utility = abilityOf(me, 'utility');

    const foeIsCommitted =
      foe.state === 'cast' || foe.state === 'recovery' || foe.state === 'channel' || foe.state === 'stagger';
    const foeIsRooted = foe.moveScale === 0 && world.tick < foe.moveScaleUntil;

    // --- ultimate --------------------------------------------------------
    // Spent punishing a committed or rooted opponent, not on autopilot. This
    // is what makes the long cast a read rather than a coinflip.
    if (me.ult >= (ult.ultCost ?? 100) && random(rng) < this.tier.ultDiscipline) {
      const reach = ultimateReach(ult);
      // Vortex/aoe ultimates want the target INSIDE the circle when the cast
      // finishes, so fire them a little tighter than their true radius. Aimed
      // ultimates (bolt, mortar, ridden wave) only need the target in front.
      const aimed = ult.kind === 'hitscan' || ult.kind === 'projectile' || ult.kind === 'dash';
      const margin = aimed ? 1 : 0.7;
      // A ridden wave crosses the deck on its own, so it does not need them
      // pinned first — it only needs somewhere to go.
      const needsOpening = ult.kind !== 'dash';
      if (distance < reach * margin && (!needsOpening || foeIsCommitted || foeIsRooted)) {
        return BUTTON.ultimate;
      }
    }

    // --- utility, per kit ------------------------------------------------
    const utilityReady =
      me.chi >= utility.chiCost + FIGHTER.dodgeChi * 0.5 &&
      (me.cooldowns[utility.id] ?? 0) <= world.tick;

    // A setup move: throw it when a teammate is close enough to follow up.
    if (utilityReady && utility.status?.mark && world.tick >= foe.lockImmuneUntil && !foe.marks.some((m) => m.lock)) {
      const reach = utility.projectile ? utility.projectile.speed * utility.projectile.lifetime * 0.85 : (utility.radius ?? 6) * 0.85;
      if (distance < reach && distance > 2.5 && this.mateCanFollow(world, foe) && random(rng) < 0.5) return BUTTON.utility;
    }

    if (utilityReady) {
      switch (utility.kind) {
        case 'projectile':
          // An arena shot in the utility slot: a shove across the zones, thrown at range.
          if (distance > 4 && distance < 20 && random(rng) < 0.35) return BUTTON.utility;
          break;
        case 'dash':
          // Punish a whiff at mid range, or close when starved of chi.
          if (distance > 3 && distance < 9 && (foeIsCommitted || me.chi < 40) && random(rng) < this.aggression) {
            return BUTTON.utility;
          }
          break;
        case 'selfHeal':
          // Mend only with real distance bought: rooted healing under fire is
          // exactly the mistake the ability is designed to punish.
          if (me.hp < 55 && distance > 11 && !this.wantsDodge && random(rng) < 0.8) {
            return BUTTON.utility;
          }
          break;
        case 'aoe':
          // The panic button: rushed down, launch them off.
          if (distance < (utility.radius ?? 4) * 0.85) {
            return BUTTON.utility;
          }
          break;
        case 'vortex':
          // A pull is setup, not damage: worth spending when they are out at
          // the range the kit cannot fight from, so it drags them back into it.
          if (distance > this.committedRange + 1.5 && distance < (utility.radius ?? 8) * 0.9) {
            return BUTTON.utility;
          }
          break;
      }
    }

    // --- secondary, per kit ----------------------------------------------
    const secondaryReady =
      me.chi >= secondary.chiCost + 12 && (me.cooldowns[secondary.id] ?? 0) <= world.tick;

    if (secondaryReady) {
      switch (secondary.kind) {
        case 'channel':
          // Flame jet only inside its actual reach, else it is pure chi waste.
          if (distance < (secondary.range ?? 6) * 0.85 && me.chi > 30) return BUTTON.secondary;
          break;
        case 'projectile': {
          // Ice shard woven into the rotation at its favoured mid range — and
          // leaned on hard when the primary is a melee lash that cannot reach,
          // or Tide simply stands there holding a button that does nothing.
          const primary = abilityOf(me, 'primary');
          const primaryStranded = primary.kind === 'arc' && distance > (primary.range ?? 6);
          if (primaryStranded && distance < 18) return BUTTON.secondary;
          if (distance > 5 && distance < 15 && random(rng) < 0.45) return BUTTON.secondary;
          break;
        }
        case 'wall': {
          // Cover goes up when wounded or when the opponent is winding up.
          if ((me.hp < foe.hp - 12 || foeIsCommitted) && distance > 4 && random(rng) < 0.5) {
            return BUTTON.secondary;
          }
          // A wall BLANKS a melee primary outright — the lash is checked
          // against cover like everything else — so put cover up on the
          // approach too, not only when already losing. (Worth about a point
          // in the Stone/Tide matchup on the harness: the wall's 24 chi and 5s
          // cooldown mean it is simply not available often enough to be the
          // whole answer. It is still the right instinct.)
          const foePrimary = abilityOf(foe, 'primary');
          if (foePrimary.kind === 'arc' && distance < (foePrimary.range ?? 6) + 3.5) {
            return BUTTON.secondary;
          }
          break;
        }
        case 'dash':
          // Boulder Roll in the secondary slot: the same read as a utility
          // dash — punish a commitment, or close when the chi is gone.
          if (distance > 3 && distance < 10 && (foeIsCommitted || me.chi < 45) && random(rng) < this.aggression) {
            return BUTTON.secondary;
          }
          break;
        case 'vortex':
          // Riptide: haul them back into the pocket the kit actually wants.
          if (distance > this.committedRange + 2 && distance < (secondary.radius ?? 8) * 0.9) {
            return BUTTON.secondary;
          }
          break;
        // 'guard' is reactive — handled by the threat system, never spammed.
      }
    }

    // --- primary ---------------------------------------------------------
    // Hold fire below a chi floor so we are never left without a dodge.
    if (me.chi <= FIGHTER.dodgeChi + 8) return 0;

    const primary = abilityOf(me, 'primary');
    // A melee primary out of reach, or a lobbed one past where it lands, is
    // pure chi thrown away. Everything else fires.
    if (primary.kind === 'arc' && distance > (primary.range ?? 6)) return 0;
    if (primary.projectile?.rise && distance > lobRange(primary) + 1.5) return 0;

    return BUTTON.primary;
  }
}

/** True if any button in `def` could reach `distance` from here. */
const reaches = (def: AbilityDef, distance: number): boolean => {
  if (def.kind === 'projectile') return !!def.projectile && distance < Math.min(def.projectile.speed * def.projectile.lifetime, lobRange(def)) * 0.9;
  if (def.kind === 'hitscan' || def.kind === 'channel' || def.kind === 'arc' || def.kind === 'dash') return distance < (def.range ?? 6) + (def.kind === 'dash' ? (def.dashSpeed ?? 20) * (def.dashSeconds ?? 0.3) : 0);
  if (def.kind === 'aoe' || def.kind === 'vortex') return distance < (def.radius ?? 5) * 0.9;
  return false;
};

/** How far an ultimate can reach, whatever shape it comes in. */
const ultimateReach = (ult: AbilityDef): number => {
  switch (ult.kind) {
    case 'hitscan':
      return ult.range ?? 30;
    case 'projectile':
      return Math.min(lobRange(ult), 26);
    case 'dash':
      // The ride itself, plus the face of the wave at the end of it.
      return (ult.dashSpeed ?? 20) * (ult.dashSeconds ?? 0.5) + (ult.range ?? 2);
    case 'channel':
      return ult.range ?? 10;
    default:
      return ult.radius ?? 10;
  }
};

/**
 * Ground-strike distance of a lobbed shot. The flight is a plain parabola, so
 * this is exact rather than a fudge factor — the bot knows Stone's mortar has a
 * maximum range for the same reason the player has to learn it.
 */
const lobRange = (def: { projectile?: { speed: number; rise?: number; gravity?: number } }): number => {
  const p = def.projectile;
  if (!p?.rise || !p.gravity) return Infinity;
  // Lobs range-find up to 1.3x their natural arc (see sim/projectiles lobScale).
  return ((2 * p.rise) / p.gravity) * p.speed * 1.3;
};

const shortestAngle = (from: number, to: number): number => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
