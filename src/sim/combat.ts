import { hostile } from './context';
import { FIGHTER, IMPACT, LEAGUE, hitWeight } from '@/data/arena';
import { BURN, FROST, getKit, type ElementId, type StatusSpec } from '@/data/elements';
import { COMBO, REACTIONS, reactionFor, type Reaction } from '@/data/combos';
import { applyMark, breakHold, openCallFor, removeMark } from './marks';
import type { Fighter, WorldState } from './types';
import { ticks } from './types';
import { clamp, type Vec2 } from './vec';

/**
 * Damage that breaks a channelled self-heal. Above a chip hit, below a real
 * commitment — a stray jab should not deny the heal, a boulder must.
 *
 * Expressed in POST-scale damage, so it is compared against the same number the
 * victim actually loses. Authoring it as a raw 8 meant the global damage scale
 * silently made more and more attacks able to deny the heal.
 */
const HEAL_BREAK_DAMAGE = 8 * FIGHTER.damageScale;

/**
 * The timed-block parry window, in seconds, measured from the block press edge
 * (Fighter.blockRaisedAt). A hit landing this soon after the guard came up is
 * fully negated instead of chipped. Shared with sim/projectiles.ts, which
 * deflects projectiles on the same window. See BLOCK_PARRY_WINDOW usage there.
 */
export const BLOCK_PARRY_WINDOW = 0.2;
/**
 * How long a block press stays live while the fighter is not yet allowed to
 * guard. A press during cast or recovery used to be discarded outright, so the
 * parry could only be hit from a standing start and felt arbitrary; it is now
 * remembered for this long and honoured on the frame the guard becomes legal,
 * with the parry window measured from the press itself.
 *
 * Doubles as the held-guard fix: a press OLDER than this raises the guard with
 * its parry window already spent, so holding block through recovery no longer
 * hands out a free parry on the next hit. See Fighter.blockPressedAt.
 */
export const BLOCK_BUFFER_WINDOW = 0.18;
/** Backward shove dealt to the attacker on a melee/contact parry, units/sec. */
const PARRY_SHOVE = 9;

/** Poise capacity varies by element — this is the tank/glass-cannon axis. */
export const maxPoiseOf = (f: Fighter): number =>
  FIGHTER.maxPoise * getKit(f.element).poiseScale;

/**
 * Applies a debuff. Slows and roots both write `moveScale`; the longer or
 * harsher effect wins so a weak slow can never overwrite a root.
 */
export const applyStatus = (
  world: WorldState,
  target: Fighter,
  status: StatusSpec | undefined,
  attacker?: Fighter,
): void => {
  if (!status) return;

  if (status.burnSeconds !== undefined && status.burnSeconds > 0) {
    // Refreshes rather than stacking, and is capped: three jabs a second must
    // not multiply into a damage source that outstrips the attacks themselves.
    const cap = world.tick + ticks(BURN.maxSeconds);
    target.burnUntil = Math.min(cap, Math.max(target.burnUntil, world.tick + ticks(status.burnSeconds)));
    if (attacker) target.burnBy = attacker.id;
    // First tick lands a beat after ignition, not instantly — the hit that lit
    // them has already been credited.
    if (target.burnNextTick <= world.tick) {
      target.burnNextTick = world.tick + ticks(BURN.tickInterval);
    }
  }

  if (status.knockup !== undefined && status.knockup > 0) {
    target.vy = Math.max(target.vy, status.knockup);
    target.grounded = false;
  }

  const setMove = (scale: number, seconds: number): void => {
    const until = world.tick + ticks(seconds);
    // Harsher effect wins; equal harshness extends the timer.
    if (scale < target.moveScale || world.tick >= target.moveScaleUntil) {
      target.moveScale = scale;
      target.moveScaleUntil = until;
    } else if (scale === target.moveScale) {
      target.moveScaleUntil = Math.max(target.moveScaleUntil, until);
    }
  };

  if (status.slow !== undefined) setMove(status.slow, status.slowSeconds ?? 1);
  if (status.rootSeconds !== undefined) setMove(0, status.rootSeconds);

  let frozeSolid = false;
  if (status.frost) {
    // Stacks decay if the pressure stops, so frost has to be maintained.
    if (world.tick >= target.frostDecayAt) target.frostStacks = 0;
    target.frostStacks += 1;
    target.frostDecayAt = world.tick + ticks(FROST.decaySeconds);

    if (target.frostStacks >= FROST.stacksToRoot) {
      target.frostStacks = 0;
      setMove(0, FROST.rootSeconds);
      world.events.push({ type: 'freeze', fighter: target.id });
      frozeSolid = true;
    }
  }

  // TEAM-COMBO MARKS. A move may name its mark outright; otherwise the status
  // it carries leaves a soft one (no lock) that a teammate can still be called in on.
  if (!attacker || attacker.id === target.id) return;
  if (status.mark) applyMark(world, target, status.mark, attacker);
  const named = status.mark?.kind;
  if (frozeSolid && named !== 'frozen') applyMark(world, target, { kind: 'frozen', seconds: FROST.rootSeconds }, attacker);
  if (status.burnSeconds && named !== 'scorched') applyMark(world, target, { kind: 'scorched', seconds: Math.max(COMBO.scorchedMinSeconds, status.burnSeconds) }, attacker);
  if ((status.knockup ?? 0) >= 6 && named !== 'airborne') applyMark(world, target, { kind: 'airborne', seconds: COMBO.airborneSeconds }, attacker);
  if (status.rootSeconds && named !== 'pinned') applyMark(world, target, { kind: 'pinned', seconds: status.rootSeconds }, attacker);
};

