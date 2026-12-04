import { launchVelocity } from './aim';
import { targets, hostile } from './context';
import { distanceToEdge } from '@/data/arena';
import type { AbilityDef } from '@/data/elements';
import { BLOCK_PARRY_WINDOW, applyDamage, rewardParry } from './combat';
import { spawnHazard } from './hazards';
import { overlapsHeight } from './fighter';
import { damageWall, sweepAgainstWalls } from './obstacles';
import type { Fighter, Projectile, WorldState } from './types';
import { TICK_DT, ticks } from './types';
import { yawToDir } from './vec';
import { COMBO } from '@/data/combos';
import { openCallFor } from './marks';

/** Lateral distance from the spine to the throwing hand. Matches the rig. */
const HAND_OFFSET = 0.45;

/**
 * Clash detection uses the projectile's dense core, not its glowing corona —
 * a near miss should look close, not cancel the shot.
 */
const CLASH_CORE = 0.6;

/**
 * How alike two projectiles must be to destroy each other. Below this, the
 * heavier one ploughs through: a thrown boulder does not get stopped by a gust.
 */
const CLASH_PARITY = 0.85;

/** Damage retained by a projectile sent back by Air Shield. */
const REFLECT_DAMAGE = 0.7;

/**
 * THE PARRY WINDOW. Deflecting this soon after raising the guard counts as a
 * read rather than a wall, and returns the shot at full strength and faster.
 * Short enough that it cannot be fished for by holding the button.
 */
const REFLECT_PARRY_WINDOW = 0.22;
const REFLECT_PARRY_DAMAGE = 1.15;
const REFLECT_PARRY_SPEED = 1.5;

/** How far off its heading a deflected shot is kicked, radians (~75°). */
const DEFLECT_ANGLE = 1.3;

/**
 * SAME-ELEMENT PARRY: return to sender, stronger.
 *
 * Parrying a shot of your OWN element is not a block, it is a seizure. The
 * energy already answers to you, so the guard does not swat it aside — it takes
 * it over and sends it home harder and faster than it arrived. A foreign
 * element cannot be bent by you at all and falls through to deflect(), which
 * neutralises it instead.
 *
 * This is deliberately the strongest single reward in the defensive kit, and it
 * is the one place the old "a parry must never deal damage" rule is relaxed —
 * because it is not free damage, it is damage you can only get by reading a
 * mirror of your own weapon. It is also what makes a same-element matchup play
 * differently from a cross-element one: throwing your signature shot at someone
 * who bends the same thing is a genuine risk.
 *
 * Bigger than the Air Shield numbers above (1.15x / 1.5x) on purpose. The
 * shield is a held ability you can plan around; this is a 0.2s read.
 */
const RETURN_DAMAGE = 1.6;
const RETURN_SPEED = 1.7;
const RETURN_KNOCKBACK = 1.4;

const returnToSender = (world: WorldState, p: Projectile, parrier: Fighter): void => {
  p.owner = parrier.id;
  p.vel.x = -p.vel.x * RETURN_SPEED;
  p.vel.z = -p.vel.z * RETURN_SPEED;
  p.vy = 0;
  p.damage *= RETURN_DAMAGE;
  p.knockback *= RETURN_KNOCKBACK;
  // The rider comes off: you seized the body, not the technique behind it.
  p.status = undefined;
  // A fresh threat to its original owner, so it gets its hit back.
  p.spent = false;
  p.expiresAt = world.tick + ticks(1.6);
  world.events.push({
    type: 'reflect',
    pos: { x: p.pos.x, z: p.pos.z },
    height: p.height,
    element: p.element,
    by: parrier.id,
  });
};

/**
 * Spawns an ability's bodies. One for a plain shot, or a symmetric fan when the
 * ability declares a `spread` — the fan is what makes Gale's damage a function
 * of range, since the crescents diverge faster than they grow.
 */
export const spawnProjectile = (world: WorldState, f: Fighter, def: AbilityDef): void => {
  const spec = def.projectile;
  if (!spec) return;

  const count = def.spread?.count ?? 1;
  const step = def.spread?.angle ?? 0;
  const first = -((count - 1) / 2) * step;
  // One id for the whole press, so the first blade to land can spend the rest.
  const volley = count > 1 ? world.nextProjectileId : 0;

  for (let i = 0; i < count; i++) {
    spawnOne(
      world,
      f,
      def,
      f.yaw + first + i * step,
      volley,
      count > 1 ? (i % 2 ? -1 : 1) : undefined,
    );
  }
};

