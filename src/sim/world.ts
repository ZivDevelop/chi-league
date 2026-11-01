import {
  ARENA,
  FALL_DEPTH,
  FIGHTER,
  IMPACT,
  MATCH,
  DUEL_RING,
  RAIL,
  distanceToDrop,
  hitWeight,
} from '@/data/arena';
import type { ElementId, Loadout } from '@/data/elements';
import { emptyCommand, type InputCommand } from '@/input/command';
import { applyLanding, findActive, resolveActiveContacts, resolveStudioHits, tryDodge, tryJump, updateAbilities } from './abilities';
import { captureActions, clearActions } from './input-buffer';
import { maxPoiseOf, updateBurn } from './combat';
import { updateHazards } from './hazards';
import {
  applyAim,
  applyMovement,
  clampToArena,
  createFighter,
  integrate,
  regenerate,
  resetForRound,
  separate,
  updateBlock,
} from './fighter';
import { expireWalls, resolveFighterWalls } from './obstacles';
import { updateProjectiles } from './projectiles';
import { createRng } from './rng';
import { isLive, ringOut, updateRound } from './rounds';
import type { Fighter, WorldState } from './types';
import { TICK_DT, ticks } from './types';
import { hostile } from './context';
import { LEAGUE_MATCH, clampToRing, enforceZones, offRing, tryClutch, updateClutch, updateLeagueRound } from './zones';
import { afterAvatarStep, updateAvatar } from './avatar';

export interface WorldOptions {
  elements: [ElementId, ElementId];
  /** Equipped abilities per seat. Omitted slots fall back to the default kit. */
  loadouts?: [Partial<Loadout> | undefined, Partial<Loadout> | undefined];
  seed?: number;
}

export const createWorld = ({ elements, loadouts, seed = 1 }: WorldOptions): WorldState => ({
  tick: 0,
  fighters: [
    createFighter(0, elements[0], loadouts?.[0]),
    createFighter(1, elements[1], loadouts?.[1]),
  ],
  projectiles: [],
  obstacles: [],
  hazards: [],
  events: [],
  round: {
    phase: 'intro',
    number: 1,
    phaseUntil: ticks(MATCH.introSeconds),
    lastWinner: null,
    matchWinner: null,
    clock: ticks(MATCH.roundSeconds),
  },
  rng: createRng(seed),
  hitstop: 0,
  nextProjectileId: 1,
  nextObstacleId: 1,
  nextHazardId: 1,
});

/** One bender in a league lineup, with their stat multipliers already resolved. */
export interface TeamSlot {
  element: ElementId;
  loadout?: Partial<Loadout>;
  powerScale?: number;
  speedScale?: number;
  chiCap?: number;
  chiRegenScale?: number;
  stability?: number;
  nerve?: number;
}

export interface LeagueWorldOptions {
  teams: [TeamSlot[], TeamSlot[]];
  seed?: number;
}

/** Lateral lanes for up to three teammates. */
export const LANES = [0, -8, 8];

/**
 * A 3v3 pro-bending world. Fighter ids run 0..n-1, home team first, and every
 * fighter carries its team so the shared hostile() filter keeps friendly fire
 * out of every ability, projectile and hazard.
 */
export const createLeagueWorld = ({ teams, seed = 1 }: LeagueWorldOptions): WorldState => {
  const fighters: Fighter[] = [];
  teams.forEach((slots, team) => slots.forEach((slot, lane) => {
    const f = createFighter(fighters.length, slot.element, slot.loadout);
    f.team = team;
    f.zone = 1;
    f.spawnX = LANES[lane] * (team === 0 ? 1 : -1);
    f.powerScale = slot.powerScale;
    f.speedScale = slot.speedScale;
    f.chiCap = slot.chiCap;
    f.chiRegenScale = slot.chiRegenScale;
    f.stability = slot.stability;
    f.nerve = slot.nerve;
    resetForRound(f, 0);
    fighters.push(f);
  }));
  const world = createWorld({ elements: ['fire', 'fire'], seed });
  world.fighters = fighters;
  world.mode = 'league';
  world.round.teamWins = [0, 0];
  world.round.clock = ticks(LEAGUE_MATCH.roundSeconds);
  return world;
};

/** The closest standing enemy — who a human's attacks resolve against. */
export const nearestEnemy = (world: WorldState, f: Fighter): Fighter | undefined => {
  let best: Fighter | undefined;
  let bestDistance = Infinity;
  for (const o of world.fighters) {
    if (!hostile(f, o) || o.state === 'down') continue;
    const d = Math.hypot(o.pos.x - f.pos.x, o.pos.z - f.pos.z);
    if (d < bestDistance) { best = o; bestDistance = d; }
  }
  return best;
};

const NEUTRAL = emptyCommand();

/**
 * Advances the world by exactly one tick.
 *
 * Mutates in place — the caller owns cloning if it needs history. Must stay
 * free of Three.js, the DOM and Math.random so the headless harness and any
 * future rollback layer can drive it.
 */
