import { segmentDistance, sweptContact, sweptCone } from './contact';
import { targets } from './context';
import { DUEL_RING, FIGHTER } from '@/data/arena';
import {
  ABILITY_SLOTS,
  abilityOf,
  chainStepOf,
  abilityById,
  studioStepOf,
  getKit,
  type AbilityDef,
  type AbilitySlot,
  type StudioHitbox,
} from '@/data/elements';
import { BUTTON, held, type InputCommand } from '@/input/command';
import { applyDamage, heal, inCone, rayHit, type DamageResult } from './combat';
import { isOnCooldown, overlapsHeight, spendChi } from './fighter';
import { spawnHazard } from './hazards';
import { blockedByWall, spawnWall, sweepAgainstWalls } from './obstacles';
import { spawnProjectile } from './projectiles';
import type { Fighter, WorldState } from './types';
import { TICK_DT, TICK_RATE, ticks } from './types';
import { yawToDir } from './vec';
import { requested, consume } from './input-buffer';

/** The decider is melee only: beams and streams reach no further than a strike. */
const reachIn = (world: WorldState, range: number): number => (world.round.ring ? Math.min(range, DUEL_RING.reach) : range);

/**
 * League decider: hand to hand. Only the basic-move combo can be thrown, and
 * every press lands as a close strike (punch or kick) instead of a thrown
 * body, so nothing flies off and fizzles at the ring's reach. A spread move's
 * pellets fold into one blow worth a few of them.
 */
export const meleeOf = <D extends AbilityDef | null>(world: WorldState, def: D): D => {
  if (!def || !world.round.ring) return def;
  const fold = def.spread ? Math.min(def.spread.count, 3) * 0.6 : 1;
  return {
    ...def, kind: 'arc', range: DUEL_RING.reach, coneHalfAngle: 0.85,
    projectile: undefined, spread: undefined, onImpact: undefined, hazard: undefined,
    damage: Math.round(def.damage * fold * 10) / 10,
  };
};

const SLOT_BUTTON: Record<AbilitySlot, number> = {
  primary: BUTTON.primary,
  secondary: BUTTON.secondary,
  utility: BUTTON.utility,
  ultimate: BUTTON.ultimate,
};

/**
 * Utility and ultimate fire on the press edge; the two mouse abilities repeat
 * while held. Holding a committal button should never auto-repeat you into a
 * punish you did not ask for.
 */
const EDGE_TRIGGERED: AbilitySlot[] = ['utility', 'ultimate'];

/** Highest priority first — the ultimate must win any same-frame contest. */
const START_ORDER: AbilitySlot[] = ['ultimate', 'utility', 'secondary', 'primary'];

/**
 * Drives one fighter's ability state machine for a tick.
 *
 * Every non-idle state is a commitment with a known end tick, which is what
 * gives the duel its read/punish structure: you are always paying for the
 * frames you spent.
 */
export const updateAbilities = (
  world: WorldState,
  f: Fighter,
  opponent: Fighter,
  cmd: InputCommand,
): void => {
  // Reflection is recomputed every tick from scratch, so it can never leak
  // past a stagger, a K.O. or any other way the guard ends.
  f.reflecting = false;

  const combo=f.activeAbility?abilityById(f.element,f.activeAbility):undefined;
  if(combo?.studioSequence && (f.studioReleased??0)>=0 && ['cast','active','channel','dash','recovery'].includes(f.state)) {
    const sequence=combo.studioSequence,elapsed=(world.tick-f.castStartedAt)/60,next=f.studioReleased??0;
    if(next>0 && f.activeOutcome==='parried'){f.studioReleased=-1;return;}
    if(elapsed>=(combo.studioDuration??0)){toIdle(f);return;}
    if(next<sequence.length && world.tick>=f.castStartedAt+ticks(sequence[next].at)) {
      f.studioBeat=next;f.studioReleased=next+1;f.activeHitTargets=[];f.abilityFired=false;
      fire(world,f,opponent,cmd);return;
    }
    // Active windows and channels still run; recovery waits for the next beat.
    if(f.state==='cast'||f.state==='recovery')return;
  }

  switch (f.state) {
    case 'active': {
      const def = findActive(f);
      if (!def) toIdle(f);
      else if (world.tick >= f.stateUntil) enterRecovery(world, f, def, f.activeOutcome);
      return;
    }
    case 'cast':
      if (world.tick >= f.stateUntil) fire(world, f, opponent, cmd);
      return;

    case 'channel':
      updateSustained(world, f, opponent, cmd);
      return;

    case 'dash':
      updateDash(world, f, opponent);
      return;

    case 'recovery':
      if (world.tick >= f.stateUntil) {
        toIdle(f);
        tryStart(world, f, cmd);
        return;
      }
      // Cancel-on-confirm: a landed hit opened a window to flow straight into
      // the next attack (dodge/jump cancels are handled in tryDodge/tryJump).
      // Only an actual attack press spends it, so a hit you do nothing with
      // still pays its recovery.
      if (canCancel(f, world.tick) && wantsAttack(f, cmd)) {
        toIdle(f);
        tryStart(world, f, cmd);
      }
      return;

    case 'stagger':
      if (world.tick >= f.stateUntil) toIdle(f);
      return;

    case 'idle':
      tryStart(world, f, cmd);
      return;

    default:
      return;
  }
};