/**
 * How far a lob carries: as deep as the enemy nearest the thrower's aim line.
 * Range only, never direction: the rock flies exactly where it was thrown, so
 * a bad aim misses. A lob thrown at nobody keeps its natural arc.
 */
const lobAim = (world: WorldState, f: Fighter, spec: NonNullable<AbilityDef['projectile']>, height: number): number => {
  const g = spec.gravity!; const rise = spec.rise!;
  const flight = (rise + Math.sqrt(rise * rise + 2 * g * Math.max(0, height))) / g;
  const dir = yawToDir(f.yaw);
  let best = Infinity; let range = 0;
  for (const o of targets(world, f)) {
    if (o.benched) continue;
    const x = o.pos.x + o.vel.x * flight * 0.75 - f.pos.x;
    const z = o.pos.z + o.vel.z * flight * 0.75 - f.pos.z;
    const along = x * dir.x + z * dir.z;
    if (along <= 0) continue;
    const side = x * dir.z - z * dir.x;
    if (Math.abs(side) > along * 0.58 + 1) continue;
    if (Math.abs(side) < best) { best = Math.abs(side); range = along; }
  }
  if (!range) return 1;
  return Math.max(0.12, Math.min(1.3, range / (spec.speed * flight)));
};

const spawnOne = (
  world: WorldState,
  f: Fighter,
  def: AbilityDef,
  yaw: number,
  volley: number,
  handOverride?: 1 | -1,
): void => {
  const spec = def.projectile!;
  const dir = yawToDir(yaw);
  // Spawn clear of the caster's own body so it cannot collide on frame one.
  const offset = f.radius + spec.radius + 0.15;

  // Fired from the throwing hand, not the centre of the chest. This matches
  // the strike animation, and it matters mechanically: two fighters facing
  // each other both fire from their own right, so their shots travel on
  // PARALLEL lines ~0.9u apart and pass cleanly instead of annihilating every
  // single time. Clashes then happen when shots genuinely converge, which is
  // what makes them an event rather than the default outcome.
  const right = { x: -dir.z, z: dir.x };
  const hand = HAND_OFFSET * (handOverride ?? def.hand ?? 1);

  const projectile: Projectile = {
    id: world.nextProjectileId++,
    owner: f.id,
    ability: def.id,
    element: f.element,
    pos: {
      x: f.pos.x + dir.x * offset + right.x * hand,
      z: f.pos.z + dir.z * offset + right.z * hand,
    },
    vel: { x: dir.x * spec.speed * (world.mode ? Math.cos(f.aimPitch ?? 0) : 1), z: dir.z * spec.speed * (world.mode ? Math.cos(f.aimPitch ?? 0) : 1) },
    radius: spec.radius,
    damage: def.damage,
    poiseDamage: def.poiseDamage,
    knockback: def.knockback,
    expiresAt: world.tick + Math.max(1, ticks(spec.lifetime)),
    // Fired from the caster's own elevation, so an airborne shot flies high.
    height: f.y + spec.height,
    // A lob leaves the hand climbing; a flat shot does not.
    vy: (spec.rise ?? 0) + (world.mode ? Math.sin(f.aimPitch ?? 0) * spec.speed : 0),
    gravity: spec.gravity ?? 0,
    growth: spec.growth ?? 0,
    curve: spec.curve ?? 0,
    body: spec.body ?? 'plasma',
    pierce: spec.pierce ?? false,
    spent: false,
    volley,
    onImpact: def.onImpact,
    hazard: def.hazard,
    hitstop: def.combat.hitstop,
    status: def.status,
  };

  // A lob is thrown for range along the aim; where it lands sideways is the thrower's job.
  if ((!world.mode || world.mode === 'league') && spec.rise && spec.gravity) {
    const scale = lobAim(world, f, spec, projectile.height);
    projectile.vel = { x: projectile.vel.x * scale, z: projectile.vel.z * scale };
  }
  if(world.mode&&world.sceneryRay?.({...f.pos,y:projectile.height},{...projectile.pos,y:projectile.height}))projectile.pos={...f.pos};
  if(world.mode&&f.aimTarget){
    const velocity=launchVelocity({...projectile.pos,y:projectile.height},f.aimTarget,spec.speed,spec.gravity??0,yaw-f.yaw);
    projectile.vel={x:velocity.x,z:velocity.z};projectile.vy=velocity.y;
  }
  world.projectiles.push(projectile);
  world.events.push({ type: 'spawn', projectile });
};

