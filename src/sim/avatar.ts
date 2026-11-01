/**
 * AVATAR STATE, the sim half. Spirit, the V-press, the entry burst, the element
 * cycle and the Four Nations bookkeeping. League worlds only, and only when the
 * match switched the feature on (world.avatar).
 *
 * Everything here is plain numbers on the fighter and reads world.tick, never
 * the clock or Math.random, so lockstep machines agree on every frame of it.
 */
import { AVATAR, HARMONY_BIT, HARMONY_FULL, nextStance } from '@/data/avatar';
import { DUEL_RING, FIGHTER, LEAGUE, distanceToDrop } from '@/data/arena';
import { FOUR_NATIONS, FOUR_NATIONS_STAGES, type AbilityDef } from '@/data/elements';
import { BUTTON, type InputCommand } from '@/input/command';
import { hostile } from './context';
import type { Fighter, WorldState } from './types';
import { ticks } from './types';

/** A stance move left mid-cast when the timer runs out gets this long to finish. */
const EXPIRY_GRACE = 1.5;

export const inAvatar = (world: WorldState, f: Fighter): boolean =>
  f.avatarUntil !== undefined && world.tick < f.avatarUntil && f.stance !== undefined;

export const inAvatarEntry = (world: WorldState, f: Fighter): boolean =>
  f.avatarEntryUntil !== undefined && world.tick < f.avatarEntryUntil;

export const exhausted = (world: WorldState, f: Fighter): boolean =>
  f.exhaustedUntil !== undefined && world.tick < f.exhaustedUntil;

/** Fills the Spirit meter. Once a bender has gone Avatar the meter is done for the match. */
export const gainSpirit = (world: WorldState, f: Fighter, amount: number): void => {
  if (!world.avatar || f.avatarUsed || f.benched) return;
  f.spirit = Math.min(AVATAR.maxSpirit, (f.spirit ?? 0) + amount);
};

/** Every gate on the V-press, in one place so the bots and the HUD ask the same question. */
export const canGoAvatar = (world: WorldState, f: Fighter): boolean =>
  !!world.avatar &&
  AVATAR.enabled &&
  !f.avatarUsed &&
  (f.spirit ?? 0) >= AVATAR.maxSpirit &&
  !f.lastStand &&
  !f.benched &&
  !f.falling &&
  !f.clutch &&
  (f.state === 'idle' || f.state === 'recovery') &&
  world.round.phase === 'fight' &&
  !world.fighters.some((o) => o !== f && (inAvatar(world, o) || inAvatarEntry(world, o)));

const enter = (world: WorldState, f: Fighter): void => {
  const entry = world.tick + ticks(AVATAR.entrySeconds);
  f.avatarUsed = true;
  f.spirit = 0;
  f.avatarEntryUntil = entry;
  f.avatarUntil = entry + ticks(AVATAR.seconds);
  // The windup is armoured, not invulnerable: it still takes the full damage.
  f.superArmorUntil = Math.max(f.superArmorUntil ?? 0, entry);
  f.stance = f.element;
  f.harmony = 0;
  f.chainIndex = 0;
  f.chainStep = 0;
  f.state = 'recovery';
  f.stateUntil = entry;
  f.activeAbility = null;
  f.abilityFired = false;
  f.blocking = false;
  world.events.push({ type: 'avatar', fighter: f.id, phase: 'start', stance: f.stance });
};

/**
 * The entry shockwave: a shove that clears space, never a ring-out. Anyone near
 * a lethal edge gets less of it, down to nothing at the edge gap.
 */
const burst = (world: WorldState, f: Fighter): void => {
  const { radius, knockback, edgeGap } = AVATAR.burst;
  world.events.push({ type: 'avatar', fighter: f.id, phase: 'burst', stance: f.stance });
  for (const o of world.fighters) {
    if (!hostile(f, o) || o.state === 'down' || o.falling || o.benched) continue;
    if (world.tick < o.iframesUntil) continue;
    const dx = o.pos.x - f.pos.x;
    const dz = o.pos.z - f.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > radius) continue;
    const nx = d > 1e-6 ? dx / d : 0;
    const nz = d > 1e-6 ? dz / d : (f.team ?? 0) === 0 ? 1 : -1;
    const room = world.round.ring ? DUEL_RING.radius - Math.hypot(o.pos.x, o.pos.z) : distanceToDrop(o.pos.z);
    const edge = Math.max(0, Math.min(1, (room - edgeGap) / edgeGap));
    const falloff = 1 - (d / radius) * 0.5;
    const push = knockback * LEAGUE.knockbackScale * FIGHTER.knockbackScale * falloff * edge * (o.blocking ? 0.3 : 1);
    o.knockback.x += nx * push;
    o.knockback.z += nz * push;
  }
};