const toIdle = (f: Fighter): void => {
  f.airDashing = false;
  f.state = 'idle';
  f.activeAbility = null;
  f.abilityFired = false;
};

/**
 * How a committal attack resolved, which decides its recovery:
 *   - `hit`     landed cleanly (or hit a guard) → base recovery + a cancel window
 *   - `whiff`   connected with nothing          → whiff-extended recovery, no cancel
 *   - `parried` timed-blocked by the foe        → the harshest recovery, no cancel
 *   - `plain`   not a committal move (projectile/wall/channel/vortex) → base, no cancel
 */
type CommitOutcome = 'hit' | 'whiff' | 'parried' | 'plain';

const enterRecovery = (
  world: WorldState,
  f: Fighter,
  def: AbilityDef,
  outcome: CommitOutcome = 'plain',
): void => {
  let recovery = def.recovery;
  if (outcome === 'whiff') world.events.push({ type: 'miss', fighter: f.id, ability: def.id });
  if (outcome === 'whiff') recovery *= FIGHTER.whiffRecoveryScale;
  else if (outcome === 'parried') recovery += FIGHTER.parryPunishRecovery;

  f.state = 'recovery';
  f.activeOutcome = outcome === 'plain' ? 'whiff' : outcome;
  f.recoveryStartedAt = world.tick;
  f.stateUntil = world.tick + ticks(recovery);
  // A confirmed hit is the only thing that opens the cancel window. A whiff or a
  // parried blow leaves it shut, so mashing at air (or into a guard read) eats
  // the full recovery while a landed hit flows into the next attack.
  f.cancelUntil = outcome === 'hit' ? world.tick + ticks(FIGHTER.cancelWindow) : 0;
};

/**
 * True while a landed hit lets the fighter break out of recovery early — into a
 * dodge, a jump, or the next attack. See Fighter.cancelUntil.
 */
export const canCancel = (f: Fighter, tick: number): boolean =>
  f.state === 'recovery' && tick < f.cancelUntil;

/** Maps a DamageResult (or a miss) to how the committal attack should recover. */
const outcomeOf = (result: 'hit' | 'blocked' | 'evaded' | 'parried' | null): CommitOutcome => {
  if (result === 'hit' || result === 'blocked') return 'hit';
  if (result === 'parried') return 'parried';
  return 'whiff';
};

/** True if the command is asking to start any attack this tick. */
const wantsAttack = (f: Fighter, cmd: InputCommand): boolean =>
  START_ORDER.some(slot => requested(f, cmd, SLOT_BUTTON[slot]));

const tryStart = (world: WorldState, f: Fighter, cmd: InputCommand): void => {
  // Blocking is exclusive: release guard before you can act.
  if (f.blocking) return;

  for (const slot of START_ORDER) {
    const button = SLOT_BUTTON[slot];
    const wants = EDGE_TRIGGERED.includes(slot)
      ? requested(f, cmd, button)
      : held(cmd, button) || requested(f, cmd, button);
    if (!wants) continue;
    if (world.round.ring && slot !== 'primary') continue;

    const base = abilityOf(f, slot);
    // Resolve the chain BEFORE the affordability checks: on a chained ability
    // it is the step, not the parent, that names the price.
    const step = base.chain ? (world.tick >= f.chainResetAt ? 0 : f.chainIndex % base.chain.length) : 0;
    const def = meleeOf(world, chainStepOf(base, step));

    if (f.chi < def.chiCost) continue;
    if (def.ultCost !== undefined && f.ult < def.ultCost) continue;
    if (isOnCooldown(f, def.id, world.tick)) continue;

    beginCast(world, f, def, step);
    consume(f, button);
    return;
  }
};