/**
 * Burns down one fighter's remaining ignition, a tick at a time.
 *
 * Deliberately NOT routed through applyDamage: a burn cannot stagger, cannot
 * knock back, cannot be blocked and cannot be dodged — it is already inside
 * you. Sending it through the full damage path would let a burn tick interrupt
 * a cast, which would turn Ember's chip damage into a control tool.
 */
export const updateBurn = (world: WorldState, f: Fighter): void => {
  if (world.tick >= f.burnUntil) return;
  if (f.state === 'down' || f.falling) return;
  if (world.tick < f.burnNextTick) return;

  f.burnNextTick = world.tick + ticks(BURN.tickInterval);
  const damage = BURN.dps * BURN.tickInterval * FIGHTER.damageScale;

  f.hp = Math.max(0, f.hp - damage);
  f.damageTaken += damage;

  const attacker = world.fighters[f.burnBy];
  if (attacker && attacker.id !== f.id) {
    attacker.damageDealt += damage;
    attacker.ult = clamp(attacker.ult + damage * FIGHTER.ultPerDamageDealt, 0, FIGHTER.maxUlt);
  }
  f.ult = clamp(f.ult + damage * FIGHTER.ultPerDamageTaken, 0, FIGHTER.maxUlt);

  world.events.push({ type: 'burn', fighter: f.id, damage });

  if (f.hp <= 0 && world.mode !== 'league') {
    f.state = 'down';
    f.stateUntil = world.tick + ticks(9999);
    f.activeAbility = null;
    f.blocking = false;
  }
};

/** League knockback multiplier: 1 at full health, 1 + LEAGUE.vulnerability at none. */
export const vulnerabilityOf = (f: Fighter): number => 1 + (1 - Math.max(0, f.hp) / FIGHTER.maxHp) * LEAGUE.vulnerability * (f.nerve ?? 1);

export const heal = (world: WorldState, f: Fighter, amount: number): void => {
  const before = f.hp;
  f.hp = Math.min(FIGHTER.maxHp, f.hp + amount);
  const gained = f.hp - before;
  if (gained > 0) world.events.push({ type: 'heal', fighter: f.id, amount: gained });
};

export interface DamageInput {
  ability?: string;
  height?: number;
  attacker: Fighter;
  target: Fighter;
  damage: number;
  poiseDamage: number;
  knockback: number;
  /** Normalised push direction, attacker -> target. */
  dirX: number;
  dirZ: number;
  /** Where to draw the impact. */
  pos: Vec2;
  element: ElementId;
  /** Debuff applied on a clean (unblocked) hit. */
  status?: StatusSpec;
  /** Seconds of freeze this specific hit is worth. See AbilityDef.hitstop. */
  hitstop?: number;
}

export type DamageResult = 'hit' | 'blocked' | 'evaded' | 'parried';

/**
 * The single place damage is applied. Every ability funnels through here so
 * i-frames, blocking, poise, ultimate charge and hitstop can never disagree
 * about what happened.
 */