/** Out of the state: back to the bender's own element, and a short comedown. */
export const endAvatar = (world: WorldState, f: Fighter, exhaust = true): void => {
  if (f.stance === undefined) return;
  f.stance = undefined;
  f.harmony = 0;
  f.avatarCombo = undefined;
  f.avatarUntil = world.tick;
  f.avatarEntryUntil = undefined;
  f.chainIndex = 0;
  f.chainStep = 0;
  if (exhaust) f.exhaustedUntil = world.tick + ticks(AVATAR.exhausted.seconds);
  world.events.push({ type: 'avatar', fighter: f.id, phase: 'end' });
};

/** Called from beginCast while a stance is set: light a pip and turn the cycle. */
export const onAvatarCast = (world: WorldState, f: Fighter, def: AbilityDef): void => {
  if (def.id === FOUR_NATIONS.id) {
    f.avatarCombo = { phase: 'charge', yaw: f.yaw, stage: 0 };
    return;
  }
  const cast = f.castElement ?? f.stance!;
  f.harmony = (f.harmony ?? 0) | HARMONY_BIT[cast];
  f.stance = nextStance(f.stance!);
  f.chainIndex = 0;
  world.events.push({ type: 'avatar', fighter: f.id, phase: 'stance', stance: f.stance });
};

const busy = (f: Fighter): boolean =>
  f.state === 'cast' || f.state === 'active' || f.state === 'channel' || f.state === 'dash';

/** Runs each live league tick, after aim and before abilities. */
export const updateAvatar = (world: WorldState, f: Fighter, cmd: InputCommand): void => {
  const pressed = (cmd.buttons & BUTTON.avatar) !== 0 && (f.prevButtons & BUTTON.avatar) === 0;
  if (pressed && canGoAvatar(world, f)) { enter(world, f); return; }
  if (f.stance === undefined) return;

  if (f.avatarEntryUntil !== undefined && world.tick === f.avatarEntryUntil) burst(world, f);

  const combo = f.avatarCombo;
  if (combo) {
    if (f.activeAbility !== FOUR_NATIONS.id) {
      // Stopped before the first stage left the hands: most of the meter comes back.
      if (combo.phase === 'charge') f.ult = Math.min(FIGHTER.maxUlt, f.ult + AVATAR.comboRefund);
      endAvatar(world, f);
      return;
    }
    // The Avatar plants while channelling all four: a drifting caster would slide the line off its own target.
    f.moveScale = 0;
    f.moveScaleUntil = world.tick + 2;
    const released = Math.max(0, f.studioReleased ?? 0);
    if (combo.phase === 'charge' && released === 0) combo.yaw = f.yaw;
    // Aim is locked from the first stage on: sidestepping the cone is the counterplay.
    if (released > 0) { combo.phase = 'fire'; f.yaw = combo.yaw; }
    while (combo.stage < released && combo.stage < FOUR_NATIONS_STAGES.length) {
      const stage = FOUR_NATIONS_STAGES[combo.stage];
      world.events.push({
        type: 'comboStage', fighter: f.id, stage: combo.stage, element: stage.element!,
        pos: { x: f.pos.x, z: f.pos.z }, yaw: combo.yaw,
      });
      combo.stage += 1;
    }
    return;
  }

  // Time is up. A move already leaving the hands is allowed to land first.
  const until = f.avatarUntil ?? 0;
  if (world.tick >= until && (!busy(f) || world.tick >= until + ticks(EXPIRY_GRACE))) endAvatar(world, f);
};

/**
 * After the tick has resolved: Spirit from what happened, a broken cycle for an
 * Avatar who went over the edge, and the state ending with the round.
 */
export const afterAvatarStep = (world: WorldState): void => {
  const { spirit } = AVATAR;
  for (const e of world.events) {
    switch (e.type) {
      case 'hit': {
        const by = e.by !== undefined ? world.fighters[e.by] : undefined;
        if (by && by.id !== e.target) gainSpirit(world, by, e.damage * spirit.perDamage);
        break;
      }
      case 'zonePush':
        gainSpirit(world, world.fighters[e.fighter], spirit.zonePush);
        break;
      case 'ringOut': {
        const out = world.fighters[e.fighter];
        for (const mate of world.fighters) {
          if (mate !== out && mate.team === out.team && mate.state !== 'down') gainSpirit(world, mate, spirit.teammateOut);
        }
        if (out.stance !== undefined) {
          endAvatar(world, out, false);
          out.avatarBroken = true;
          world.events.push({ type: 'avatarBroken', fighter: out.id });
        }
        break;
      }
      case 'roundEnd':
        for (const f of world.fighters) {
          if (e.winner !== null && f.team !== e.winner) gainSpirit(world, f, spirit.roundLost);
          endAvatar(world, f, false);
          f.exhaustedUntil = undefined;
        }
        break;
    }
  }
};

/** True while Q resolves to the combo, for the HUD. */
export const comboReady = (f: Fighter): boolean => f.stance !== undefined && f.harmony === HARMONY_FULL;