const beginCast = (world: WorldState, f: Fighter, def: AbilityDef, step = 0): void => {
  // Costs are paid up front, so a cast interrupted by a stagger is a real loss.
  // That is the whole reason poise damage matters.
  spendChi(f, def.chiCost, world.tick);
  if (def.ultCost !== undefined) f.ult = Math.max(0, f.ult - def.ultCost);
  if (def.cooldown > 0) f.cooldowns[def.id] = world.tick + ticks(def.cooldown + def.castTime);

  // Advance the chain on the PRESS, not on the hit — a whiffed jab still moves
  // you along, so the finisher is a commitment rather than a guarantee. The
  // window runs from the end of this cast's recovery.
  f.chainStep = step;
  f.chainIndex = step + 1;
  f.chainResetAt =
    world.tick + ticks(def.castTime + def.recovery + (def.chainWindow ?? 0));

  f.state = 'cast';
  f.studioBeat=0;f.studioReleased=0;f.studioHitLog=undefined;
  f.castStartedAt = world.tick;
  f.stateUntil = world.tick + ticks(def.castTime);
  f.activeAbility = def.id;
  f.abilityFired = false;
  f.activeHitTargets = [];
  world.events.push({ type: 'cast', fighter: f.id, ability: def.id });
};

/** The moment a cast's windup completes. */
const fire = (world: WorldState, f: Fighter, opponent: Fighter, cmd?: InputCommand): void => {
  const def = meleeOf(world, findActive(f));
  if (!def) {
    toIdle(f);
    return;
  }

  // The empty template is silent on purpose. A 'release' would flash the
  // caster's hand, and "no built-in behavior" has to mean none at all or the
  // option does not do what its name promises.
  if (def.kind !== 'authored') world.events.push({ type: 'release', fighter: f.id, ability: def.id });
  switch (def.kind) {
    case 'authored':
      enterRecovery(world, f, def);
      return;

    case 'projectile':
      spawnProjectile(world, f, def);
      enterRecovery(world, f, def);
      return;

    case 'hitscan':
      enterRecovery(world, f, def, outcomeOf(resolveHitscan(world, f, opponent, def)));
      return;

    case 'arc':
      f.state = 'active';
      f.activeStartedAt = world.tick;
      f.stateUntil = world.tick + ticks(def.combat.activeSeconds);
      f.activeOutcome = 'whiff';
      world.events.push({ type: 'arc', ability: def.id, fighter: f.id,
        from: { ...f.pos }, height: f.y, yaw: f.yaw, range: def.range ?? 6,
        halfAngle: def.coneHalfAngle ?? 0.9, element: f.element });
      return;

    case 'wall':
      spawnWall(world, f, def);
      enterRecovery(world, f, def);
      return;

    case 'aoe':
      enterRecovery(world, f, def, outcomeOf(resolveMany(world, f, opponent, def, resolveAoe)));
      return;

    case 'vortex':
      resolveMany(world, f, opponent, def, resolveVortex);
      enterRecovery(world, f, def);
      return;

    case 'dash': {
      let dir = yawToDir(f.yaw);
      if(def.studioLegMode==='directional' && cmd && Math.hypot(cmd.moveX,cmd.moveZ)>.01){
        const forward=yawToDir(cmd.moveYaw??f.yaw),right={x:-forward.z,z:forward.x};
        const x=forward.x*cmd.moveZ+right.x*cmd.moveX,z=forward.z*cmd.moveZ+right.z*cmd.moveX,len=Math.hypot(x,z);
        dir={x:x/len,z:z/len};
      }
      f.vel.x = def.studioLegMode==='grounded'?0:dir.x * (def.dashSpeed ?? 24);
      f.vel.z = def.studioLegMode==='grounded'?0:dir.z * (def.dashSpeed ?? 24);
      f.state = 'dash';
      f.stateUntil = world.tick + ticks(def.dashSeconds ?? 0.25);
      f.abilityFired = false; // reused as "this dash has already connected"
      return;
    }

    case 'channel':
    case 'selfHeal':
    case 'guard':
      f.state = 'channel';
      f.stateUntil = world.tick + ticks(def.maxChannel ?? 1);
      f.channelNextTick = world.tick;
      return;
  }
};

export const findActive = (f: Fighter): AbilityDef | null => {
  if (!f.activeAbility) return null;
  for (const slot of ABILITY_SLOTS) {
    const def = abilityOf(f, slot);
    // Resolve back to the same chain step the cast started on, so the shot that
    // comes out is the one whose cost was paid.
    if (def.id === f.activeAbility) return chainStepOf(studioStepOf(f,def), f.chainStep);
  }
  return null;
};

/**
 * A melee sweep (Water Whip). Instant, wide, and short: there is no body to
 * dodge and no travel time to read, so the only counters are spacing, a
 * dodge's i-frames, or cover. That trade is what separates a lash from a bolt.
 */