/**
 * WHAT A TIMED PARRY PAYS, wherever it happened.
 *
 * Both parry paths land here — a melee blow or beam negated in applyDamage, and
 * a projectile taken on the guard in sim/projectiles.ts. They used to reward
 * completely differently: the melee branch refunded chi and crunched the frame,
 * while a parried projectile paid nothing at all and did not even emit a
 * 'parry' event, so the HUD never marked it. That asymmetry is most of why
 * parrying read as "I guess nothing happened".
 *
 * The payment is three things, all tempo rather than damage: chi back with the
 * regen lock released so it is spendable THIS instant, poise restored so the
 * counter cannot be interrupted by whatever lands next, and hitstop so the read
 * is legible. The damage reward, where there is one, is the element-dependent
 * return in sim/projectiles.ts.
 */
export const rewardParry = (world: WorldState, target: Fighter, pos: Vec2): void => {
  target.chi = Math.min(target.chiCap ?? FIGHTER.maxChi, target.chi + FIGHTER.parryChiReward);
  target.chiLockUntil = world.tick;
  target.poise = maxPoiseOf(target);
  world.hitstop = Math.max(world.hitstop, ticks(0.067));
  world.events.push({ type: 'parry', fighter: target.id, pos: { x: pos.x, z: pos.z } });
};