/**
 * The burst a projectile leaves where it dies. Resolved against the impact
 * POINT rather than the shooter's aim, so it catches a target who sidestepped
 * the body itself — dodging the boulder should not also dodge the debris.
 */
const shatter = (world: WorldState, p: Projectile, x: number, z: number): void => {
  // A shot may leave burning ground behind whether or not it carries a burst.
  if (p.hazard) spawnHazard(world, world.fighters[p.owner], x, z, p.hazard);

  const spec = p.onImpact;
  if (!spec) return;

  world.events.push({
    type: 'shatter',
    ability: p.ability,
    pos: { x, z },
    height: Math.max(0.2, p.height),
    radius: spec.radius,
    element: p.element,
  });

  for (const target of targets(world, world.fighters[p.owner])) {
  const dx = target.pos.x - x;
  const dz = target.pos.z - z;
  const dist = Math.hypot(dx, dz);
  if (dist > spec.radius + target.radius) continue;
  // Ground-coupled, like every other shockwave in the game: clearing it in the
  // air is a real answer.
  if (target.y > 1.0) return;

  const len = dist || 1;
  applyDamage(world, {
    attacker: world.fighters[p.owner],
    target,
    ability: p.ability, height: p.height,
    damage: spec.damage,
    poiseDamage: spec.poiseDamage,
    knockback: spec.knockback,
    dirX: dx / len,
    dirZ: dz / len,
    pos: { x: target.pos.x, z: target.pos.z },
    element: p.element,
    status: spec.status,
    hitstop: p.hitstop,
  });
  }
};

/**
 * Reverses a projectile back at its sender (Air Shield). It keeps its damage
 * but changes owner, so the reflector earns the hit.
 */
const reflect = (world: WorldState, p: Projectile, reflector: Fighter): void => {
  // A COUNTER: deflecting inside the first moments of raising the guard is a
  // read, not a wall you stood behind. Holding the shield up and waiting still
  // works, it just returns a weaker shot — the reward is for the timing.
  const heldFor = world.tick - reflector.guardRaisedAt;
  const parried = heldFor <= ticks(REFLECT_PARRY_WINDOW);

  p.owner = reflector.id;
  p.vel.x = -p.vel.x;
  p.vel.z = -p.vel.z;
  p.vy = 0;

  if (parried) {
    // Returned faster and at full strength. The speed matters as much as the
    // damage: the original owner has far less time to answer their own shot.
    p.damage *= REFLECT_PARRY_DAMAGE;
    p.vel.x *= REFLECT_PARRY_SPEED;
    p.vel.z *= REFLECT_PARRY_SPEED;
  } else {
    // Returned, not stolen: a reflected shot lands softer than the original.
    // At full power the shield turned every enemy projectile into Gale's best
    // damage source, which made a low-damage kit hit harder than the aggressor.
    p.damage *= REFLECT_DAMAGE;
  }
  p.status = undefined;
  // A returned shot is a fresh threat to its original owner, so it gets its
  // hit back — but it keeps whatever burst it was carrying.
  p.spent = false;
  // Fresh lifetime for the return trip.
  p.expiresAt = world.tick + ticks(1.6);
  world.events.push({
    type: 'reflect',
    pos: { x: p.pos.x, z: p.pos.z },
    height: p.height,
    element: p.element,
    by: reflector.id,
  });
};

/**
 * Knocks a projectile aside on a timed block (the universal parry).
 *
 * Unlike `reflect`, the shot is NOT sent back at its owner — it is neutralised
 * and thrown off to the side, where it fizzles harmlessly. All the reward is in
 * the negate (you took no damage) and the spectacle (the body sails away); it
 * must never become a source of damage, or every kit would have Air Shield.
 */
