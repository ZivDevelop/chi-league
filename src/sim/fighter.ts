import { ARENA, FIGHTER } from '@/data/arena';
import { activeAbilityOf, getKit, normalizeLoadout, type ElementId, type Loadout } from '@/data/elements';
import { BUTTON, held, pressed, type InputCommand } from '@/input/command';
import { BLOCK_BUFFER_WINDOW, BLOCK_PARRY_WINDOW } from './combat';
import type { Fighter, FighterId, WorldState } from './types';
import { TICK_DT, ticks } from './types';
import { clamp, lengthOf, vec, yawToDir } from './vec';

export const createFighter = (
  id: FighterId,
  element: ElementId,
  loadout?: Partial<Loadout>,
): Fighter => {
  const f: Fighter = {
    id,
    element,
    loadout: normalizeLoadout(element, loadout),
    pos: vec(),
    vel: vec(),
    knockback: vec(),
    hitControlAt: 0,
    previousPos: vec(),
    bufferedActions: {},
    inputPrevButtons: 0,
    airDashAvailable: true,
    airDashing: false,
    lastGroundedAt: 0,
    jumpConsumed: false,
    railHitUntil: 0,
    activeHitTargets: [],
    activeStartedAt: 0,
    activeOutcome: 'whiff',
    y: 0,
    vy: 0,
    grounded: true,
    yaw: 0,
    radius: FIGHTER.radius,
    height: FIGHTER.height,
    hp: FIGHTER.maxHp,
    chi: FIGHTER.maxChi,
    ult: 0,
    poise: FIGHTER.maxPoise * getKit(element).poiseScale,
    state: 'idle',
    stateUntil: 0,
    castStartedAt: 0,
    recoveryStartedAt: 0,
    activeAbility: null,
    abilityFired: false,
    chiLockUntil: 0,
    iframesUntil: 0,
    poiseLockUntil: 0,
    cooldowns: {},
    channelNextTick: 0,
    chainIndex: 0,
    chainResetAt: 0,
    chainStep: 0,
    cancelUntil: 0,
    hitFlashUntil: 0,
    flinchUntil: 0,
    flinchDirX: 0,
    flinchDirZ: 0,
    lastHitWeight: 0,
    burnUntil: 0,
    burnNextTick: 0,
    burnBy: 0,
    frostStacks: 0,
    frostDecayAt: 0,
    reflecting: false,
    guardRaisedAt: 0,
    blockRaisedAt: 0,
    blockPressedAt: -9999,
    falling: false,
    blocking: false,
    moveScale: 1,
    moveScaleUntil: 0,
    prevButtons: 0,
    roundWins: 0,
    marks: [],
    lockImmuneUntil: 0,
    callReadyAt: 0,
    holdTarget: -1,
    clutchWins: 0,
    damageDealt: 0,
    damageTaken: 0,
  };
  resetForRound(f, 0);
  return f;
};