const resolveMany = (world: WorldState, f: Fighter, fallback: Fighter, def: AbilityDef, resolve: (w: WorldState, f: Fighter, t: Fighter, d: AbilityDef) => DamageResult | null | void): DamageResult | null => {
  if (!world.mode) return resolve(world, f, fallback, def) ?? null;
  let result: DamageResult | null = null;
  const victims=targets(world,f);
  for (const target of victims) {
    const start = world.events.length;
    const hit = resolve(world, f, target, def);
    if (target !== victims[0]) {
      const e = world.events[start];
      if (e && ['arc', 'aoe', 'vortex'].includes(e.type)) world.events.splice(start, 1);
    }
    if (hit && hit !== 'evaded') result = hit;
  }
  return result;
};

const resolveArc = (
  world: WorldState,
  f: Fighter,
  opponent: Fighter,
  def: AbilityDef,
): DamageResult | null => {
  const range = def.range ?? 6;
  const halfAngle = def.coneHalfAngle ?? 0.9;

  if (!sweptCone(f, opponent, range, halfAngle)) return null;
  // The lash sweeps at chest height and rises a little — jumping is a partial
  // answer to it, exactly as it is to a low projectile.
  if (!overlapsHeight(opponent, f.y + 0.1, f.y + 2.0)) return null;
  if (blockedByWall(world, f.pos, opponent.pos, f.y + 1.1, f.id)) return null;

  const dx = opponent.pos.x - f.pos.x;
  const dz = opponent.pos.z - f.pos.z;
  const len = Math.hypot(dx, dz) || 1;
  return applyDamage(world, {
    attacker: f,
    target: opponent,
    damage: def.damage,
    poiseDamage: def.poiseDamage,
    knockback: def.knockback,
    dirX: dx / len,
    dirZ: dz / len,
    pos: { x: opponent.pos.x, z: opponent.pos.z },
    element: f.element,
    status: def.status,
    hitstop: def.combat.hitstop,
  });
};

const resolveHitscan = (
  world: WorldState,
  f: Fighter,
  opponent: Fighter,
  def: AbilityDef,
): DamageResult | null => {
  const range: number = reachIn(world, def.range ?? 30);
  world.events.push({
    type: 'beam',
    pitch: world.mode ? f.aimPitch ?? 0 : 0,
    ability: def.id,
    from: { x: f.pos.x, z: f.pos.z },
    height: f.y,
    yaw: f.yaw,
    range,
    element: f.element,
  });

  const beamHeight=(t:Fighter)=>f.y+1.3+(world.mode?Math.tan(f.aimPitch??0)*Math.hypot(t.pos.x-f.pos.x,t.pos.z-f.pos.z):0);
  if (world.mode) {
    const candidates = targets(world, f).filter(t => overlapsHeight(t, beamHeight(t)-.55, beamHeight(t)+.6) && rayHit(f.pos, f.yaw, t.pos, t.radius, range, 0.3));
    candidates.sort((a,b)=>Math.hypot(a.pos.x-f.pos.x,a.pos.z-f.pos.z)-Math.hypot(b.pos.x-f.pos.x,b.pos.z-f.pos.z));
    if (!candidates.length) return null;
    opponent = candidates[0];
  }
  const impact = rayHit(f.pos, f.yaw, opponent.pos, opponent.radius, range, 0.3);
  if (!impact) return null;
  // The bolt travels at chest height from the caster's own elevation.
  if (!overlapsHeight(opponent, beamHeight(opponent)-.55, beamHeight(opponent)+.6)) return null;
  // Cover works against lightning too — otherwise Earth Wall is paper.
  if (world.sceneryRay?.({...f.pos,y:f.y+1.3},{...opponent.pos,y:beamHeight(opponent)})) return null;
  if (sweepAgainstWalls(world,f.pos.x,f.pos.z,opponent.pos.x,opponent.pos.z,f.y+1.3,.1,f.id)) return null;

  const dir = yawToDir(f.yaw);
  return applyDamage(world, {
    attacker: f,
    target: opponent,
    damage: def.damage,
    poiseDamage: def.poiseDamage,
    knockback: def.knockback,
    dirX: dir.x,
    dirZ: dir.z,
    pos: impact,
    element: f.element,
    status: def.status,
    hitstop: def.combat.hitstop,
  });
};

/**
 * Radial burst centred on the caster. Ground-coupled: an airborne target above
 * the shockwave is safe, which is what makes Quake Column jumpable — the
 * arena-wide ultimate has exactly one honest answer and this is it.
 */
