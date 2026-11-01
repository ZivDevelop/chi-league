/**
 * GROUND HAZARDS — patches of the deck that hurt to stand on.
 *
 * Mirrors src/sim/obstacles.ts in shape: spawned by an ability, stepped once
 * per tick from world.ts, expired on a timer. The difference is that an
 * obstacle blocks space and a hazard TAXES it — you can walk through a fire
 * pool, you just would rather not.
 *
 * Only Ember uses these (Cinder Fall's pool and Dragon's Breath's scorched
 * trail), and deliberately so: it hands the aggressor a way to deny ground
 * without handing it more burst damage.
 */
import { hostile } from './context';
import { castElement, type StatusSpec } from '@/data/elements';
import { applyStatus } from './combat';
import { FIGHTER } from '@/data/arena';
import type { Fighter, Hazard, WorldState } from './types';
import { ticks } from './types';
import { clamp } from './vec';

/** How often a hazard checks who is standing in it. */
const TICK_INTERVAL = 0.25;

export interface HazardSpec {
  radius: number;
  dps: number;
  seconds: number;
  status?: StatusSpec;
}

export const spawnHazard = (
  world: WorldState,
  owner: Fighter,
  x: number,
  z: number,
  spec: HazardSpec,
): void => {
  const hazard: Hazard = {
    id: world.nextHazardId++,
    owner: owner.id,
    y: owner.y,
    element: castElement(owner),
    pos: { x, z },
    radius: spec.radius,
    dps: spec.dps,
    status: spec.status,
    expiresAt: world.tick + ticks(spec.seconds),
    nextTick: world.tick + ticks(TICK_INTERVAL),
  };
  world.hazards.push(hazard);
  world.events.push({ type: 'hazardUp', hazard });
};

/**
 * Steps every hazard: damages whoever is standing in one, and drops the
 * expired.
 *
 * Like the burn tick, this bypasses applyDamage — standing in a fire cannot
 * stagger you or knock you back, and must never interrupt a cast. It also
 * cannot hit the fighter who created it, so a pool is never a self-own.
 */
export const updateHazards = (world: WorldState): void => {
  for (let i = world.hazards.length - 1; i >= 0; i--) {
    const h = world.hazards[i];
    if (world.tick >= h.expiresAt) {
      world.hazards.splice(i, 1);
      continue;
    }
    if (world.tick < h.nextTick) continue;
    h.nextTick = world.tick + ticks(TICK_INTERVAL);

    for (const f of world.fighters) {
      if (!hostile(world.fighters[h.owner], f) || world.tick < f.iframesUntil) continue;
      if (f.state === 'down' || f.falling) continue;
      // Airborne clears it, exactly like every other ground-coupled effect in
      // the game. Jumping a fire pool is meant to work.
      if (Math.abs(f.y - (h.y ?? 0)) > 0.9) continue;
      if (world.sceneryBlocked?.(h.pos, f.pos, f.y + 0.2)) continue;
      if (Math.hypot(f.pos.x - h.pos.x, f.pos.z - h.pos.z) > h.radius + f.radius) continue;

      const damage = h.dps * TICK_INTERVAL * FIGHTER.damageScale;
      f.hp = Math.max(0, f.hp - damage);
      f.damageTaken += damage;

      const owner = world.fighters[h.owner];
      owner.damageDealt += damage;
      owner.ult = clamp(owner.ult + damage * FIGHTER.ultPerDamageDealt, 0, FIGHTER.maxUlt);
      f.ult = clamp(f.ult + damage * FIGHTER.ultPerDamageTaken, 0, FIGHTER.maxUlt);

      applyStatus(world, f, h.status, owner);
      world.events.push({ type: 'burn', fighter: f.id, damage });

      if (f.hp <= 0 && world.mode !== 'league') {
        f.state = 'down';
        f.stateUntil = world.tick + ticks(9999);
        f.activeAbility = null;
        f.blocking = false;
      }
    }
  }
};