/** Full reset of everything except match-level score and lifetime counters. */
export const resetForRound = (f: Fighter, tick: number): void => {
  // Fighter 0 starts on -Z facing +Z; fighter 1 mirrors it.
  const side = (f.team ?? f.id) === 0 ? -1 : 1;
  f.pos.x = f.spawnX ?? 0;
  // League benders start inside zone one (it is only halfLength / 3 deep).
  f.pos.z = (f.zone !== undefined ? ARENA.halfLength * 0.25 : ARENA.spawnDistance) * side;
  if (f.zone !== undefined) f.zone = 1;
  f.vel.x = 0;
  f.vel.z = 0;
  f.knockback = vec();
  f.hitControlAt = tick;
  f.previousPos = { ...f.pos };
  f.bufferedActions = {};
  f.inputPrevButtons = 0;
  f.airDashAvailable = true;
  f.airDashing = false;
  f.lastGroundedAt = tick;
  f.jumpConsumed = false;
  f.railHitUntil = 0;
  f.activeHitTargets = [];
  f.activeStartedAt = tick;
  f.activeOutcome = 'whiff';
  f.y = 0;
  f.vy = 0;
  f.grounded = true;
  f.yaw = (f.team ?? f.id) === 0 ? Math.PI : 0;

  f.hp = FIGHTER.maxHp;
  f.chi = f.chiCap ?? FIGHTER.maxChi;
  f.poise = FIGHTER.maxPoise * getKit(f.element).poiseScale;
  f.frostStacks = 0;
  f.frostDecayAt = tick;
  f.hitFlashUntil = tick;
  f.flinchUntil = tick;
  f.lastHitWeight = 0;
  f.burnUntil = tick;
  f.burnNextTick = tick;
  f.reflecting = false;
  f.guardRaisedAt = tick;
  f.blockRaisedAt = tick;
  // Far enough in the past that holding block across a round reset cannot carry
  // a parry into the next round's opening exchange.
  f.blockPressedAt = -9999;
  f.falling = false;
  f.clutchUsed = false;
  f.clutch = undefined;
  // Ultimate charge deliberately CARRIES between rounds — losing a round and
  // banking a comeback ultimate is part of the best-of-3 arc.

  f.state = 'idle';
  f.stateUntil = tick;
  f.castStartedAt = tick;
  f.recoveryStartedAt = tick;
  f.activeAbility = null;
  f.abilityFired = false;
  f.chiLockUntil = tick;
  f.iframesUntil = tick;
  f.poiseLockUntil = tick;
  f.cooldowns = {};
  f.channelNextTick = tick;
  f.chainIndex = 0;
  f.chainResetAt = tick;
  f.chainStep = 0;
  f.cancelUntil = tick;
  f.blocking = false;
  f.moveScale = 1;
  f.moveScaleUntil = tick;
  f.prevButtons = 0;
  f.marks = [];
  f.lockImmuneUntil = tick;
  f.callReadyAt = tick;
  f.holdTarget = -1;
};

export const isActionable = (f: Fighter): boolean => f.state === 'idle';

export const isInvulnerable = (f: Fighter, tick: number): boolean => tick < f.iframesUntil;

export const spendChi = (f: Fighter, amount: number, tick: number): void => {
  f.chi = Math.max(0, f.chi - amount);
  f.chiLockUntil = Math.max(f.chiLockUntil, tick + ticks(FIGHTER.chiRegenDelay));
};

export const isOnCooldown = (f: Fighter, abilityId: string, tick: number): boolean =>
  (f.cooldowns[abilityId] ?? 0) > tick;

/**
 * Applies desired movement. Direction is relative to aim, so strafing and
 * backpedalling are distinct (and slower) — that asymmetry is what makes
 * approaching a decision rather than a default.
 */
export const applyMovement = (f: Fighter, cmd: InputCommand, dt: number, actionScale = 1): void => {
  if(f.grounded && ['cast','active','channel','recovery'].includes(f.state) && activeAbilityOf(f,f.activeAbility)?.studioLegMode==='grounded') {
    f.vel.x=0;f.vel.z=0;return;
  }
  const forward = yawToDir(cmd.moveYaw ?? f.yaw);
  const right = { x: -forward.z, z: forward.x };

  const forwardScale = cmd.moveZ >= 0 ? 1 : FIGHTER.backpedalScale;
  // The element's stride: Gale outruns everyone, Stone outlasts them.
  let speed = FIGHTER.moveSpeed * getKit(f.element).moveSpeedScale * (f.speedScale ?? 1) * f.moveScale * actionScale;
  if (f.blocking) speed *= FIGHTER.blockMoveScale;
  // Airborne steering is weaker, but no longer crippled: airControl caps the top
  // air speed; airAccelScale (below) governs how quickly you reach it. Keeping
  // the two separate is what makes a jump feel responsive rather than committal
  // dead weight — see FIGHTER.airControl.
  if (!f.grounded) speed *= FIGHTER.airControl;

  let wishX = forward.x * cmd.moveZ * forwardScale + right.x * cmd.moveX * FIGHTER.strafeScale;
  let wishZ = forward.z * cmd.moveZ * forwardScale + right.z * cmd.moveX * FIGHTER.strafeScale;

  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 1) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  const targetX = wishX * speed;
  const targetZ = wishZ * speed;

  let rate = wishLen > 0.01 ? FIGHTER.acceleration : FIGHTER.friction;
  // Airborne accel is reduced but not gutted, so a jump can still be steered.
  if (!f.grounded) rate *= FIGHTER.airAccelScale;
  // Slick Deck: the ground gives less grip, so starts and stops both slide.
  else rate *= f.traction ?? 1;
  const maxDelta = rate * dt;

  const dx = targetX - f.vel.x;
  const dz = targetZ - f.vel.z;
  const dLen = Math.hypot(dx, dz);
  if (dLen <= maxDelta || dLen < 1e-6) {
    f.vel.x = targetX;
    f.vel.z = targetZ;
  } else {
    f.vel.x += (dx / dLen) * maxDelta;
    f.vel.z += (dz / dLen) * maxDelta;
  }
};