const resolveAoe = (
  world: WorldState,
  f: Fighter,
  opponent: Fighter,
  def: AbilityDef,
): DamageResult | null => {
  const radius = def.radius ?? 4;
  world.events.push({
    type: 'aoe',
    ability: def.id,
    pos: { x: f.pos.x, z: f.pos.z },
    radius,
    element: f.element,
    ultimate: def.ultCost !== undefined,
  });

  const dx = opponent.pos.x - f.pos.x;
  const dz = opponent.pos.z - f.pos.z;
  const dist = Math.hypot(dx, dz);
  if (dist > radius + opponent.radius) return null;
  if (Math.abs(opponent.y - f.y) > 0.9) return null;
  if (blockedByWall(world, f.pos, opponent.pos, f.y + 0.2, f.id)) return null; // cleared it in the air

  const len = dist || 1;
  return applyDamage(world, {
    attacker: f,
    target: opponent,
    damage: def.damage,
    poiseDamage: def.poiseDamage,
    knockback: def.knockback,
    dirX: dx / len,
    dirZ: dz / len,
    pos: { x: opponent.pos.x, z: opponent.pos.z },
    element: f.element,
    status: def.status,
    hitstop: def.combat.hitstop,
  });
};

/**
 * Radial pull (positive) or shove (negative) applied as an impulse. Water's
 * coil drags you in for the follow-up; Air's vortex exists to feed the rim.
 */
const resolveVortex = (world: WorldState, f: Fighter, opponent: Fighter, def: AbilityDef): void => {
  const radius = def.radius ?? 10;
  const pull = def.pull ?? 0;
  world.events.push({
    type: 'vortex',
    ability: def.id,
    pos: { x: f.pos.x, z: f.pos.z },
    radius,
    element: f.element,
    inward: pull > 0,
  });

  const dx = opponent.pos.x - f.pos.x;
  const dz = opponent.pos.z - f.pos.z;
  const dist = Math.hypot(dx, dz);
  if (dist > radius + opponent.radius || Math.abs(opponent.y-f.y) > 3 || blockedByWall(world, f.pos, opponent.pos, f.y+1, f.id)) return;

  const len = dist || 1;
  const result = applyDamage(world, {
    attacker: f,
    target: opponent,
    damage: def.damage,
    poiseDamage: def.poiseDamage,
    knockback: 0,
    dirX: dx / len,
    dirZ: dz / len,
    pos: { x: opponent.pos.x, z: opponent.pos.z },
    element: f.element,
    status: def.status,
    hitstop: def.combat.hitstop,
  });

  if (result === 'evaded' || result === 'parried') return;
  // The impulse: toward the caster for a pull, away for a shove. Blocking
  // braces against half of it.
  const strength = result === 'blocked' ? pull * 0.5 : pull;
  opponent.knockback.x = (-dx / len) * strength;
  opponent.knockback.z = (-dz / len) * strength;
};

/** All sustained abilities: flame cone, self-heal, reflective guard. */
const updateSustained = (
  world: WorldState,
  f: Fighter,
  opponent: Fighter,
  cmd: InputCommand,
): void => {
  const def = findActive(f);
  if (!def) {
    toIdle(f);
    return;
  }

  const automaticCombo=!!abilityById(f.element,def.id)?.studioSequence;
  const releasedButton = !automaticCombo && !held(cmd, SLOT_BUTTON[def.slot]);
  const outOfChi = f.chi <= 0;
  const expired = world.tick >= f.stateUntil;

  if (releasedButton || outOfChi || expired) {
    enterRecovery(world, f, def);
    return;
  }

  spendChi(f, (def.chiPerSecond ?? 0) * TICK_DT, world.tick);

  switch (def.kind) {
    case 'guard':
      // Stamp the moment the guard actually came up, so the parry window is
      // measured from the reflect becoming live rather than from the press.
      if (!f.reflecting) f.guardRaisedAt = world.tick;
      f.reflecting = true;
      return;

    case 'selfHeal':
      // Rooted while mending: the trade is written into the movement system
      // rather than special-cased anywhere else. The two-tick horizon means it
      // releases the moment the channel ends.
      f.moveScale = 0;
      f.moveScaleUntil = world.tick + 2;
      if (world.tick >= f.channelNextTick) {
        f.channelNextTick = world.tick + ticks(0.25);
        heal(world, f, (def.heal ?? 0) * 0.25);
      }
      return;

    case 'channel':
      if (world.tick >= f.channelNextTick) {
        f.channelNextTick = world.tick + ticks(def.tickInterval ?? 0.2);
        // A scorching channel lays burning ground under its own cone as it
        // sweeps. Dropped at the MIDPOINT of the reach so the trail marks the
        // ground you have actually been pointing at, and it is why steering
        // Dragon's Breath is a skill rather than a formality.
        if (def.hazard) {
          const aim = yawToDir(f.yaw);
          const reach = reachIn(world, (def.range ?? 8) * 0.55);
          spawnHazard(world, f, f.pos.x + aim.x * reach, f.pos.z + aim.z * reach, def.hazard);
        }
        // The cone spreads as it travels, so its vertical reach is forgiving —
        // a jump alone will not take you out of a flame stream.
        const channelTargets = world.mode ? targets(world, f) : [opponent];
        for (const opponent of channelTargets) {
        if (
          inCone(f.pos, f.yaw, opponent.pos, opponent.radius, reachIn(world, def.range ?? 6), def.coneHalfAngle ?? 0.35) &&
          overlapsHeight(opponent, f.y + 0.2 + (world.mode?Math.tan(f.aimPitch??0)*Math.hypot(opponent.pos.x-f.pos.x,opponent.pos.z-f.pos.z):0), f.y + 2.4 + (world.mode?Math.tan(f.aimPitch??0)*Math.hypot(opponent.pos.x-f.pos.x,opponent.pos.z-f.pos.z):0)) &&
          !(world.mode?world.sceneryRay?.({...f.pos,y:f.y+1.2},{...opponent.pos,y:f.y+1.2+Math.tan(f.aimPitch??0)*Math.hypot(opponent.pos.x-f.pos.x,opponent.pos.z-f.pos.z)}):false) &&
          !(world.mode?sweepAgainstWalls(world,f.pos.x,f.pos.z,opponent.pos.x,opponent.pos.z,f.y+1.2,.1,f.id):blockedByWall(world, f.pos, opponent.pos, f.y + 1.2, f.id))
        ) {
          const dx = opponent.pos.x - f.pos.x;
          const dz = opponent.pos.z - f.pos.z;
          const len = Math.hypot(dx, dz) || 1;
          applyDamage(world, {
            attacker: f,
            target: opponent,
            damage: def.damage,
            poiseDamage: def.poiseDamage,
            knockback: def.knockback,
            dirX: dx / len,
            dirZ: dz / len,
            pos: { x: opponent.pos.x, z: opponent.pos.z },
            element: f.element,
            status: def.status,
            hitstop: def.combat.hitstop,
          });
        }
      }
      }
      return;

    default:
      return;
  }
};