export const step = (world: WorldState, inputs: InputCommand[]): void => {
  world.events.length = 0;
  const live = isLive(world);
  world.fighters.forEach((f, i) => captureActions(f, inputs[i] ?? NEUTRAL, live));

  // Hitstop freezes the world except the counter that ends it. This is what
  // gives a landed hit its weight.
  if (world.hitstop > 0) {
    world.hitstop -= 1;
    return;
  }

  for (let i = 0; i < world.fighters.length; i++) {
    const f = world.fighters[i];
    const opponent = world.mode === 'league'
      ? nearestEnemy(world, f) ?? f
      : world.fighters[i === 0 ? 1 : 0];
    // Outside the fight phase, aim still tracks the mouse but nothing else
    // reads input — so the camera stays live between rounds without letting
    // anyone act during the intro.
    // Offstage is playable until the fighter passes the ring-out depth.
    // Mid edge-save the flight is scripted: no input until they land.
    const cmd = live && f.state !== 'down' && !f.clutch ? inputs[i] ?? NEUTRAL : NEUTRAL;
    f.previousPos = { ...f.pos };
    if (f.grounded) f.lastGroundedAt = world.tick;

    applyAim(f, inputs[i] ?? NEUTRAL);
    if (live && world.avatar) updateAvatar(world, f, cmd);

    if (live && world.mode === 'league') tryClutch(world, f, cmd);
    if (live) {
      updateBlock(f, cmd, world.tick);
      tryJump(world, f, cmd);
      tryDodge(world, f, cmd);
      updateAbilities(world, f, opponent, cmd);
    }

    applyLanding(world, f, moveFighter(f, cmd, world.tick, world.round.ring ? DUEL_RING.radius : 0));
    regenerate(f, world.tick);
    if (live) updateBurn(world, f);
    f.prevButtons = cmd.buttons;
    if (f.state === 'down') clearActions(f);
  }

  if (live) {
    for (const f of world.fighters) { resolveActiveContacts(world, f); resolveStudioHits(world, f); }
    updateProjectiles(world);
    expireWalls(world);
    updateHazards(world);
  }

  // A downed or falling fighter is scenery, not a collider — shoving a body
  // around during the K.O. freeze looks like a bug, and a fighter dropping past
  // the rim must not be nudged back onto the deck by the other one.
  const solid = (f: Fighter): boolean => f.state !== 'down' && !f.falling;
  const all = world.fighters;
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) if (solid(all[i]) && solid(all[j])) separate(all[i], all[j]);
  }
  // Walls block bodies as well as shots.
  for (const f of all) if (solid(f)) resolveFighterWalls(world, f);
  enforceBounds(world, live);
  if (world.mode === 'league') {
    if (live) enforceZones(world);
    // A save in flight when the whistle goes still finishes: nobody hangs in mid-air.
    else for (const f of all) if (f.clutch) updateClutch(world, f);
    updateLeagueRound(world);
    if (world.avatar) afterAvatarStep(world);
  } else {
    updateRound(world);
  }

  world.tick += 1;
};

/** Returns the landing impact speed, or 0 if the fighter did not touch down. */
const moveFighter = (f: Fighter, cmd: InputCommand, tick: number, ring: number): number => {
  switch (f.state) {
    case 'dash':
      // Velocity was set on entry; a dash does not steer.
      break;

    case 'down':
      f.vel.x *= 0.8;
      f.vel.z *= 0.8;
      break;

    case 'cast':
    case 'active':
    case 'recovery': {
      const profile = findActive(f)?.combat;
      applyMovement(f, cmd, TICK_DT, f.state === 'recovery' ? profile?.recoveryMove ?? 1 : profile?.castMove ?? 0.25);
      break;
    }
    case 'stagger':
      if (!f.grounded && tick >= f.hitControlAt) {
        applyMovement(f, cmd, TICK_DT, 0.3);
        break;
      }
      // Committed frames bleed off momentum instead of accepting new input —
      // this is what makes a whiffed cast punishable. Airborne momentum is
      // preserved, so an air cast still travels its arc.
      if (f.grounded) {
        f.vel.x *= 0.88;
        f.vel.z *= 0.88;
      }
      break;

    case 'channel': {
      // Channelling allows a slow shuffle so it is not a total commitment.
      const shuffled: InputCommand = {
        moveX: cmd.moveX * 0.35,
        moveZ: cmd.moveZ * 0.35,
        aimYaw: cmd.aimYaw,
        buttons: cmd.buttons,
      };
      applyMovement(f, shuffled, TICK_DT);
      break;
    }

    default:
      applyMovement(f, cmd, TICK_DT);
  }

  return integrate(f, TICK_DT, ring);
};