/**
 * Integrates horizontal and vertical motion.
 * Returns the landing impact speed if the fighter touched down this tick,
 * otherwise 0 — the caller turns that into a land event and landing lag.
 */
export const integrate = (f: Fighter, dt: number, ring = 0): number => {
  f.airDashing = f.airDashing && f.state === 'dash' && !f.activeAbility;
  f.pos.x += (f.vel.x + f.knockback.x) * dt;
  f.pos.z += (f.vel.z + f.knockback.z) * dt;
  const decay = Math.exp(-(f.grounded ? 7 : 3.2) * dt);
  f.knockback.x *= decay;
  f.knockback.z *= decay;

  // Crossing the lip retains agency. A body below the deck cannot teleport up
  // through its underside; keep it outside the nearest open end.
  // On the raised decider platform the whole rim is the lip, so the same rule
  // applies radially: a body below the platform stays outside its circle.
  const offPlatform = () => ring > 0 && Math.hypot(f.pos.x, f.pos.z) > ring;
  const outside = Math.abs(f.pos.z) > ARENA.halfLength || offPlatform();
  if (f.falling && f.y < 0 && !outside) {
    if (ring > 0) {
      const d = Math.hypot(f.pos.x, f.pos.z) || 1;
      const nx = f.pos.x / d;
      const nz = f.pos.z / d;
      f.pos.x = nx * (ring + f.radius);
      f.pos.z = nz * (ring + f.radius);
      for (const v of [f.vel, f.knockback]) {
        const dot = v.x * nx + v.z * nz;
        if (dot < 0) {
          v.x -= dot * nx;
          v.z -= dot * nz;
        }
      }
    } else {
      const side = Math.sign(f.previousPos.z) || Math.sign(f.pos.z) || 1;
      f.pos.z = side * (ARENA.halfLength + f.radius);
      if (f.vel.z * side < 0) f.vel.z = 0;
      if (f.knockback.z * side < 0) f.knockback.z = 0;
    }
  }
  const offDeck = Math.abs(f.pos.z) > ARENA.halfLength || offPlatform();
  if (f.falling && !offDeck && f.y >= 0) f.falling = false;
  if (offDeck) f.grounded = false;

  if (f.grounded && f.vy <= 0) {
    f.y = 0;
    f.vy = 0;
    return 0;
  }
  // An air dash briefly carries height. It cannot refill itself off a rail.
  if (!f.airDashing) {
    const gravity = offDeck ? FIGHTER.fallGravity : FIGHTER.gravity;
    f.vy = Math.max(-FIGHTER.fallTerminalSpeed, f.vy - gravity * dt);
    f.y += f.vy * dt;
  }
  if (!offDeck && !f.falling && f.y <= 0) {
    const impact = -f.vy;
    f.y = 0;
    f.vy = 0;
    f.grounded = true;
    f.airDashAvailable = true;
    f.airDashing = false;
    f.jumpConsumed = false;
    return impact;
  }
  f.grounded = false;
  return 0;
};

/** Vertical overlap test: does [lo, hi] intersect the fighter's hurtbox? */
export const overlapsHeight = (f: Fighter, lo: number, hi: number): boolean =>
  hi >= f.y && lo <= f.y + f.height;

/** Keeps a fighter on the deck — used before ring-outs are armed. */
export const clampToArena = (f: Fighter): void => {
  const x = ARENA.halfWidth - f.radius;
  const z = ARENA.halfLength - f.radius;
  f.pos.x = clamp(f.pos.x, -x, x);
  f.pos.z = clamp(f.pos.z, -z, z);
};

