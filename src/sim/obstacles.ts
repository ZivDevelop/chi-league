import type { AbilityDef } from '@/data/elements';
import type { Fighter, FighterId, Obstacle, WorldState } from './types';
import { ticks } from './types';
import { yawToDir, type Vec2 } from './vec';

/**
 * Earth Wall. A slab is stored as a centre point plus the caster's facing; the
 * wall itself extends PERPENDICULAR to that facing, so it stands across the
 * line of fire rather than along it.
 */
export const spawnWall = (world: WorldState, f: Fighter, def: AbilityDef): void => {
  const spec = def.wall;
  if (!spec) return;

  const dir = yawToDir(f.yaw);
  // Placed just in front of the caster: close enough to duck behind, far
  // enough that it never traps them inside their own cover.
  const distance = f.radius + spec.thickness + 1.35;

  const obstacle: Obstacle = {
    id: world.nextObstacleId++,
    owner: f.id,
    y: f.y,
    pos: { x: f.pos.x + dir.x * distance, z: f.pos.z + dir.z * distance },
    yaw: f.yaw,
    halfWidth: spec.halfWidth,
    height: spec.height,
    thickness: spec.thickness,
    hp: spec.hp,
    maxHp: spec.hp,
    expiresAt: world.tick + ticks(spec.seconds),
  };

  world.obstacles.push(obstacle);
  world.events.push({ type: 'wallUp', obstacle });
};

/** Local coordinates of a point relative to a slab: `along` and `across`. */
const toLocal = (o: Obstacle, x: number, z: number): { along: number; across: number } => {
  const forward = yawToDir(o.yaw);
  const right = { x: -forward.z, z: forward.x };
  const dx = x - o.pos.x;
  const dz = z - o.pos.z;
  return {
    // Along the face of the wall.
    along: dx * right.x + dz * right.z,
    // Through the wall.
    across: dx * forward.x + dz * forward.z,
  };
};

/**
 * Sweeps an attack segment against every wall.
 * Returns the wall it struck plus the impact point, or null.
 *
 * YOUR OWN WALL IS COVER, NOT A CAGE. Pass `ignoreOwner` and slabs raised by
 * that fighter are skipped. Without it the wall was self-defeating in a way
 * that made the ability actively bad to press: Earth Wall lands 2.35u in front
 * of the caster and stands 2.3u tall against a 1.92u jump apex, so Stone raised
 * cover and was then sealed behind it — every bolt, lash and beam of their own
 * detonated on the inside face, and `damageWall` charged the shot's damage to
 * their own slab, so about six of their own shots demolished it. Cover you
 * cannot shoot out of is not cover; it is a self-inflicted stagger.
 *
 * Bodies are deliberately NOT exempt (see resolveFighterWalls) — the slab is
 * solid to everyone, which is what "break it or go around" means. The asymmetry
 * is the ability: a window for you, a wall for them.
 */
export const sweepAgainstWalls = (
  world: WorldState,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  height: number,
  radius: number,
  ignoreOwner?: FighterId,
): { obstacle: Obstacle; point: Vec2 } | null => {
  for (const o of world.obstacles) {
    if (ignoreOwner !== undefined && o.owner === ignoreOwner) continue;
    // Shots that clear the top pass over — height is a real dimension here.
    if (height - radius > (o.y ?? 0) + o.height || height + radius < (o.y ?? 0)) continue;

    const a = toLocal(o, x0, z0);
    const b = toLocal(o, x1, z1);

    const limit = o.thickness / 2 + radius;

    // Did the segment cross the slab plane this tick? Either end sitting inside
    // the slab counts: a segment that STARTED inside and left the far side used
    // to satisfy neither test and passed through untouched.
    const crossed =
      (a.across > limit && b.across < -limit) ||
      (a.across < -limit && b.across > limit) ||
      Math.abs(a.across) <= limit;
    const inside = Math.abs(b.across) <= limit;
    if (!crossed && !inside) continue;

    // Interpolate to the crossing point and check it is within the width.
    const t = crossed ? Math.abs(a.across) / Math.max(1e-6, Math.abs(a.across - b.across)) : 1;
    const along = a.along + (b.along - a.along) * t;
    if (Math.abs(along) > o.halfWidth + radius) continue;

    return {
      obstacle: o,
      point: { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t },
    };
  }

  return null;
};