/**
 * Off the deck is a loss during a live round, and simply impassable otherwise
 * (nobody should be ringed out by the between-rounds reset).
 *
 * Crossing the rim does NOT kill you — it starts a fall. The round is only
 * scored once you have dropped FALL_DEPTH below the deck, which is what turns
 * a ring-out from an instant disappearance into the beat it deserves.
 *
 * Only the SHORT ENDS drop away. The long sides are rope rails and are handled
 * by bounceOffRails below.
 */
const enforceBounds = (world: WorldState, live: boolean): void => {
  for (const f of world.fighters) {
    if (f.benched) continue;
    if (f.falling) {
      // Already over the edge: wait for the drop to finish, then score it.
      if (f.y <= -FALL_DEPTH) ringOut(world, f.id);
      bounceOffRails(world, f, live);
      continue;
    }

    // The ropes catch you whatever else is happening — mid-dash, staggered,
    // knocked down. There is no state in which you fall out of the side of the
    // ring, which is the entire promise the rail makes.
    bounceOffRails(world, f, live);

    if (f.state === 'down') {
      clampToArena(f);
      if (world.round.ring) clampToRing(f);
      continue;
    }

    if (distanceToDrop(f.pos.z) < 0 || offRing(world, f)) {
      if (!live) {
        clampToArena(f);
        if (world.round.ring) clampToRing(f);
        continue;
      }
      // Momentum is kept, so being blasted off carries you outward as you go.
      f.falling = true;
      f.grounded = false;
      f.blocking = false;
      f.reflecting = false;

      world.events.push({ type: 'fall', fighter: f.id });
    }
  }
};

/**
 * The rope rails on the two long sides.
 *
 * A fighter who reaches them is clamped back inside and has their lateral
 * velocity REFLECTED, scaled by RAIL.restitution — so a hard sideways shove
 * comes back at you rather than ending the round. Arriving fast enough also
 * breaks poise: slamming someone into the ropes is a real use of knockback,
 * and it costs them the cast they were in the middle of.
 *
 * No HP damage. The damage budget in elements.ts is balanced per element and
 * the rail belongs to neither of them.
 */
const bounceOffRails = (world: WorldState, f: Fighter, live: boolean): void => {
  const limit = ARENA.halfWidth - f.radius;
  if (Math.abs(f.pos.x) <= limit) return;

  const side = Math.sign(f.pos.x);
  f.pos.x = side * limit;

  // Only reflect a velocity heading INTO the rail; a fighter already travelling
  // back inboard must not be flung about by touching it a second time.
  const incoming = f.vel.x + f.knockback.x;
  const into = incoming * side > 0;
  const speed = Math.abs(incoming);
  const shoved = Math.abs(f.knockback.x) > 2 || f.state === 'dash' || f.state === 'stagger';
  if (into) {
    f.vel.x = 0;
    f.knockback.x = shoved ? -incoming * RAIL.restitution : 0;
  }

  if (!live || !into || !shoved || world.tick < f.railHitUntil) return;
  f.railHitUntil = world.tick + ticks(0.35);

  world.events.push({
    type: 'railHit',
    fighter: f.id,
    pos: { x: f.pos.x, z: f.pos.z },
    height: f.y,
    speed,
  });

  // A slam. Scaled by how far past the threshold they arrived, so walking into
  // the ropes does nothing and being blasted into them at 25u/s does plenty.
  if (speed < RAIL.slamSpeed || f.state === 'down') return;

  const over = Math.min(2, (speed - RAIL.slamSpeed) / RAIL.slamSpeed);
  f.poise -= RAIL.slamPoise * (0.5 + over);
  f.poiseLockUntil = world.tick + ticks(FIGHTER.poiseRegenDelay);

  const damage = RAIL.slamDamage * (0.6 + over * 1.2) * FIGHTER.damageScale;
  f.hp = Math.max(0, f.hp - damage);
  f.damageTaken += damage;

  // The slam reads as a hit like any other: flash, flinch away from the rail,
  // and a weight the camera and HUD can scale themselves against.
  const weight = hitWeight(damage);
  f.lastHitWeight = weight;
  f.hitFlashUntil = world.tick + ticks(IMPACT.flashSeconds);
  f.flinchUntil = world.tick + ticks(IMPACT.flinchSeconds);
  f.flinchDirX = side;
  f.flinchDirZ = 0;

  world.events.push({
    type: 'hit',
    target: f.id,
    pos: { x: f.pos.x, z: f.pos.z },
    damage,
    element: f.element,
    weight,
  });

  if (f.poise <= 0) {
    f.poise = maxPoiseOf(f);
    f.state = 'stagger';
    f.stateUntil = world.tick + ticks(FIGHTER.staggerSeconds);
    f.activeAbility = null;
    f.abilityFired = false;
    f.blocking = false;
    world.events.push({ type: 'stagger', fighter: f.id });
  }

  if (f.hp <= 0 && world.mode !== 'league') {
    f.state = 'down';
    f.stateUntil = world.tick + ticks(9999);
    f.activeAbility = null;
    f.blocking = false;
  }
};