const deflect = (world: WorldState, p: Projectile, blocker: Fighter): void => {
  const speed = Math.hypot(p.vel.x, p.vel.z) || 1;
  const hx = p.vel.x / speed;
  const hz = p.vel.z / speed;

  // Kick it OUTWARD — pick the side of the heading that points away from the
  // blocker, so the shot always sails off past them rather than back through
  // them. Deterministic (no Math.random — the sim is replay-safe): the sign
  // comes from which side of the shot's path the blocker sits on.
  const toBlockerX = blocker.pos.x - p.pos.x;
  const toBlockerZ = blocker.pos.z - p.pos.z;
  const cross = hx * toBlockerZ - hz * toBlockerX;
  const sign = cross >= 0 ? 1 : -1;
  const a = DEFLECT_ANGLE * sign;
  const cos = Math.cos(a);
  const sin = Math.sin(a);

  p.vel.x = (hx * cos - hz * sin) * speed;
  p.vel.z = (hx * sin + hz * cos) * speed;
  // A small upward kick so a heavy body arcs as it tumbles off, instead of
  // skating flat along the deck.
  p.vy = Math.max(p.vy, 3);

  // Neutralise it completely: it belongs to nobody's offence now.
  p.owner = blocker.id;
  p.spent = true;
  p.status = undefined;
  p.onImpact = undefined;
  p.hazard = undefined;
  p.gravity = p.gravity || 12; // let it fall out of the air and fizzle
  // A short life: long enough to read as "knocked away", not long enough to
  // loiter as a hazard.
  p.expiresAt = Math.min(p.expiresAt, world.tick + ticks(0.8));

  world.events.push({
    type: 'deflect',
    fighter: blocker.id,
    pos: { x: p.pos.x, z: p.pos.z },
    height: p.height,
    element: p.element,
    dirX: p.vel.x / speed,
    dirZ: p.vel.z / speed,
  });
};

/**
 * Head-on projectile clashes: two opposing shots that meet destroy each other
 * in a burst. Requested behaviour — trading bolts should feel like a duel of
 * attacks, not two ghosts passing through each other.
 */
const resolveClashes = (world: WorldState): Set<number> => {
  const dead = new Set<number>();

  for (let i = 0; i < world.projectiles.length; i++) {
    const a = world.projectiles[i];
    if (dead.has(a.id)) continue;

    for (let j = i + 1; j < world.projectiles.length; j++) {
      const b = world.projectiles[j];
      if (dead.has(b.id)) continue;
      // Only opposing shots clash; your own volley flies in formation.
      if (!hostile(world.fighters[a.owner], world.fighters[b.owner])) continue;

      // Only genuinely opposing shots clash. Two bolts crossing at an angle
      // fly past each other, as they should.
      const speedA = Math.hypot(a.vel.x, a.vel.z) || 1;
      const speedB = Math.hypot(b.vel.x, b.vel.z) || 1;
      const heading =
        (a.vel.x * b.vel.x + a.vel.z * b.vel.z) / (speedA * speedB);
      if (heading > -0.3) continue;

      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const dy = b.height - a.height;
      const reach = (a.radius + b.radius) * CLASH_CORE;
      // Sweep both paths over this tick: at closing speeds of ~60u/s the
      // point-overlap test misses the meeting entirely.
      const rvx = (b.vel.x - a.vel.x) * TICK_DT;
      const rvz = (b.vel.z - a.vel.z) * TICK_DT;
      const closest = closestApproach(dx, dz, rvx, rvz);
      if (closest > reach || Math.abs(dy) > reach + 0.3) continue;

      const point = {
        pos: { x: (a.pos.x + b.pos.x) / 2, z: (a.pos.z + b.pos.z) / 2 },
        height: (a.height + b.height) / 2,
      };

      // Power decides the outcome. Comparable shots annihilate; a heavier one
      // survives, blunted by whatever it just smashed through.
      const strong = a.damage >= b.damage ? a : b;
      const weak = strong === a ? b : a;
      const parity = weak.damage / Math.max(strong.damage, 0.001);

      dead.add(weak.id);
      if (parity > CLASH_PARITY) {
        dead.add(strong.id);
      } else {
        strong.damage -= weak.damage;
        strong.poiseDamage *= 0.5;
        if (strong.damage <= 1) dead.add(strong.id);
      }

      world.events.push({
        type: 'clash',
        pos: point.pos,
        height: point.height,
        a: a.element,
        b: b.element,
      });
      break;
    }
  }

  return dead;
};

/** Minimum distance between a point and a segment swept from (dx,dz) by (vx,vz). */
const closestApproach = (dx: number, dz: number, vx: number, vz: number): number => {
  const vv = vx * vx + vz * vz;
  if (vv < 1e-9) return Math.hypot(dx, dz);
  const t = Math.max(0, Math.min(1, -(dx * vx + dz * vz) / vv));
  return Math.hypot(dx + vx * t, dz + vz * t);
};

/**
 * Integrates and resolves every projectile.
 *
 * Uses swept collision rather than a per-tick point test: a 30 u/s bolt covers
 * half a metre per tick, so a naive overlap check would tunnel straight
 * through a fighter at high speed.
 */