export const applyDamage = (world: WorldState, input: DamageInput): DamageResult => {
  const { attacker, target } = input;
  // A frozen fighter cannot raise a guard, whatever the block bit says.
  if (target.marks.some((m) => m.lock && m.kind === 'frozen')) target.blocking = false;

  if (!hostile(attacker, target)) return 'evaded';
  if (target.state === 'down') return 'evaded';
  // Offstage opponents remain hittable while they attempt a recovery.

  // Dodge i-frames beat everything. This is the defensive skill expression.
  if (world.tick < target.iframesUntil) {
    return 'evaded';
  }

  const blocked = target.blocking;

  // A TIMED BLOCK fully negates a non-projectile hit (melee sweep, beam, aoe,
  // dash). Projectiles never reach here on a parry — they are deflected aside
  // in sim/projectiles.ts before applyDamage — so this covers everything the
  // deflect cannot physically throw. The reward is a clean negate plus a shove
  // that pushes the attacker off, turning a read into a punish window.
  if (blocked && world.tick - target.blockRaisedAt <= ticks(BLOCK_PARRY_WINDOW)) {
    // Shove the ATTACKER back along the line of the blow.
    attacker.knockback.x -= input.dirX * PARRY_SHOVE;
    attacker.knockback.z -= input.dirZ * PARRY_SHOVE;
    rewardParry(world, target, input.pos);
    return 'parried';
  }

  // THE PAYOFF. A teammate of whoever called a mark on this target lands a
  // clean hit inside the window: the hit is boosted and, for the right element
  // pairing, sets off a reaction. One payoff per call.
  const call = blocked ? undefined : openCallFor(world, target, attacker);
  let reaction: Reaction | null = null;
  if (call) {
    const heavy = input.damage >= COMBO.heavyDamage || input.poiseDamage >= COMBO.heavyPoise;
    reaction = REACTIONS[reactionFor(call.kind, input.element, heavy)];
    call.calledUntil = 0;
    if (reaction.endsMark) removeMark(world, target, call);
    input = {
      ...input,
      damage: input.damage * reaction.mult,
      poiseDamage: input.poiseDamage * reaction.poise,
      knockback: input.knockback * reaction.knockback,
    };
  }

  const scale = blocked ? 1 - FIGHTER.blockReduction : 1;
  const damage = input.damage * scale * FIGHTER.damageScale * (target.damageResistance ?? 1) * (attacker.powerScale ?? 1) * (world.mode === 'league' ? LEAGUE.damageScale : 1);

  // PAY ON IMPACT. The bill is the damage the guard actually ATE — what the
  // blow would have dealt, minus what still got through — so the cost tracks
  // the pressure rather than the clock. A bill the bar cannot cover shatters
  // the guard rather than being clamped away for free.
  let guardBroken = false;
  if (blocked) {
    const absorbed = input.damage * FIGHTER.blockReduction * FIGHTER.damageScale;
    const bill = absorbed * FIGHTER.blockChiPerDamage;
    guardBroken = bill >= target.chi;
    target.chi = Math.max(0, target.chi - bill);
    target.chiLockUntil = world.tick + ticks(FIGHTER.blockChiRegenDelay);
  }

  target.hp = Math.max(0, target.hp - damage);
  target.damageTaken += damage;
  attacker.damageDealt += damage;

  // Both fighters bank ultimate charge, the loser slightly slower — a comeback
  // lever that does not reward simply eating damage.
  attacker.ult = clamp(attacker.ult + damage * FIGHTER.ultPerDamageDealt, 0, FIGHTER.maxUlt);
  target.ult = clamp(target.ult + damage * FIGHTER.ultPerDamageTaken, 0, FIGHTER.maxUlt);

  // Knockback. Blocking cuts it hard, which is what makes block the anti
  // ring-out tool. The global scale lives in arena.ts so every ability's
  // knockback number stays a relative statement rather than an absolute one.
  const armored=world.tick<(target.superArmorUntil??0);
  const push =
    input.knockback * (attacker.powerScale ?? 1) * (world.mode === 'league' ? LEAGUE.knockbackScale * vulnerabilityOf(target) * (target.stability ?? 1) : 1) *
    (armored ? .12 : 1) *
    FIGHTER.knockbackScale *
    (blocked ? 0.3 : 1) *
    (target.grounded ? FIGHTER.groundKnockbackScale : 1);
  target.knockback.x += input.dirX * push;
  target.knockback.z += input.dirZ * push;
  if (!blocked) target.hitControlAt = world.tick + ticks(0.1);
  const impulseLength = Math.hypot(target.knockback.x, target.knockback.z);
  const cap = 30 * (world.mode === 'league' ? vulnerabilityOf(target) : 1);
  if (impulseLength > cap) { target.knockback.x *= cap / impulseLength; target.knockback.z *= cap / impulseLength; }
  // A real shove takes your feet with it: past this much push the target is
  // lifted, so the knockback actually travels instead of being scrubbed off by
  // ground friction on the very next tick.
  //
  // The threshold is deliberately high. At 7 the harness had almost every hit
  // in the game launching someone, both fighters spent the round airborne and
  // out of each other's range, and TTK went from ~13s to ~24s. Only the heavy
  // hits — Gale's crescent, a slam, an ultimate — should take your feet.
  if (!blocked && push >= 9 && target.grounded) {
    target.vy = Math.max(target.vy, 1.1 + push * 0.06);
    target.grounded = false;
  }

  // Poise. Blocking absorbs most of it, so pressure alone cannot break a guard.
  // Debuffs are a clean-hit reward: blocking eats the slow along with the damage.
  if (!blocked) applyStatus(world, target, armored&&input.status?{...input.status,knockup:undefined}:input.status, attacker);
  // Every clean water hit leaves them drenched, the setup for Scald and Undertow.
  if (!blocked && input.element === 'water' && !input.status?.mark) applyMark(world, target, { kind: 'drenched', seconds: COMBO.drenchedSeconds }, attacker);

  if (reaction) {
    if (reaction.spike && !target.grounded) target.vy = Math.min(target.vy, -reaction.spike);
    if (reaction.burn) applyStatus(world, target, { burnSeconds: reaction.burn }, attacker);
    if (reaction.spread) {
      for (const o of world.fighters) {
        if (o === target || o.state === 'down' || o.falling || !hostile(attacker, o)) continue;
        if (Math.hypot(o.pos.x - target.pos.x, o.pos.z - target.pos.z) <= reaction.spread) applyStatus(world, o, { burnSeconds: reaction.burn ?? 2 }, attacker);
      }
    }
    world.events.push({ type: 'combo', reaction: reaction.id, attacker: attacker.id, target: target.id, mult: reaction.mult, pos: { x: target.pos.x, z: target.pos.z } });
  }

  // A holding caster who takes a real hit loses the lock they were keeping up.
  if (target.holdTarget >= 0 && !blocked && damage >= COMBO.holdBreakDamage * FIGHTER.damageScale) breakHold(world, target);

  const poiseHit = reaction?.poiseBreak && !armored ? Math.max(input.poiseDamage, target.poise + 1) : input.poiseDamage * (blocked ? 0.25 : 1);
  target.poise -= poiseHit;
  target.poiseLockUntil = world.tick + ticks(FIGHTER.poiseRegenDelay);

  // A self-heal SHATTERS on a solid hit, wasting the chi already spent. The
  // ability is designed around the risk of standing still; before this you
  // could tank a boulder mid-channel and still get the full heal, which meant
  // there was no real decision in when to use it.
  if (!blocked && target.state === 'channel' && damage >= HEAL_BREAK_DAMAGE) {
    const healing = target.activeAbility;
    if (healing && healing.includes('heal')) {
      target.state = 'recovery';
      target.stateUntil = world.tick + ticks(FIGHTER.staggerSeconds);
      target.activeAbility = null;
      target.abilityFired = false;
      world.events.push({ type: 'healBroken', fighter: target.id });
    }
  }

  if (guardBroken) {
    // GUARD BREAK. The blow was stopped, but it took the last of the chi doing
    // it — so the guard shatters instead of holding on an empty bar. Staggered
    // longer than a poise break, and because raising guard costs chi the victim
    // cannot immediately block again: the punish window is real. This is what
    // keeps a free-to-hold guard from being a free guard.
    target.poise = maxPoiseOf(target);
    target.state = 'stagger';
    target.stateUntil = world.tick + ticks(FIGHTER.guardBreakStagger);
    target.activeAbility = null;
    target.abilityFired = false;
    target.blocking = false;
    world.events.push({ type: 'guardBreak', fighter: target.id, pos: { x: input.pos.x, z: input.pos.z } });
  } else if (target.poise <= 0 && !blocked && world.tick >= (target.superArmorUntil ?? 0)) {
    target.poise = maxPoiseOf(target);
    target.state = 'stagger';
    target.stateUntil = world.tick + ticks(FIGHTER.staggerSeconds);
    target.activeAbility = null;
    target.abilityFired = false;
    target.blocking = false;
    world.events.push({ type: 'stagger', fighter: target.id });
  }

  // The victim acknowledges the hit: flash, lean away, and remember how hard it
  // was so the renderer and the camera can scale their reactions to match.
  const weight = hitWeight(damage);
  target.lastHitWeight = weight;
  if (!blocked) {
    target.hitFlashUntil = world.tick + ticks(IMPACT.flashSeconds * (0.5 + weight * 0.5));
    target.flinchUntil = world.tick + ticks(IMPACT.flinchSeconds * (0.4 + weight * 0.6));
    target.flinchDirX = input.dirX;
    target.flinchDirZ = input.dirZ;
  }

  const contact = { ability: input.ability ?? attacker.activeAbility ?? undefined, height: input.height ?? target.y + 1.15, dirX: input.dirX, dirZ: input.dirZ };
  world.events.push(
    blocked
      ? { ...contact, element: input.element, type: 'block', target: target.id, pos: { x: input.pos.x, z: input.pos.z } }
      : {
          ...contact,
          type: 'hit',
          target: target.id,
          by: attacker.id,
          pos: { x: input.pos.x, z: input.pos.z },
          damage,
          element: input.element,
          weight,
        },
  );

  // Hitstop. An ability may state its own freeze — that is how an ultimate gets
  // to stop time for a beat while a jab does not — and damage-scaling is the
  // fallback for everything that does not care.
  const stop = Math.min(FIGHTER.hitstopMax,
    input.hitstop ?? Math.min(4 / 60, damage * FIGHTER.hitstopPerDamage));
  world.hitstop = Math.max(world.hitstop, ticks(stop * (blocked ? 0.5 : 1)));

  if (target.hp <= 0 && world.mode !== 'league') {
    target.state = 'down';
    target.stateUntil = world.tick + ticks(9999);
    target.activeAbility = null;
    target.blocking = false;
  }

  return blocked ? 'blocked' : 'hit';
};