/** Contacts are resolved after both fighters move, using the same authored reach as VFX. */
export function resolveActiveContacts(world: WorldState, f: Fighter): void {
  const def = meleeOf(world, findActive(f));
  if (!def || (f.state !== 'active' && !(f.state === 'dash' && def.kind === 'dash'))) return;
  for (const opponent of targets(world, f)) {
    if (f.activeHitTargets.includes(opponent.id)) continue;
    let result: DamageResult | null = null;
    if (def.kind === 'arc') result = resolveArc(world, f, opponent, def);
    else if (sweptContact(f, opponent, f.radius + opponent.radius + (def.range ?? 1)) &&
      overlapsHeight(opponent, f.y + 0.15, f.y + 1.7) &&
      !blockedByWall(world, f.pos, opponent.pos, f.y + 1.1, f.id)) {
      const dx = opponent.pos.x - f.pos.x, dz = opponent.pos.z - f.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      result = applyDamage(world, { attacker: f, target: opponent,
        damage: def.damage, poiseDamage: def.poiseDamage, knockback: def.knockback,
        dirX: dx / len, dirZ: dz / len, pos: { ...opponent.pos }, element: f.element,
        status: def.status, hitstop: def.combat.hitstop });
    }
    if (result && result !== 'evaded') {
      f.activeHitTargets.push(opponent.id);
      f.activeOutcome = result === 'parried' ? 'parried' : 'hit';
      f.abilityFired = true;
      if (f.activeOutcome === 'parried') { enterRecovery(world, f, def, 'parried'); break; }
    }
  }
}

/**
 * States in which a studio move's own timeline is still running. Matches the
 * set the renderer plays the authored clips over, so a hitbox exists exactly
 * while its effect is on screen and not one tick longer.
 */
const STUDIO_LIVE: Fighter['state'][] = ['cast', 'active', 'channel', 'dash', 'recovery'];

/** Local offset -> arena point, at the fighter's position and facing. */
const studioPoint = (
  box: StudioHitbox,
  time: number,
  pos: { x: number; z: number },
  y: number,
  yaw: number,
): { x: number; z: number; y: number } => {
  const k = Math.max(0, Math.min(1, (time - box.start) / Math.max(1e-4, box.end - box.start)));
  const lx = box.from[0] + (box.to[0] - box.from[0]) * k;
  const ly = box.from[1] + (box.to[1] - box.from[1]) * k;
  const lz = box.from[2] + (box.to[2] - box.from[2]) * k;
  // -Z is forward, matching the studio's own axes and yawToDir's convention.
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return { x: pos.x + lx * cos - lz * sin, z: pos.z + lx * sin + lz * cos, y: y + ly };
};