/** Pushes two overlapping fighters apart so neither can occupy the other. */
export const separate = (a: Fighter, b: Fighter): void => {
  const dx = b.pos.x - a.pos.x;
  const dz = b.pos.z - a.pos.z;
  const dist = Math.hypot(dx, dz);
  const minDist = a.radius + b.radius;
  if (dist >= minDist) return;
  // Perfectly coincident: nudge along a fixed axis rather than dividing by zero.
  const nx = dist < 1e-6 ? 1 : dx / dist;
  const nz = dist < 1e-6 ? 0 : dz / dist;
  const push = (minDist - dist) * 0.5;
  a.pos.x -= nx * push;
  a.pos.z -= nz * push;
  b.pos.x += nx * push;
  b.pos.z += nz * push;
};

export const regenerate = (f: Fighter, tick: number): void => {
  if (tick >= f.chiLockUntil && f.chi < (f.chiCap ?? FIGHTER.maxChi)) {
    f.chi = Math.min(f.chiCap ?? FIGHTER.maxChi, f.chi + FIGHTER.chiRegen * (f.chiRegenScale ?? 1) * TICK_DT);
  }
  const maxPoise = FIGHTER.maxPoise * getKit(f.element).poiseScale;
  if (tick >= f.poiseLockUntil && f.poise < maxPoise) {
    f.poise = Math.min(maxPoise, f.poise + FIGHTER.poiseRegen * TICK_DT);
  }
  if (tick >= f.moveScaleUntil) f.moveScale = 1;
};

/** Block is a held state, gated on chi and on being otherwise free to act. */
export const updateBlock = (f: Fighter, cmd: InputCommand, tick: number): void => {
  const wants = held(cmd, BUTTON.block);

  // Stamp the RAW press edge BEFORE any legality check. This is the buffer: a
  // block pressed mid-cast or mid-recovery is remembered instead of thrown
  // away, which is most of why the parry used to feel like a coin flip.
  if (pressed(cmd, f.prevButtons, BUTTON.block)) f.blockPressedAt = tick;

  // Grounded and free to act only. Guarding out of a stagger would erase the
  // punish window that poise damage exists to create.
  const canBlock = f.state === 'idle' && f.grounded && f.chi > 1;
  const nowBlocking = wants && canBlock;

  if (nowBlocking && !f.blocking) {
    // The parry window runs from the PRESS, not from the moment the guard was
    // finally allowed up, so a block buffered during recovery still parries on
    // the frame it becomes legal. A press older than the buffer is a held guard
    // rather than a read: it raises with the window already spent, which is
    // what stops holding block through recovery from auto-parrying the next
    // hit. See BLOCK_PARRY_WINDOW in sim/projectiles.ts.
    const fresh = tick - f.blockPressedAt <= ticks(BLOCK_BUFFER_WINDOW);
    f.blockRaisedAt = fresh ? f.blockPressedAt : tick - ticks(BLOCK_PARRY_WINDOW) - 1;
  }

  f.blocking = nowBlocking;

  // NO PER-SECOND DRAIN. Holding guard is free; the bill arrives on impact, in
  // applyDamage, scaled to the blow the guard stopped. The clock used to punish
  // patience and made walking away strictly better than reading the attack.
  // Turtling is answered by the guard break instead. See FIGHTER.blockChiPerDamage.
};

/** Aim is instant — this is a shooter-adjacent duel, not a tank-controls game. */
export const applyAim = (f: Fighter, cmd: InputCommand): void => {
  // Dash and stagger lock facing so you cannot pivot out of a commitment.
  if (f.state === 'dash' || f.state === 'stagger') return;
  f.yaw = cmd.aimYaw;
  f.aimPitch = cmd.aimPitch ?? 0;
  f.aimTarget = cmd.aimTarget;
};

export const speedOf = (f: Fighter): number => lengthOf(f.vel);

export const healthFraction = (f: Fighter): number => clamp(f.hp / FIGHTER.maxHp, 0, 1);

export const opponentOf = (world: WorldState, id: FighterId): Fighter =>
  world.fighters[id === 0 ? 1 : 0];