/** The foe a teammate of `owner` has called a combo on, if any (nearest first). */
const calledTargetFor = (world: WorldState, owner: Fighter): Fighter | undefined => {
  let best: Fighter | undefined; let bestD = Infinity;
  for (const o of world.fighters) {
    if (o.state === 'down' || o.falling || !o.marks.length || !openCallFor(world, o, owner)) continue;
    const d = Math.hypot(o.pos.x - owner.pos.x, o.pos.z - owner.pos.z);
    if (d < bestD) { best = o; bestD = d; }
  }
  return best;
};

export const updateProjectiles = (world: WorldState): void => {
  const clashed = resolveClashes(world);
  const survivors: Projectile[] = [];

  for (const p of world.projectiles) {
    if (clashed.has(p.id)) continue;

    // A curving shot is steered BEFORE the sweep, so the swept segment is the
    // path it actually takes this tick and the collision stays honest.
    if (p.curve !== 0) {
      const speed = Math.hypot(p.vel.x, p.vel.z) || 1;
      // Perpendicular to the current heading: the turn follows the shot round
      // rather than dragging it sideways off a fixed axis.
      const rightX = -p.vel.z / speed;
      const rightZ = p.vel.x / speed;
      p.vel.x += rightX * p.curve * TICK_DT;
      p.vel.z += rightZ * p.curve * TICK_DT;
      // Renormalise so curving never turns into acceleration.
      const after = Math.hypot(p.vel.x, p.vel.z) || 1;
      p.vel.x = (p.vel.x / after) * speed;
      p.vel.z = (p.vel.z / after) * speed;
    }

    // COMBO AIM ASSIST. A shot from a teammate of whoever called a mark bends
    // gently toward the called foe, as long as it is already heading their way.
    const owner = world.fighters[p.owner];
    const called = owner && !p.spent ? calledTargetFor(world, owner) : undefined;
    if (called) {
      const speed = Math.hypot(p.vel.x, p.vel.z) || 1;
      const tx = called.pos.x - p.pos.x, tz = called.pos.z - p.pos.z;
      const d = Math.hypot(tx, tz) || 1;
      const hx = p.vel.x / speed, hz = p.vel.z / speed;
      const dot = (hx * tx + hz * tz) / d;
      if (dot > 0.75) {
        const want = Math.atan2(tz, tx), have = Math.atan2(hz, hx);
        let turn = want - have;
        while (turn > Math.PI) turn -= 2 * Math.PI;
        while (turn < -Math.PI) turn += 2 * Math.PI;
        const max = COMBO.homing * TICK_DT;
        const a = have + Math.max(-max, Math.min(max, turn));
        p.vel.x = Math.cos(a) * speed;
        p.vel.z = Math.sin(a) * speed;
      }
    }

    const startX = p.pos.x;
    const startZ = p.pos.z;
    const nextX = startX + p.vel.x * TICK_DT;
    const nextZ = startZ + p.vel.z * TICK_DT;

    if (p.gravity > 0 || p.vy !== 0) {
      p.vy -= p.gravity * TICK_DT;
      p.height += p.vy * TICK_DT;
    }
    // A fanning gust widens as it travels, so it is easy to land at range and
    // hard to stack two of at range — the growth and the spread fight.
    if (p.growth > 0) p.radius += p.growth * TICK_DT;

    // Ground strike for arcing shots. A flat shot rolling along the deck (a
    // wide wave, a bowled boulder) skims it instead of bursting on frame one.
    const arcing = p.gravity > 0 || p.vy !== 0 || !!world.floorAt;
    if (arcing && p.height - p.radius <= (world.floorAt?.(nextX,nextZ,p.height) ?? 0)) {
      shatter(world, p, nextX, nextZ);
      world.events.push({ type: 'expire', pos: { x: nextX, z: nextZ }, element: p.element });
      continue;
    }

    // Walls stop shots before bodies do — that is the entire point of cover.
    // p.owner, so a shot never detonates on (or chews through) its own cover.
    // A parried body has already been reassigned to the parrier, which is
    // correct: once it is yours, your wall stops being in its way.
    if (world.sceneryBlocked?.({x:startX,z:startZ},{x:nextX,z:nextZ},p.height,p.radius)) {
      shatter(world,p,startX,startZ); continue;
    }
    const wallHit = sweepAgainstWalls(
      world, startX, startZ, nextX, nextZ, p.height, p.radius, p.owner,
    );
    if (wallHit) {
      damageWall(world, wallHit.obstacle, p.damage, wallHit.point);
      shatter(world, p, wallHit.point.x, wallHit.point.z);
      continue;
    }

    const candidates = targets(world,world.fighters[p.owner]).flatMap(target => {
      if (!overlapsHeight(target,p.height-p.radius,p.height+p.radius)) return [];
      // A called target is easier to land on for the caller's teammates.
      const radius = owner && openCallFor(world, target, owner) ? p.radius * COMBO.aimRadius : p.radius;
      const hit = sweptCircleHit(startX,startZ,nextX,nextZ,radius,target.pos.x,target.pos.z,target.radius);
      return hit ? [{target,hit,d:Math.hypot(hit.x-startX,hit.z-startZ)}] : [];
    }).sort((a,b)=>a.d-b.d);
    const {target,hit} = candidates[0] ?? {};
    const clearsVertically = !!target;
    if (target && hit && clearsVertically && target.state !== 'down' && !p.spent) {
      // Air Shield: the shot is returned, not absorbed.
      if (target.reflecting) {
        reflect(world, p, target);
        survivors.push(p);
        continue;
      }

      // A TIMED BLOCK deflects the shot aside rather than eating it. Held (or
      // mistimed) blocking falls through to applyDamage, which applies the
      // ordinary chip reduction and shatters the body as before.
      if (
        target.blocking &&
        world.tick - target.blockRaisedAt <= ticks(BLOCK_PARRY_WINDOW)
      ) {
        // Your own element is seized and sent back; anything else can only be
        // knocked aside. Either way the read itself pays — see rewardParry.
        if (p.element === target.element) returnToSender(world, p, target);
        else deflect(world, p, target);
        rewardParry(world, target, p.pos);
        survivors.push(p);
        continue;
      }

      const attacker = world.fighters[p.owner];
      const len = Math.hypot(p.vel.x, p.vel.z) || 1;
      const result = applyDamage(world, {
        attacker,
        target,
        damage: p.damage,
        poiseDamage: p.poiseDamage,
        knockback: p.knockback,
        dirX: p.vel.x / len,
        dirZ: p.vel.z / len,
        pos: hit,
        element: p.element,
        ability: p.ability, height: p.height,
        status: p.status,
        hitstop: p.hitstop,
      });
      // Passing through i-frames keeps the projectile alive — dodging should
      // beat the shot, not delete it mid-flight for free.
      if (result !== 'evaded') {
        // The rest of the fan is now dead weight: a volley delivers one hit
        // however many blades were in it.
        if (p.volley > 0) {
          for (const sibling of world.projectiles) {
            if (sibling.volley === p.volley) sibling.spent = true;
          }
        }
        // A piercing body flies on, but is spent: it cannot hit twice, so
        // piercing buys reach and spectacle, never extra damage.
        if (!p.pierce) {
          shatter(world, p, hit.x, hit.z);
          continue;
        }
        p.spent = true;
      }
    }

    p.pos.x = nextX;
    p.pos.z = nextZ;

    if (world.tick >= p.expiresAt) {
      shatter(world, p, p.pos.x, p.pos.z);
      world.events.push({ type: 'expire', pos: { x: p.pos.x, z: p.pos.z }, element: p.element });
      continue;
    }

    // Fizzle a little past the rim so shots visibly clear the arena.
    if (world.mode !== 'invasion' && distanceToEdge(p.pos.x, p.pos.z) < -3) {
      world.events.push({ type: 'expire', pos: { x: p.pos.x, z: p.pos.z }, element: p.element });
      continue;
    }

    survivors.push(p);
  }

  world.projectiles = survivors;
};

/**
 * Sweeps a circle of `r` from (x0,z0) to (x1,z1) against a static circle.
 * Returns the impact point, or null.
 */
const sweptCircleHit = (
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  r: number,
  cx: number,
  cz: number,
  cr: number,
): { x: number; z: number } | null => {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const fx = x0 - cx;
  const fz = z0 - cz;
  const radius = r + cr;

  const a = dx * dx + dz * dz;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - radius * radius;

  // Already overlapping at the start of the sweep.
  if (c <= 0) return { x: x0, z: z0 };
  if (a < 1e-9) return null;

  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sqrt = Math.sqrt(disc);
  const t = (-b - sqrt) / (2 * a);
  if (t < 0 || t > 1) return null;

  return { x: x0 + dx * t, z: z0 + dz * t };
};