/**
 * AUTHORED HITBOXES. The one hitbox in the game nobody balanced.
 *
 * Every effect track in Move Studio may carry its own damage volume, so a
 * custom move no longer has to borrow a template's hitbox in order to be an
 * attack — you draw the path, the path hits. Each box is swept from where it
 * was last tick to where it is now, against the victim's own swept position,
 * so a fast arc cannot tunnel through somebody between two samples.
 *
 * It funnels through applyDamage like everything else, which is what keeps
 * i-frames, blocking, parries, poise and ultimate charge honest about it: an
 * authored hitbox is dodgeable, blockable and parryable, and a wall stops it.
 */
export function resolveStudioHits(world: WorldState, f: Fighter): void {
  if (!f.activeAbility || !STUDIO_LIVE.includes(f.state)) return;
  // The boxes live on the PARENT definition: one timeline spans every beat, so
  // findActive (which resolves to the current beat) is the wrong lookup here.
  const owner = abilityById(f.element, f.activeAbility);
  const boxes = owner?.studioHits;
  if (!boxes?.length) return;

  const log = (f.studioHitLog ??= {});
  const now = (world.tick - f.castStartedAt) / TICK_RATE;
  const before = now - TICK_DT;

  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (box.damage <= 0 && box.knockback <= 0 && box.poiseDamage <= 0) continue;
    if (now < box.start || now > box.end) continue;

    const here = studioPoint(box, now, f.pos, f.y, f.yaw);
    const was = studioPoint(box, Math.max(box.start, before), f.previousPos, f.previousY ?? f.y, f.yaw);

    for (const opponent of targets(world, f)) {
      const key = i + ':' + opponent.id;
      const last = log[key];
      // interval 0 = one hit per cast. Anything else is a cadence, and the log
      // is cleared on the next beginCast, so it can never leak across moves.
      if (last !== undefined && (box.interval <= 0 || world.tick - last < ticks(box.interval))) continue;

      const reach = box.radius + opponent.radius;
      const travelled = segmentDistance(
        { x: was.x - opponent.previousPos.x, z: was.z - opponent.previousPos.z },
        { x: here.x - opponent.pos.x, z: here.z - opponent.pos.z },
        { x: 0, z: 0 },
      );
      if (travelled > reach) continue;
      if (!overlapsHeight(opponent, here.y - box.radius, here.y + box.radius)) continue;
      // Cover works against an authored blow too, or Earth Wall is paper again.
      if (blockedByWall(world, f.pos, { x: here.x, z: here.z }, Math.max(0.1, here.y), f.id)) continue;

      // Shoved away from the BLOW, not from the caster: a hitbox placed out to
      // one side should throw them that way, which is most of what makes an
      // authored sweep read as a sweep.
      let dx = opponent.pos.x - here.x, dz = opponent.pos.z - here.z;
      if (Math.hypot(dx, dz) < 1e-3) { dx = opponent.pos.x - f.pos.x; dz = opponent.pos.z - f.pos.z; }
      const len = Math.hypot(dx, dz) || 1;

      const result = applyDamage(world, {
        attacker: f,
        target: opponent,
        damage: box.damage,
        poiseDamage: box.poiseDamage,
        knockback: box.knockback,
        dirX: dx / len,
        dirZ: dz / len,
        pos: { x: opponent.pos.x, z: opponent.pos.z },
        element: box.element,
        hitstop: owner?.combat.hitstop,
      });
      if (result === 'evaded') continue;

      log[key] = world.tick;
      if (result === 'parried') { f.activeOutcome = 'parried'; continue; }
      // A landed authored hit confirms the move exactly as a template hit does,
      // so a custom string can be cancelled out of like any other.
      f.activeOutcome = 'hit';
      if (f.state === 'recovery') f.cancelUntil = Math.max(f.cancelUntil, world.tick + ticks(FIGHTER.cancelWindow));
    }
  }
}

const updateDash = (world: WorldState, f: Fighter, opponent: Fighter): void => {
  const def = findActive(f);

  // A SURFING dash carries whatever it caught along with it. The wave does not
  // knock you back once and leave you standing — it picks you up and takes you
  // where it is going, which is what makes a wall of water read as a wall of
  // water. Applied every tick of the ride, so escaping means beating the wave
  // itself rather than out-walking it.
  if (def?.surf && f.abilityFired && opponent.state !== 'down' && !opponent.falling) {
    const dx = opponent.pos.x - f.pos.x;
    const dz = opponent.pos.z - f.pos.z;
    if (Math.hypot(dx, dz) <= f.radius + opponent.radius + (def.range ?? 2) + 1.2) {
      // Matched to the wave's own velocity rather than pushed: they are being
      // carried, not shoved, so they arrive with it instead of ahead of it.
      opponent.knockback.x = f.vel.x * 0.92;
      opponent.knockback.z = f.vel.z * 0.92;
    }
  }

  if (world.tick < f.stateUntil) return;

  // An offensive dash that connected recovers cleanly and can be cancelled; one
  // that lunged through nothing eats the whiff penalty.
  if (def) enterRecovery(world, f, def, f.abilityFired ? 'hit' : 'whiff');
  else toIdle(f); // plain dodge
};