/** Damages a wall and destroys it once it is spent. */
export const damageWall = (world: WorldState, o: Obstacle, damage: number, at: Vec2): void => {
  o.hp -= damage;
  world.events.push({ type: 'wallHit', pos: { x: at.x, z: at.z }, obstacle: o.id });

  if (o.hp <= 0) {
    world.obstacles = world.obstacles.filter((w) => w.id !== o.id);
    world.events.push({ type: 'wallBreak', pos: { x: o.pos.x, z: o.pos.z } });
  }
};

/** Pushes a fighter out of any wall they are standing in. */
export const resolveFighterWalls = (world: WorldState, f: Fighter): void => {
  for (const o of world.obstacles) {
    // Walls only block bodies at ground level; you can jump over a low one.
    if (f.y > (o.y ?? 0) + o.height || f.y + f.height < (o.y ?? 0)) continue;

    const local = toLocal(o, f.pos.x, f.pos.z);
    const limit = o.thickness / 2 + f.radius;
    if (Math.abs(local.across) >= limit) continue;
    if (Math.abs(local.along) >= o.halfWidth + f.radius) continue;

    const forward = yawToDir(o.yaw);
    const into = f.vel.x * forward.x + f.vel.z * forward.z;

    // EJECT THE WAY THEY CAME, not out of the nearest face.
    //
    // The nearest face is only the right answer while a fighter is barely
    // clipping the slab. Anything that drives them deep — a hard knockback, the
    // body-separation pass that runs immediately before this one, a dash — can
    // carry them past the centre plane in a single tick, and then "nearest
    // face" spits them out the FAR side. From the player's seat that reads as
    // being shoved straight through solid cover, which is the one thing the
    // wall is sold on not allowing. Their direction of travel through the slab
    // says which side they entered from, so use that and fall back to the
    // nearest face only when they are not moving through it at all.
    let sign = local.across >= 0 ? 1 : -1;
    if (into > 0.01) sign = -1;
    else if (into < -0.01) sign = 1;

    // Move them to exactly the near face rather than by a magnitude, so the
    // reversed sign lands them in the right place instead of overshooting.
    const delta = sign * limit - local.across;
    f.pos.x += forward.x * delta;
    f.pos.z += forward.z * delta;

    // Kill the velocity component heading into the wall so they do not judder.
    if (into * sign < 0) {
      f.vel.x -= forward.x * into;
      f.vel.z -= forward.z * into;
    }
  }
};

/**
 * True if a wall stands between two points — used by the bot and by hitscan.
 * `ignoreOwner` is the ATTACKER, so nobody is ever blocked by their own cover.
 */
export const blockedByWall = (
  world: WorldState,
  from: Vec2,
  to: Vec2,
  height: number,
  ignoreOwner?: FighterId,
): boolean =>
  !!world.sceneryBlocked?.(from, to, height, 0.1) ||
  sweepAgainstWalls(world, from.x, from.z, to.x, to.z, height, 0.1, ignoreOwner) !== null;

export const expireWalls = (world: WorldState): void => {
  if (!world.obstacles.length) return;
  const survivors = world.obstacles.filter((o) => world.tick < o.expiresAt);
  if (survivors.length !== world.obstacles.length) {
    for (const o of world.obstacles) {
      if (!survivors.includes(o)) {
        world.events.push({ type: 'wallBreak', pos: { x: o.pos.x, z: o.pos.z } });
      }
    }
    world.obstacles = survivors;
  }
};