/** True if `target` lies inside a cone of `halfAngle` and `range` from `from`. */
export const inCone = (
  from: Vec2,
  yaw: number,
  target: Vec2,
  targetRadius: number,
  range: number,
  halfAngle: number,
): boolean => {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const dist = Math.hypot(dx, dz);
  if (dist > range + targetRadius) return false;
  if (dist < 1e-4) return true;

  const fx = Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const cosAngle = (dx * fx + dz * fz) / dist;
  // Widen the cone at close range so a point-blank target cannot slip out of it.
  const slack = Math.atan2(targetRadius, Math.max(dist, 0.6));
  return cosAngle >= Math.cos(halfAngle + slack);
};

/**
 * Ray-vs-circle for hitscan abilities. Returns the impact point, or null.
 * The ray starts at `from`, runs along `yaw` for `range` units.
 */
export const rayHit = (
  from: Vec2,
  yaw: number,
  target: Vec2,
  targetRadius: number,
  range: number,
  beamRadius: number,
): Vec2 | null => {
  const fx = Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const dx = target.x - from.x;
  const dz = target.z - from.z;

  // Distance along the ray to the target's closest approach.
  const along = dx * fx + dz * fz;
  if (along < 0 || along > range) return null;

  const perpX = dx - fx * along;
  const perpZ = dz - fz * along;
  if (Math.hypot(perpX, perpZ) > targetRadius + beamRadius) return null;

  return { x: from.x + fx * along, z: from.z + fz * along };
};