/**
 * Jump. Shared by every element and deliberately cheap in chi but expensive in
 * options: airborne you lose the dodge, most of your steering, and your ability
 * to change your mind. It answers low projectiles, not pressure.
 */
export const tryJump = (world: WorldState, f: Fighter, cmd: InputCommand): void => {
  if (!requested(f, cmd, BUTTON.jump)) return;
  if (!f.grounded && (f.jumpConsumed || world.tick - f.lastGroundedAt > ticks(FIGHTER.coyoteSeconds))) return;
  // A rooted fighter cannot hop out of a freeze.
  if (f.moveScale === 0 && world.tick < f.moveScaleUntil) return;
  // Committed frames cannot be cancelled into a jump — that is what stops
  // jumping from being a universal escape from every whiff. The one exception is
  // a cancel window earned by landing a hit.
  if (f.state !== 'idle' && f.state !== 'channel' && !canCancel(f, world.tick)) return;

  f.vy = FIGHTER.jumpSpeed * getKit(f.element).jumpScale;
  consume(f, BUTTON.jump);
  f.jumpConsumed = true;
  if (canCancel(f, world.tick)) toIdle(f);
  f.grounded = false;
  f.blocking = false;
  world.events.push({ type: 'jump', fighter: f.id });
};

/** Landing lag, applied only if the fighter was otherwise free to act. */
export const applyLanding = (world: WorldState, f: Fighter, impactSpeed: number): void => {
  if (impactSpeed <= 0) return;
  f.airDashAvailable = true;
  f.jumpConsumed = false;
  world.events.push({ type: 'land', fighter: f.id, speed: impactSpeed });
  if (f.state === 'idle' && impactSpeed >= FIGHTER.heavyLandingSpeed) {
    f.state = 'recovery';
  f.recoveryStartedAt = world.tick;
    f.stateUntil = world.tick + ticks(Math.min(0.1, FIGHTER.landRecovery));
  }
};

/** Dodge is shared by every element, so it lives outside the kit tables. */
export const tryDodge = (world: WorldState, f: Fighter, cmd: InputCommand): void => {
  if (!requested(f, cmd, BUTTON.dodge)) return;
  const lateLight = f.state === 'recovery' && findActive(f)?.combat.lateDodgeCancel &&
    f.activeOutcome !== 'parried' && world.tick >= (f.recoveryStartedAt + f.stateUntil) / 2;
  // Idle, or cancelling out of recovery on a confirmed hit.
  if (f.state !== 'idle' && !canCancel(f, world.tick) && !lateLight) return;
  // Grounded only: the jump is the aerial option, the dodge is the grounded one.
  const aerial = !f.grounded;
  if (aerial && !f.airDashAvailable) return;
  // A rooted fighter has no escape button — that is what frost is for.
  if (f.moveScale === 0 && world.tick < f.moveScaleUntil) return;
  if (!aerial && f.chi < FIGHTER.dodgeChi) return;
  if (!aerial && isOnCooldown(f, 'dodge', world.tick)) return;

  const forward = yawToDir(f.yaw);
  const right = { x: -forward.z, z: forward.x };
  let dx = forward.x * cmd.moveZ + right.x * cmd.moveX;
  let dz = forward.z * cmd.moveZ + right.z * cmd.moveX;
  // No steering input retreats, so panic-dodging is not a free reposition.
  if (Math.hypot(dx, dz) < 0.01) {
    dx = -forward.x;
    dz = -forward.z;
  }
  const len = Math.hypot(dx, dz);
  dx /= len;
  dz /= len;

  consume(f, BUTTON.dodge);
  if (!aerial) spendChi(f, FIGHTER.dodgeChi, world.tick);
  f.airDashing = aerial;
  if (aerial) { f.airDashAvailable = false; f.vy = 0; }
  const speed = aerial ? FIGHTER.airDashSpeed : FIGHTER.dodgeSpeed;
  f.vel.x = dx * speed;
  f.vel.z = dz * speed;
  f.state = 'dash';
  f.activeAbility = null;
  f.stateUntil = world.tick + ticks(aerial ? FIGHTER.airDashSeconds : FIGHTER.dodgeSeconds);
  f.iframesUntil = aerial ? world.tick : world.tick + ticks(FIGHTER.dodgeIframeSeconds);
  if (!aerial) f.cooldowns['dodge'] = world.tick + ticks(FIGHTER.dodgeCooldown);
  f.blocking = false;
  world.events.push({ type: 'dodge', fighter: f.id });
};





