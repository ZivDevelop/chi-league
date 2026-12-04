/**
 * TEAM COMBOS in the sim: marks, the Call Combo ping, holds and lock immunity.
 * The payoff itself is resolved in applyDamage (sim/combat.ts), the one place
 * every hit passes through; the tables live in data/combos.ts.
 *
 * Deterministic and DOM-free like the rest of the sim: everything here is a
 * function of the world state and the input bits.
 */
import { COMBO, type MarkKind, type MarkSpec } from '@/data/combos';
import { BUTTON, pressed, type InputCommand } from '@/input/command';
import { hostile } from './context';
import type { Fighter, Mark, WorldState } from './types';
import { ticks } from './types';

export const markOf = (f: Fighter, kind: MarkKind): Mark | undefined => f.marks.find((m) => m.kind === kind);

/** A mark whose call window is open for `attacker`'s team (and not the caller's own hit). */
export const openCallFor = (world: WorldState, target: Fighter, attacker: Fighter): Mark | undefined =>
  target.marks.find((m) => m.calledUntil > world.tick && m.until > world.tick
    && m.team === (attacker.team ?? attacker.id) && m.byId !== attacker.id);

/** Any open call on `target` at all — the bots and the HUD read this. */
export const isCalled = (world: WorldState, target: Fighter): Mark | undefined =>
  target.marks.find((m) => m.calledUntil > world.tick && m.until > world.tick);

const teamOfFighter = (f: Fighter): number => f.team ?? f.id;

/**
 * Puts a mark on `target`. Returns false when it did not take (a lock refused by
 * lock immunity, or an existing lock of the same kind that a weaker mark may
 * not overwrite).
 */
export const applyMark = (world: WorldState, target: Fighter, spec: MarkSpec, attacker: Fighter): boolean => {
  if (target.state === 'down' || target.falling) return false;
  const lock = !!spec.lock;
  if (lock && world.tick < target.lockImmuneUntil) return false;
  const existing = markOf(target, spec.kind);
  if (existing && existing.lock && existing.until > world.tick) return false;
  if (existing && !lock && existing.byId === attacker.id) {
    // The same bender topping up a soft mark: keep it (and any open call) going.
    existing.until = Math.max(existing.until, world.tick + ticks(spec.seconds));
    return true;
  }
  if (existing) removeMark(world, target, existing, false);

  const seconds = spec.seconds * (lock && world.round.clutchRing ? COMBO.clutchLockScale : 1);
  const until = world.tick + ticks(seconds);
  const mark: Mark = { kind: spec.kind, byId: attacker.id, team: teamOfFighter(attacker), until, strength: 1, lock, calledUntil: 0 };
  target.marks.push(mark);

  if (lock && spec.kind === 'frozen') {
    // Frozen solid: no bending, no guard, no steps until the ice goes.
    target.state = 'stagger';
    target.stateUntil = Math.max(target.stateUntil, until);
    target.activeAbility = null;
    target.abilityFired = false;
    target.blocking = false;
    target.reflecting = false;
  }
  if (lock && (spec.kind === 'frozen' || spec.kind === 'pinned')) {
    target.moveScale = 0;
    target.moveScaleUntil = Math.max(target.moveScaleUntil, until);
    target.vel.x = 0; target.vel.z = 0;
  }
  if (spec.hold) {
    if (attacker.holdTarget >= 0) breakHold(world, attacker);
    attacker.holdTarget = target.id;
  }
  world.events.push({ type: 'mark', fighter: target.id, kind: spec.kind, by: attacker.id, until, lock });
  return true;
};

/**
 * Takes a mark off. A lock ending (however it ends) starts lock immunity, and
 * a freeze that ends early lets the fighter move and act at once.
 */
export const removeMark = (world: WorldState, target: Fighter, mark: Mark, announce = true): void => {
  const i = target.marks.indexOf(mark);
  if (i < 0) return;
  target.marks.splice(i, 1);
  if (mark.lock) {
    target.lockImmuneUntil = Math.max(target.lockImmuneUntil, world.tick + ticks(COMBO.lockImmunity));
    if (mark.until > world.tick) {
      if (mark.kind === 'frozen' && target.state === 'stagger' && target.stateUntil >= mark.until) target.stateUntil = world.tick;
      if ((mark.kind === 'frozen' || mark.kind === 'pinned') && target.moveScale === 0 && target.moveScaleUntil <= mark.until) target.moveScaleUntil = world.tick;
    }
    const holder = world.fighters[mark.byId];
    if (holder && holder.holdTarget === target.id) holder.holdTarget = -1;
  }
  if (announce) world.events.push({ type: 'mark', fighter: target.id, kind: mark.kind, by: mark.byId, until: world.tick, lock: mark.lock, ended: true });
};

/** The holding caster lost their grip: the lock they were keeping up ends now. */
export const breakHold = (world: WorldState, caster: Fighter): void => {
  const target = world.fighters[caster.holdTarget];
  caster.holdTarget = -1;
  if (!target) return;
  const held = target.marks.find((m) => m.lock && m.byId === caster.id);
  if (held) removeMark(world, target, held);
};

/**
 * Call Combo. The press only does anything while a foe carries one of the
 * caller's marks; then it costs chi, starts the cooldown and opens the window.
 * A lock is called ahead of a softer mark, and the freshest mark wins a tie.
 */
export const tryCall = (world: WorldState, f: Fighter, cmd: InputCommand): void => {
  if (!pressed(cmd, f.prevButtons, BUTTON.call)) return;
  if (f.state === 'down' || f.falling || world.tick < f.callReadyAt || f.chi < COMBO.callChi) return;
  let best: { target: Fighter; mark: Mark } | undefined;
  for (const o of world.fighters) {
    if (!hostile(f, o) || o.state === 'down' || o.falling) continue;
    for (const m of o.marks) {
      if (m.byId !== f.id || m.until <= world.tick) continue;
      if (!best || (m.lock && !best.mark.lock) || (m.lock === best.mark.lock && m.until > best.mark.until)) best = { target: o, mark: m };
    }
  }
  if (!best) return;
  f.chi -= COMBO.callChi;
  f.callReadyAt = world.tick + ticks(COMBO.callCooldown);
  best.mark.calledUntil = Math.min(best.mark.until, world.tick + ticks(COMBO.window));
  world.events.push({ type: 'comboCall', fighter: f.id, target: best.target.id, kind: best.mark.kind, until: best.mark.calledUntil });
};

/**
 * Per tick, per fighter: marks wear off, a knocked-out or fallen fighter sheds
 * them, and a holding caster shuffles at a quarter pace until the grip breaks.
 */
export const updateMarks = (world: WorldState, f: Fighter): void => {
  if (f.marks.length) {
    const gone = f.state === 'down' || f.falling;
    for (const m of [...f.marks]) if (gone || m.until <= world.tick) removeMark(world, f, m);
  }
  if (f.holdTarget >= 0) {
    const target = world.fighters[f.holdTarget];
    const stillHeld = target && target.marks.some((m) => m.lock && m.byId === f.id);
    if (!stillHeld) { f.holdTarget = -1; return; }
    if (f.state === 'down' || f.falling || f.state === 'stagger') { breakHold(world, f); return; }
    if (f.moveScale > COMBO.holdMoveScale || world.tick >= f.moveScaleUntil) {
      f.moveScale = COMBO.holdMoveScale;
    }
    f.moveScaleUntil = Math.max(f.moveScaleUntil, world.tick + 1);
  }
};
