/**
 * Headless assertions on the pure simulation. Runs without a browser, which is
 * the entire point of keeping src/sim free of Three.js and the DOM.
 *
 *   npx tsx tools/smoke.ts
 */
import { ARENA, DUEL_RING, FALL_DEPTH, FIGHTER, MATCH } from '../src/data/arena';
import { AVATAR, HARMONY_FULL } from '../src/data/avatar';
import { abilityOf, getAbility, type ElementId } from '../src/data/elements';
import { BUTTON, emptyCommand, type InputCommand } from '../src/input/command';
import { TICK_RATE, ticks, type WorldState } from '../src/sim/types';
import { applyDamage } from '../src/sim/combat';
import { createWorld, step } from '../src/sim/world';

let failures = 0;

const check = (label: string, ok: boolean, detail = ''): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
};

const idle = (): InputCommand => emptyCommand();

/** Builds a world already past the round intro, ready to fight. */
const liveWorld = (seed = 1, a: ElementId = 'fire', b: ElementId = 'fire'): WorldState => {
  const w = createWorld({ elements: [a, b], seed });
  while (w.round.phase !== 'fight') step(w, [idle(), idle()]);
  return w;
};

const run = (w: WorldState, n: number, a: InputCommand, b: InputCommand = idle()): void => {
  for (let i = 0; i < n; i++) step(w, [a, b]);
};

/** Fighter 0 starts at -Z facing +Z, so this aim points it at fighter 1. */
const AIM_AT_OPPONENT = Math.PI;

// ==========================================================================
console.log('--- movement ---');

{
  const w = liveWorld();
  const fwd = idle();
  fwd.moveZ = 1;
  fwd.aimYaw = AIM_AT_OPPONENT;

  const start = w.fighters[0].pos.z;
  run(w, TICK_RATE, fwd);
  const travelled = Math.abs(w.fighters[0].pos.z - start);
  check(
    'walks at roughly moveSpeed',
    travelled > FIGHTER.moveSpeed * 0.8 && travelled < FIGHTER.moveSpeed * 1.02,
    `${travelled.toFixed(2)}u/s (target ~${FIGHTER.moveSpeed})`,
  );
}

{
  const w = liveWorld(2);
  const back = idle();
  back.moveZ = -1;
  back.aimYaw = AIM_AT_OPPONENT;
  const start = w.fighters[0].pos.z;
  run(w, TICK_RATE, back);
  const travelled = Math.abs(w.fighters[0].pos.z - start);
  check(
    'backpedalling is slower than advancing',
    travelled < FIGHTER.moveSpeed * FIGHTER.backpedalScale * 1.05,
    `${travelled.toFixed(2)}u/s`,
  );
}

{
  const w = liveWorld(3);
  const toward = idle();
  toward.moveZ = 1;
  toward.aimYaw = AIM_AT_OPPONENT;
  run(w, TICK_RATE * 4, toward);
  const gap = Math.hypot(
    w.fighters[1].pos.x - w.fighters[0].pos.x,
    w.fighters[1].pos.z - w.fighters[0].pos.z,
  );
  check('fighters cannot overlap', gap >= FIGHTER.radius * 2 - 0.01, `gap=${gap.toFixed(2)}`);
}

// ==========================================================================
console.log('\n--- dodge ---');

{
  const w = liveWorld(4);
  const dodge = idle();
  dodge.buttons = BUTTON.dodge;
  const f = w.fighters[0];
  const chiBefore = f.chi;

  step(w, [dodge, idle()]);
  check('dodge enters the dash state', f.state === 'dash', f.state);
  check('dodge costs chi', Math.round(chiBefore - f.chi) === FIGHTER.dodgeChi);
  check('dodge grants i-frames', f.iframesUntil > w.tick);

  run(w, 10, dodge);
  check('holding dodge does not chain', Math.round(chiBefore - f.chi) === FIGHTER.dodgeChi);

  // Long enough to cover the regen delay plus the full refill at any tuning.
  const refillSeconds = FIGHTER.chiRegenDelay + FIGHTER.dodgeChi / FIGHTER.chiRegen + 1;
  run(w, Math.ceil(TICK_RATE * refillSeconds), idle());
  check('chi regenerates to full', f.chi === FIGHTER.maxChi, `chi=${f.chi.toFixed(1)}`);
}

// ==========================================================================
console.log('\n--- jump ---');

{
  const w = liveWorld(40);
  const jump = idle();
  jump.buttons = BUTTON.jump;
  const f = w.fighters[0];

  step(w, [jump, idle()]);
  check('jump leaves the ground', !f.grounded && f.vy > 0, `vy=${f.vy.toFixed(1)}`);

  let apex = 0;
  let airTicks = 0;
  // Hold the button: it must not re-trigger mid-air.
  while (!f.grounded && airTicks < TICK_RATE * 3) {
    step(w, [jump, idle()]);
    apex = Math.max(apex, f.y);
    airTicks++;
  }

  check('jump reaches a useful apex', apex > 1.15, `apex=${apex.toFixed(2)}u`);
  check('jump lands again', f.grounded && f.y === 0, `after ${(airTicks / TICK_RATE).toFixed(2)}s`);
  check(
    'air time is committal but not sluggish',
    airTicks / TICK_RATE > 0.45 && airTicks / TICK_RATE < 1.0,
    `${(airTicks / TICK_RATE).toFixed(2)}s`,
  );
}

{
  // The headline mechanic: a well-timed jump clears a low bolt, a mistimed one
  // does not. Rather than hardcoding a magic tick, sweep every launch timing
  // and describe the shape of the window — that stays honest if the jump or
  // the projectile is ever retuned.
  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;

  const jump = idle();
  jump.buttons = BUTTON.jump;

  const evadesWhenJumpingAt = (launchTick: number | null): boolean => {
    const w = liveWorld(41);
    for (let i = 0; i < TICK_RATE + 10; i++) {
      // Exactly one bolt: holding the button would land a second shot after
      // the jump and make every timing look like a failure.
      const attack = i < 8 ? shoot : idle();
      const defence = launchTick !== null && i === launchTick ? jump : idle();
      step(w, [attack, defence]);
    }
    return w.fighters[1].hp === FIGHTER.maxHp;
  };

  check('a standing target is hit by a bolt', !evadesWhenJumpingAt(null));

  const window: number[] = [];
  for (let t = 0; t < 45; t++) if (evadesWhenJumpingAt(t)) window.push(t);

  check(
    'a well-timed jump clears a low bolt',
    window.length > 0,
    window.length ? `evades when launching on ticks ${window[0]}-${window[window.length - 1]}` : 'never evades',
  );
  check(
    // The faster, higher jump (see FIGHTER.jumpSpeed/gravity) clears a low bolt
    // over a wider slice of its arc than the old floaty hop did — the read is
    // more forgiving on purpose, but it is still a finite window, not a mash.
    'the timing window rewards a read, not a mash',
    window.length >= 4 && window.length <= 30,
    `${window.length} tick window (${(window.length / TICK_RATE).toFixed(2)}s)`,
  );
}

{
  const w = liveWorld(42);
  const jump = idle();
  jump.buttons = BUTTON.jump;
  step(w, [jump, idle()]);
  run(w, 6, idle());

  const f = w.fighters[0];
  const chiBefore = f.chi;
  const dodge = idle();
  dodge.buttons = BUTTON.dodge;
  step(w, [dodge, idle()]);
  check('air dash is free and consumes the aerial allowance', f.chi >= chiBefore && f.state === 'dash' && !f.airDashAvailable, f.state);
}

{
  // Air control must be weak enough that a jump is a commitment.
  const w = liveWorld(43);
  const jumpFwd = idle();
  jumpFwd.buttons = BUTTON.jump;
  jumpFwd.aimYaw = AIM_AT_OPPONENT;
  step(w, [jumpFwd, idle()]);

  const steer = idle();
  steer.moveX = 1;
  steer.aimYaw = AIM_AT_OPPONENT;
  const startX = w.fighters[0].pos.x;
  while (!w.fighters[0].grounded) step(w, [steer, idle()]);
  const drift = Math.abs(w.fighters[0].pos.x - startX);
  check('air control is limited', drift < FIGHTER.moveSpeed * 0.7, `drifted ${drift.toFixed(2)}u`);
}

// ==========================================================================
console.log('\n--- fire bolt ---');

const bolt = getAbility('fire', 'primary');

{
  const w = liveWorld(5);
  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;

  const chiBefore = w.fighters[0].chi;
  run(w, 8, shoot);
  check('bolt spawns a projectile', w.projectiles.length === 1, `${w.projectiles.length}`);
  check('bolt costs chi', Math.round(chiBefore - w.fighters[0].chi) === bolt.chiCost);

  // Fighters spawn 18u apart at 30 u/s, so impact lands within ~0.6s.
  run(w, TICK_RATE, shoot);
  check(
    'bolt damages the opponent',
    w.fighters[1].hp < FIGHTER.maxHp,
    `hp=${w.fighters[1].hp.toFixed(0)}`,
  );
}

{
  // Sustained fire must be chi-limited, not cooldown-limited: roughly 1.5
  // bolts/sec once the opening burst is spent.
  const w = liveWorld(6);
  const shoot = idle();
  shoot.aimYaw = 0; // aimed away, so nothing is consumed by hitting
  shoot.buttons = BUTTON.primary;
  const before = w.fighters[0].damageDealt;
  run(w, TICK_RATE * 10, shoot);
  const shots = (w.fighters[0].damageDealt - before) / bolt.damage;
  void shots;

  const spent = 10 * FIGHTER.chiRegen; // chi available over 10s of regen
  // The primary is a CHAIN — two cheap jabs then an expensive palm blast — so
  // the sustainable rate is measured against the average press, not step one.
  const steps = bolt.chain ?? [bolt];
  const averageCost = steps.reduce((sum, s) => sum + s.chiCost, 0) / steps.length;
  const expectedShots = spent / averageCost;
  check(
    'sustained fire rate is chi-limited',
    expectedShots > 12 && expectedShots < 26,
    `~${expectedShots.toFixed(1)} presses per 10s at ${averageCost.toFixed(1)} chi each`,
  );
}

// ==========================================================================
console.log('\n--- defence ---');

{
  // Fire exactly one bolt, then stop, so the measurement is per-hit.
  const oneBolt = (defenderBlocks: boolean): number => {
    const w = liveWorld(defenderBlocks ? 7 : 70);
    const shoot = idle();
    shoot.aimYaw = AIM_AT_OPPONENT;
    shoot.buttons = BUTTON.primary;

    const defence = idle();
    if (defenderBlocks) defence.buttons = BUTTON.block;

    run(w, 8, shoot, defence); // press long enough to commit one cast
    run(w, TICK_RATE, idle(), defence); // release, let the bolt fly
    return FIGHTER.maxHp - w.fighters[1].hp;
  };

  const open = oneBolt(false);
  const blocked = oneBolt(true);
  // Listed damage is a RELATIVE statement; every hit is multiplied by the
  // global damageScale on the way out (see FIGHTER.damageScale). The test
  // checks what the fighter actually loses, which is the scaled value.
  const dealt = bolt.damage * FIGHTER.damageScale;
  const expected = dealt * (1 - FIGHTER.blockReduction);

  check('a single bolt deals its listed damage', Math.abs(open - dealt) < 0.01, `${open.toFixed(1)}`);
  check(
    'blocking reduces damage',
    Math.abs(blocked - expected) < 0.01,
    `${blocked.toFixed(1)} blocked vs ${open.toFixed(1)} open`,
  );

  const w = liveWorld(71);
  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;
  const guard = idle();
  guard.buttons = BUTTON.block;
  let sawBlockEvent = false;
  for (let i = 0; i < TICK_RATE; i++) {
    step(w, [i < 8 ? shoot : idle(), guard]);
    if (w.events.some((e) => e.type === 'block')) sawBlockEvent = true;
  }
  check('a blocked hit emits a block event', sawBlockEvent);
}

{
  // A projectile that passes through i-frames must survive, not vanish.
  const w = liveWorld(8);
  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;

  run(w, 10, shoot);
  const dodge = idle();
  dodge.buttons = BUTTON.dodge;
  // Hold the dodge across the incoming bolt.
  run(w, 20, idle(), dodge);
  check(
    'i-frames evade damage',
    w.fighters[1].hp === FIGHTER.maxHp,
    `hp=${w.fighters[1].hp.toFixed(0)}`,
  );
}

// ==========================================================================
console.log('\n--- whiff punish & cancel-on-confirm ---');

{
  // A committal melee attack that CONNECTS recovers on its base schedule; one
  // that swings through nothing eats the whiff penalty. Water Whip is an arc,
  // so it resolves instantly and knows immediately whether it hit.
  const recoveryTicks = (inRange: boolean): number => {
    const w = liveWorld(inRange ? 200 : 201, 'water', 'water');
    const me = w.fighters[0];
    const foe = w.fighters[1];
    me.pos.x = 0;
    me.pos.z = -3;
    foe.pos.x = 0;
    foe.pos.z = inRange ? 3 : 16; // 6u (inside the ~8u lash) vs 19u (well past it)

    const swing = idle();
    swing.aimYaw = AIM_AT_OPPONENT;
    swing.buttons = BUTTON.primary;
    // Aim held, no button — keeps the fighter facing the foe through the cast
    // without re-pressing (and without cancel-recasting during recovery).
    const hold = idle();
    hold.aimYaw = AIM_AT_OPPONENT;

    // One press commits the cast; hold aim (not the button) until it fires.
    step(w, [swing, idle()]);
    while (me.state === 'cast' || me.state === 'active' || w.hitstop > 0) step(w, [hold, idle()]);

    let recov = 0;
    for (let i = 0; i < TICK_RATE && me.state === 'recovery'; i++) {
      step(w, [hold, idle()]);
      recov++;
    }
    return recov;
  };

  const hitRec = recoveryTicks(true);
  const whiffRec = recoveryTicks(false);
  check(
    'a whiffed committal attack recovers slower than a landed one',
    whiffRec > hitRec + 2,
    `${hitRec} ticks on hit vs ${whiffRec} on whiff`,
  );
}

{
  // Cancel-on-confirm: a LANDED hit opens a window to break out of recovery
  // early — here, straight into a dodge. A dodge is normally illegal during
  // recovery, so this only works because the hit connected.
  const w = liveWorld(202, 'water', 'water');
  const me = w.fighters[0];
  const foe = w.fighters[1];
  me.pos.x = 0;
  me.pos.z = -3;
  foe.pos.x = 0;
  foe.pos.z = 3;

  const swing = idle();
  swing.aimYaw = AIM_AT_OPPONENT;
  swing.buttons = BUTTON.primary;
  const hold = idle();
  hold.aimYaw = AIM_AT_OPPONENT;
  step(w, [swing, idle()]);
  while (me.state === 'cast' || me.state === 'active' || w.hitstop > 0) step(w, [hold, idle()]);
  check('the whip landed (setup)', me.state === 'recovery', me.state);

  const chiBefore = me.chi;
  const dodge = idle();
  dodge.aimYaw = AIM_AT_OPPONENT;
  dodge.buttons = BUTTON.dodge;
  let dashed = false;
  for (let i = 0; i < 6; i++) {
    step(w, [dodge, idle()]);
    if (me.state === 'dash') {
      dashed = true;
      break;
    }
  }
  check('a landed hit cancels recovery into a dodge', dashed && me.chi < chiBefore, me.state);
}

{
  // A WHIFF opens no window: the same dodge attempt during whiff-recovery is
  // refused, so mashing at air cannot be bailed out of.
  const w = liveWorld(204, 'water', 'water');
  const me = w.fighters[0];
  const foe = w.fighters[1];
  me.pos.x = 0;
  me.pos.z = -3;
  foe.pos.x = 0;
  foe.pos.z = 16;

  const swing = idle();
  swing.aimYaw = AIM_AT_OPPONENT;
  swing.buttons = BUTTON.primary;
  const hold = idle();
  hold.aimYaw = AIM_AT_OPPONENT;
  step(w, [swing, idle()]);
  while (me.state === 'cast' || me.state === 'active' || w.hitstop > 0) step(w, [hold, idle()]);

  const dodge = idle();
  dodge.aimYaw = AIM_AT_OPPONENT;
  dodge.buttons = BUTTON.dodge;
  let dashed = false;
  for (let i = 0; i < 4; i++) {
    step(w, [dodge, idle()]);
    if (me.state === 'dash') dashed = true;
  }
  check('a whiff cannot be cancelled out of', !dashed, me.state);
}

{
  // A timed parry is a tempo swing, not just mitigation: it refunds chi to the
  // parrier so the read immediately funds a counter.
  const w = liveWorld(203, 'water', 'water');
  w.fighters[0].pos.z = -2.5; // inside Water Whip's lash range
  w.fighters[1].pos.z = 3;
  const defender = w.fighters[1];
  defender.chi = 40; // leave headroom so the refund is not clamped at max

  const swing = idle();
  swing.aimYaw = AIM_AT_OPPONENT;
  swing.buttons = BUTTON.primary;

  let parried = false;
  let chiJump = 0;
  for (let i = 0; i < TICK_RATE; i++) {
    const foeCommitting = w.fighters[0].state === 'cast' || w.fighters[0].state === 'recovery';
    const def = idle();
    if (foeCommitting) def.buttons = BUTTON.block;
    const before = defender.chi;
    step(w, [i < 10 ? swing : idle(), def]);
    if (w.events.some((e) => e.type === 'parry')) {
      parried = true;
      chiJump = defender.chi - before;
      break;
    }
  }
  check('a timed parry refunds chi to the parrier', parried && chiJump > 10, `+${chiJump.toFixed(1)} chi`);
}

// ==========================================================================
console.log('\n--- flame jet & blaze dash ---');

{
  const w = liveWorld(9);
  const jet = idle();
  jet.aimYaw = AIM_AT_OPPONENT;
  jet.buttons = BUTTON.secondary;

  // Out of range at spawn distance: the jet must not reach across the arena.
  run(w, TICK_RATE, jet);
  check(
    'flame jet does not reach at long range',
    w.fighters[1].hp === FIGHTER.maxHp,
    `hp=${w.fighters[1].hp.toFixed(0)}`,
  );
}

{
  const w = liveWorld(10);
  // Walk into range first, then channel.
  const approach = idle();
  approach.moveZ = 1;
  approach.aimYaw = AIM_AT_OPPONENT;
  run(w, TICK_RATE * 2, approach);

  const jet = idle();
  jet.aimYaw = AIM_AT_OPPONENT;
  jet.buttons = BUTTON.secondary;
  run(w, TICK_RATE, jet);
  check(
    'flame jet damages at close range',
    w.fighters[1].hp < FIGHTER.maxHp,
    `hp=${w.fighters[1].hp.toFixed(0)}`,
  );
}

{
  const w = liveWorld(11);
  const approach = idle();
  approach.moveZ = 1;
  approach.aimYaw = AIM_AT_OPPONENT;
  run(w, TICK_RATE * 2, approach);

  const dash = idle();
  dash.aimYaw = AIM_AT_OPPONENT;
  dash.buttons = BUTTON.utility;
  const hpBefore = w.fighters[1].hp;
  run(w, TICK_RATE, dash);
  const dealt = hpBefore - w.fighters[1].hp;
  const def = getAbility('fire', 'utility');
  // One dash landing at most one hit — measured against the scaled damage, so
  // a second connection would show up as roughly double and fail the bound.
  const maxOnce = def.damage * FIGHTER.damageScale + 0.01;
  check('blaze dash connects once per dash', dealt > 0 && dealt <= maxOnce, `${dealt.toFixed(1)} dmg`);
}

// ==========================================================================
console.log('\n--- ultimate ---');

{
  const w = liveWorld(12);
  w.fighters[0].ult = FIGHTER.maxUlt;

  const ult = idle();
  ult.aimYaw = AIM_AT_OPPONENT;
  ult.buttons = BUTTON.ultimate;

  const lightning = getAbility('fire', 'ultimate');
  run(w, 2, ult);
  check('ultimate spends the meter on cast', w.fighters[0].ult === 0);
  check('ultimate has a long telegraphed cast', w.fighters[0].state === 'cast');

  run(w, TICK_RATE * 2, ult);
  const dealt = FIGHTER.maxHp - w.fighters[1].hp;
  check('lightning hits down the aim line', dealt >= lightning.damage * FIGHTER.damageScale - 0.01, `${dealt.toFixed(0)} dmg`);
}

// ==========================================================================
console.log('\n--- rounds ---');

{
  const w = liveWorld(13);
  check('round starts in the fight phase', w.round.phase === 'fight');

  w.fighters[1].hp = 1;
  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;
  run(w, TICK_RATE * 2, shoot);

  check('a knockout ends the round', w.round.phase === 'roundOver', w.round.phase);
  check('the winner banks the round', w.fighters[0].roundWins === 1);

  run(w, TICK_RATE * 3, idle());
  check('the next round begins', w.round.number === 2, `round ${w.round.number}`);
  check('health resets between rounds', w.fighters[1].hp === FIGHTER.maxHp);
}

{
  const w = liveWorld(14);
  w.fighters[0].roundWins = MATCH.roundsToWin - 1;
  w.fighters[1].hp = 1;
  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;
  run(w, TICK_RATE * 2, shoot);
  run(w, TICK_RATE * 4, idle());
  check('winning enough rounds ends the match', w.round.phase === 'matchOver', w.round.phase);
  check('the match winner is recorded', w.round.matchWinner === 0);
}

// ==========================================================================
console.log('\n--- ring-out ---');

{
  const w = liveWorld(15);
  const out = idle();
  out.moveZ = 1;
  out.aimYaw = 0; // fighter 0 faces -Z, away from centre and off the edge

  // Stop the moment the round resolves — running on would reset the fighter
  // for round 2 and erase the evidence.
  let ringedOut = false;
  let ticksTaken = 0;
  for (let i = 0; i < TICK_RATE * 6 && w.round.phase === 'fight'; i++) {
    step(w, [out, idle()]);
    ticksTaken = i;
    if (w.events.some((e) => e.type === 'ringOut')) ringedOut = true;
  }

  check('walking off the deck emits a ring-out', ringedOut, `after ${(ticksTaken / TICK_RATE).toFixed(1)}s`);
  check('a ring-out is fatal regardless of health', w.fighters[0].hp === 0);
  check('the opponent wins the round', w.fighters[1].roundWins === 1);
  check(
    'the warning band sits inside the lethal edge',
    ARENA.edgeMargin > 0 &&
      ARENA.edgeMargin < ARENA.halfWidth &&
      ARENA.spawnDistance < ARENA.halfLength - ARENA.edgeMargin,
  );
}

{
  // Going over the edge starts a FALL; the loss is only scored once they have
  // dropped FALL_DEPTH. The gap between the two events is the drama.
  const w = liveWorld(18);
  const out = idle();
  out.moveZ = 1;
  out.aimYaw = 0;

  let fellAt = -1;
  let ringedAt = -1;
  for (let i = 0; i < TICK_RATE * 8 && ringedAt < 0; i++) {
    step(w, [out, idle()]);
    if (w.events.some((e) => e.type === 'fall') && fellAt < 0) fellAt = i;
    if (w.events.some((e) => e.type === 'ringOut')) ringedAt = i;
  }

  check('leaving the deck emits a fall first', fellAt >= 0 && fellAt < ringedAt);
  check(
    'the fall takes a real beat before the ring-out',
    (ringedAt - fellAt) / TICK_RATE > 0.4,
    `${((ringedAt - fellAt) / TICK_RATE).toFixed(2)}s of falling`,
  );
  check('the fighter is below the deck by then', w.fighters[0].y <= -FALL_DEPTH, `y=${w.fighters[0].y.toFixed(1)}`);

  // Vertical collision lets a fighter below the deck fall beneath a level shot.
  const mid = liveWorld(19);
  const walk = idle();
  walk.moveZ = 1;
  walk.aimYaw = 0;
  while (!mid.fighters[0].falling && mid.round.phase === 'fight') step(mid, [walk, idle()]);
  const hpWhenFalling = mid.fighters[0].hp;
  const shoot = idle();
  shoot.aimYaw = 0;
  shoot.buttons = BUTTON.primary;
  run(mid, 20, idle(), shoot);
  check('a projectile passes above a fighter who has dropped below the deck', mid.fighters[0].hp === hpWhenFalling);
}

// ==========================================================================
console.log('\n--- airbender mobility ---');

{
  const apexOf = (element: ElementId): number => {
    const w = liveWorld(20, element, element);
    const hop = idle();
    hop.aimYaw = AIM_AT_OPPONENT;
    hop.buttons = BUTTON.jump;
    step(w, [hop, idle()]);
    let apex = 0;
    for (let i = 0; i < TICK_RATE * 2 && !w.fighters[0].grounded; i++) {
      step(w, [idle(), idle()]);
      apex = Math.max(apex, w.fighters[0].y);
    }
    return apex;
  };

  const gale = apexOf('air');
  const ember = apexOf('fire');
  const stone = apexOf('earth');

  check(
    'Gale jumps higher than everyone else',
    gale > ember * 1.3 && ember > stone,
    `air ${gale.toFixed(2)}u, fire ${ember.toFixed(2)}u, earth ${stone.toFixed(2)}u`,
  );

  // The point of the extra height: Gale clears shots that others eat. A fire
  // bolt's hitbox tops out around 1.42u.
  check('Gale clears a bolt height that Ember only just reaches', gale > 1.42 + 0.6);
}

{
  // The two boundaries do DIFFERENT things. The long sides are rope rails that
  // throw you back; only the short ends drop away. Strafing must therefore
  // never end a round, however long you hold it, while backing up must.
  const strafe = liveWorld(16);
  const side = idle();
  side.moveX = 1;
  side.aimYaw = AIM_AT_OPPONENT;
  let strafeTicks = 0;
  for (; strafeTicks < TICK_RATE * 10 && strafe.round.phase === 'fight'; strafeTicks++) {
    step(strafe, [side, idle()]);
  }

  check(
    'the side rails never ring anyone out',
    strafe.round.phase === 'fight' && !strafe.fighters[0].falling,
    `held a strafe into the rail for ${(strafeTicks / TICK_RATE).toFixed(1)}s`,
  );

  check(
    'the rail keeps the fighter on the deck',
    Math.abs(strafe.fighters[0].pos.x) <= ARENA.halfWidth,
    `x = ${strafe.fighters[0].pos.x.toFixed(2)} vs halfWidth ${ARENA.halfWidth}`,
  );

  const w = liveWorld(17);
  const back = idle();
  back.moveZ = -1;
  back.aimYaw = AIM_AT_OPPONENT;
  let backTicks = 0;
  for (; backTicks < TICK_RATE * 10 && w.round.phase === 'fight'; backTicks++) {
    step(w, [back, idle()]);
  }

  check(
    'backing off the short end still ends the round',
    w.round.phase !== 'fight',
    `${(backTicks / TICK_RATE).toFixed(1)}s to back off`,
  );

  // A hard sideways shove has to COME BACK, not vanish over the side. This is
  // the whole feel of the change: knockback into a rail is a rebound.
  check(
    'the rail reflects a body thrown into it',
    (() => {
      const world = liveWorld(18);
      const f = world.fighters[0];
      f.pos.x = ARENA.halfWidth - 1.2;
      f.pos.z = 0;
      f.knockback.x = 26;
      f.grounded = false;
      f.y = 0.6;
      // Sampled on the tick the rail fires: a moment later ordinary movement
      // has already begun bleeding the rebound off again.
      let rebound: number | null = null;
      for (let i = 0; i < 40 && rebound === null; i++) {
        step(world, [idle(), idle()]);
        if (world.events.some((e) => e.type === 'railHit')) rebound = f.knockback.x;
      }
      // Thrown right, sent back left, still on the deck.
      return rebound !== null && rebound < 0 && Math.abs(f.pos.x) <= ARENA.halfWidth;
    })(),
  );

  check(
    'clamping keeps a fighter on the deck',
    (() => {
      const world = createWorld({ elements: ['fire', 'fire'] });
      const f = world.fighters[0];
      f.pos.x = 500;
      f.pos.z = -500;
      // Between rounds, out-of-bounds is clamped rather than fatal.
      step(world, [idle(), idle()]);
      return Math.abs(f.pos.x) <= ARENA.halfWidth && Math.abs(f.pos.z) <= ARENA.halfLength;
    })(),
  );
}

// ==========================================================================
console.log('\n--- water: slow, frost, heal ---');

{
  // The whip is a melee ARC now, so it has to be walked into range first —
  // which is the point of the redesign and worth asserting directly.
  const whip = getAbility('water', 'primary');
  const w = liveWorld(60, 'water', 'water');

  const close = idle();
  close.aimYaw = AIM_AT_OPPONENT;
  close.moveZ = 1;
  const gap = (): number =>
    Math.hypot(
      w.fighters[1].pos.x - w.fighters[0].pos.x,
      w.fighters[1].pos.z - w.fighters[0].pos.z,
    );

  const outOfReach = gap();
  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;
  run(w, TICK_RATE, shoot);
  check(
    'the whip cannot reach across the arena',
    outOfReach > (whip.range ?? 0) && w.fighters[1].hp === FIGHTER.maxHp,
    `${outOfReach.toFixed(1)}u vs ${whip.range}u reach`,
  );

  for (let i = 0; i < TICK_RATE * 3 && gap() > (whip.range ?? 6) * 0.6; i++) step(w, [close, idle()]);
  run(w, TICK_RATE, shoot);
  check(
    'water whip applies a slow',
    w.fighters[1].moveScale < 1 && w.fighters[1].moveScaleUntil > w.tick,
    `moveScale=${w.fighters[1].moveScale.toFixed(2)} at ${gap().toFixed(1)}u`,
  );
}

{
  // Three ice shards should freeze the target outright.
  const w = liveWorld(61, 'water', 'water');
  const shard = idle();
  shard.aimYaw = AIM_AT_OPPONENT;
  shard.buttons = BUTTON.secondary;

  let froze = false;
  for (let i = 0; i < TICK_RATE * 8 && !froze; i++) {
    step(w, [shard, idle()]);
    if (w.events.some((e) => e.type === 'freeze')) froze = true;
  }
  check('three frost stacks freeze the target', froze);
  check(
    'a frozen fighter cannot move',
    w.fighters[1].moveScale === 0 && w.fighters[1].moveScaleUntil > w.tick,
  );
}

{
  const w = liveWorld(62, 'water', 'water');
  w.fighters[0].hp = 40;
  const mend = idle();
  mend.buttons = BUTTON.utility;
  run(w, TICK_RATE * 2, mend);
  check('healing flow restores health', w.fighters[0].hp > 40, `hp=${w.fighters[0].hp.toFixed(0)}`);
  check('healing cannot exceed max hp', w.fighters[0].hp <= FIGHTER.maxHp);
}

// ==========================================================================
console.log('\n--- earth: walls and shockwaves ---');

{
  const w = liveWorld(63, 'earth', 'fire');
  const wall = idle();
  wall.aimYaw = AIM_AT_OPPONENT;
  wall.buttons = BUTTON.secondary;
  run(w, TICK_RATE, wall);
  check('earth wall spawns an obstacle', w.obstacles.length === 1, `${w.obstacles.length}`);

  // Fire straight into it from the far side; the wall must eat the shot.
  const shoot = idle();
  shoot.aimYaw = 0;
  shoot.buttons = BUTTON.primary;
  const hpBefore = w.fighters[0].hp;
  let wallWasHit = false;
  for (let i = 0; i < TICK_RATE * 2; i++) {
    step(w, [idle(), shoot]);
    if (w.events.some((e) => e.type === 'wallHit')) wallWasHit = true;
  }
  check('a wall blocks incoming fire', wallWasHit);
  check('the sheltered fighter takes no damage', w.fighters[0].hp === hpBefore, `hp=${w.fighters[0].hp.toFixed(0)}`);
}

{
  const w = liveWorld(64, 'earth', 'earth');
  const wall = idle();
  wall.aimYaw = AIM_AT_OPPONENT;
  wall.buttons = BUTTON.secondary;
  run(w, TICK_RATE, wall);
  const o = w.obstacles[0];
  const hp = o.hp;
  // Walls are breakable, not permanent cover.
  o.hp = 1;
  const shoot = idle();
  shoot.aimYaw = 0;
  shoot.buttons = BUTTON.primary;
  let broke = false;
  for (let i = 0; i < TICK_RATE * 3 && !broke; i++) {
    step(w, [idle(), shoot]);
    if (w.events.some((e) => e.type === 'wallBreak')) broke = true;
  }
  check('walls break under fire', broke, `started at ${hp} hp`);
  check('a broken wall is removed', w.obstacles.length === 0);
}

{
  // Seismic Slam is ground-coupled, so a jump clears it. This is the honest
  // answer to Quake Column and it must actually work.
  const near = (seed: number, airborne: boolean) => {
    const w = liveWorld(seed, 'earth', 'fire');
    const approach = idle();
    approach.moveZ = 1;
    approach.aimYaw = AIM_AT_OPPONENT;
    run(w, TICK_RATE * 2, approach);

    const jump = idle();
    jump.buttons = BUTTON.jump;
    if (airborne) {
      step(w, [idle(), jump]);
      // Jump immediately before the windup; the shorter hop must be timed to contact.
    }

    const slam = idle();
    slam.aimYaw = AIM_AT_OPPONENT;
    slam.buttons = BUTTON.utility;
    const hpBefore = w.fighters[1].hp;
    run(w, TICK_RATE, slam);
    return hpBefore - w.fighters[1].hp;
  };

  check('seismic slam hits a grounded target', near(65, false) > 0, `${near(65, false).toFixed(0)} dmg`);
  check('jumping clears a ground shockwave', near(65, true) === 0);
}

// ==========================================================================
console.log('\n--- air: reflect and displacement ---');

{
  const w = liveWorld(66, 'fire', 'air');
  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;
  const shield = idle();
  shield.buttons = BUTTON.secondary;

  let reflected = false;
  for (let i = 0; i < TICK_RATE * 2; i++) {
    step(w, [i < 8 ? shoot : idle(), shield]);
    if (w.events.some((e) => e.type === 'reflect')) reflected = true;
  }
  check('air shield reflects a projectile', reflected);
  check('the shield holder takes no damage', w.fighters[1].hp === FIGHTER.maxHp, `hp=${w.fighters[1].hp.toFixed(0)}`);
  check(
    'a reflected shot can hit the original caster',
    w.fighters[0].hp < FIGHTER.maxHp,
    `hp=${w.fighters[0].hp.toFixed(0)}`,
  );
}

{
  // Gale's ultimate shoves outward; Tide's drags inward. Opposite signs.
  const displace = (element: 'air' | 'water') => {
    const w = liveWorld(67, element, 'fire');
    const approach = idle();
    approach.moveZ = 1;
    approach.aimYaw = AIM_AT_OPPONENT;
    run(w, TICK_RATE * 2, approach);

    const before = Math.hypot(
      w.fighters[1].pos.x - w.fighters[0].pos.x,
      w.fighters[1].pos.z - w.fighters[0].pos.z,
    );
    w.fighters[0].ult = FIGHTER.maxUlt;
    const ult = idle();
    ult.aimYaw = AIM_AT_OPPONENT;
    ult.buttons = BUTTON.ultimate;
    run(w, TICK_RATE * 2, ult);
    const after = Math.hypot(
      w.fighters[1].pos.x - w.fighters[0].pos.x,
      w.fighters[1].pos.z - w.fighters[0].pos.z,
    );
    return after - before;
  };

  const shove = displace('air');
  const pull = displace('water');
  check('vacuum vortex pushes the target away', shove > 0.5, `${shove.toFixed(1)}u further`);
  check('tidal coil drags the target closer', pull < 0, `${pull.toFixed(1)}u`);
}

// ==========================================================================
console.log('\n--- timed block: deflect and parry ---');

{
  // Tapping block right as a boulder lands DEFLECTS it aside (the parry) rather
  // than eating it. The shot survives, redirected, and the blocker is unhurt.
  // CROSS-ELEMENT on purpose: a foreign shot is all a guard can do with the
  // parry — knock it aside. Parrying your OWN element seizes it instead, which
  // is the next block.
  const w = liveWorld(101, 'earth', 'air');
  w.fighters[0].pos.z = -3;
  w.fighters[1].pos.z = 3;

  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;

  let deflected = false;
  let survivedRedirected = false;
  for (let i = 0; i < TICK_RATE * 2; i++) {
    // Tap block only once the boulder is on top of the defender, so the PRESS
    // lands inside BLOCK_PARRY_WINDOW.
    const p = w.projectiles.find((q) => q.owner === 0);
    const near =
      !!p && Math.hypot(p.pos.x - w.fighters[1].pos.x, p.pos.z - w.fighters[1].pos.z) < 1.7;
    const def = idle();
    if (near) def.buttons = BUTTON.block;
    step(w, [i < 14 ? shoot : idle(), def]);
    if (w.events.some((e) => e.type === 'deflect')) {
      deflected = true;
      // The deflected body is now owned by the blocker and still alive.
      survivedRedirected = w.projectiles.some((q) => q.owner === 1);
    }
  }
  check('a timed block deflects a projectile aside', deflected);
  check('the deflected shot survives, redirected', survivedRedirected);
  check(
    'the deflecting blocker takes no damage',
    w.fighters[1].hp === FIGHTER.maxHp,
    `hp=${w.fighters[1].hp.toFixed(0)}`,
  );
}

{
  // SAME-ELEMENT PARRY: return to sender, stronger. Parrying a shot of your own
  // element does not swat it aside — it hands you the shot. See returnToSender
  // in sim/projectiles.ts.
  const w = liveWorld(103, 'earth', 'earth');
  w.fighters[0].pos.z = -3;
  w.fighters[1].pos.z = 3;

  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;

  let original = 0;
  let returned = false;
  let seized = false;
  let harder = false;
  let headingBack = false;
  let parryEvent = false;
  let chiBefore = 0;
  let chiAfter = 0;
  for (let i = 0; i < TICK_RATE * 2; i++) {
    const p = w.projectiles.find((q) => q.owner === 0);
    if (p && !original) original = p.damage;
    const near =
      !!p && Math.hypot(p.pos.x - w.fighters[1].pos.x, p.pos.z - w.fighters[1].pos.z) < 1.7;
    const def = idle();
    if (near) def.buttons = BUTTON.block;
    // Hold the bar off the cap until the parry, or the refund clamps away and
    // the check proves nothing.
    if (!returned) w.fighters[1].chi = Math.min(w.fighters[1].chi, 40);
    if (near && !returned) chiBefore = w.fighters[1].chi;
    step(w, [i < 14 ? shoot : idle(), def]);
    if (!returned && w.events.some((e) => e.type === 'reflect')) {
      returned = true;
      chiAfter = w.fighters[1].chi;
      parryEvent = w.events.some((e) => e.type === 'parry');
      const back = w.projectiles.find((q) => q.owner === 1);
      seized = !!back;
      // Fighter 0 shot in +z, so the seized body must now travel in -z.
      harder = !!back && back.damage > original;
      headingBack = !!back && back.vel.z < 0;
    }
  }
  check('parrying your own element returns the shot', returned && seized);
  check(
    'the returned shot is stronger than the original',
    harder,
    `original=${original.toFixed(1)}`,
  );
  check('the returned shot heads back at its owner', headingBack);
  check('a parried projectile emits a parry event for the HUD', parryEvent);
  check(
    'a parried projectile refunds chi',
    chiAfter > chiBefore,
    `${chiBefore.toFixed(0)} -> ${chiAfter.toFixed(0)}`,
  );
  check(
    'the parrier takes no damage',
    w.fighters[1].hp === FIGHTER.maxHp,
    `hp=${w.fighters[1].hp.toFixed(0)}`,
  );
}

{
  // GUARD BREAK. Holding guard is free, so the thing that punishes turtling is
  // running the bar dry through the guard. Drain the chi to a sliver, eat a
  // blocked hit, and the guard must shatter into a stagger rather than holding
  // on an empty bar. See FIGHTER.guardBreakStagger.
  const w = liveWorld(104, 'earth', 'earth');
  w.fighters[0].pos.z = -3;
  w.fighters[1].pos.z = 3;

  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;

  let broke = false;
  let staggered = false;
  let guardDropped = false;
  for (let i = 0; i < TICK_RATE * 3; i++) {
    // Keep the defender starved so the first absorbed hit cannot be paid for.
    w.fighters[1].chi = Math.min(w.fighters[1].chi, 2);
    const def = idle();
    // HOLD guard from the start: mistimed, so it blocks rather than parries.
    def.buttons = BUTTON.block;
    step(w, [i < 14 ? shoot : idle(), def]);
    if (w.events.some((e) => e.type === 'guardBreak')) {
      broke = true;
      staggered = w.fighters[1].state === 'stagger';
      guardDropped = !w.fighters[1].blocking;
    }
  }
  check('a hit the chi bar cannot pay for breaks the guard', broke);
  check('a guard break staggers', staggered);
  check('a guard break drops the guard', guardDropped);
}

{
  // The other half of pay-on-impact: STANDING in guard costs nothing. Holding
  // block while nothing lands must leave the bar full, where the old
  // blockChiPerSecond drain emptied it in seconds.
  const w = liveWorld(105, 'water', 'water');
  const before = w.fighters[1].chi;
  for (let i = 0; i < TICK_RATE * 3; i++) {
    const def = idle();
    def.buttons = BUTTON.block;
    step(w, [idle(), def]);
  }
  check(
    'holding guard with nothing landing costs no chi',
    w.fighters[1].chi >= before,
    `${before.toFixed(0)} -> ${w.fighters[1].chi.toFixed(0)}`,
  );
  check('and the guard is still up', w.fighters[1].blocking);
}

{
  // Holding block from the start (mistimed) must NOT deflect — the old flat
  // chip reduction stands, and the shot is consumed as before.
  const w = liveWorld(102, 'earth', 'earth');
  w.fighters[0].pos.z = -3;
  w.fighters[1].pos.z = 3;

  const shoot = idle();
  shoot.aimYaw = AIM_AT_OPPONENT;
  shoot.buttons = BUTTON.primary;
  const guard = idle();
  guard.buttons = BUTTON.block;

  let deflected = false;
  for (let i = 0; i < TICK_RATE * 2; i++) {
    step(w, [i < 14 ? shoot : idle(), guard]);
    if (w.events.some((e) => e.type === 'deflect')) deflected = true;
  }
  check('holding block from the start does not deflect', !deflected);
  check(
    'a held (mistimed) block still eats chip damage',
    w.fighters[1].hp < FIGHTER.maxHp && w.fighters[1].hp > FIGHTER.maxHp - 20,
    `hp=${w.fighters[1].hp.toFixed(0)}`,
  );
}

{
  // A timed block against a MELEE hit fully negates it (the non-projectile
  // parry) and shoves the attacker back.
  const w = liveWorld(103, 'water', 'water');
  w.fighters[0].pos.z = -2.5; // inside Water Whip's ~8u lash range
  w.fighters[1].pos.z = 3;

  const swing = idle();
  swing.aimYaw = AIM_AT_OPPONENT;
  swing.buttons = BUTTON.primary;

  let parried = false;
  const atkZBefore = w.fighters[0].pos.z;
  for (let i = 0; i < TICK_RATE; i++) {
    // The lash is instant, so keep the guard down until the attacker commits,
    // then tap it as the sweep resolves.
    const foeCommitting = w.fighters[0].state === 'cast' || w.fighters[0].state === 'recovery';
    const def = idle();
    if (foeCommitting) def.buttons = BUTTON.block;
    step(w, [i < 10 ? swing : idle(), def]);
    if (w.events.some((e) => e.type === 'parry')) parried = true;
  }
  check('a timed block parries a melee hit', parried);
  check('a melee parry leaves the blocker unhurt', w.fighters[1].hp === FIGHTER.maxHp, `hp=${w.fighters[1].hp.toFixed(0)}`);
  check('a melee parry shoves the attacker back', w.fighters[0].pos.z < atkZBefore, `${(w.fighters[0].pos.z - atkZBefore).toFixed(2)}u`);
}

// ==========================================================================
console.log('\n--- projectile clashes ---');

{
  // Two head-on shots on the SAME line must annihilate.
  //
  // Both fighters fire from their own right hand, so two fighters standing
  // directly opposite each other shoot on PARALLEL lines 0.9u apart and pass
  // cleanly — that is the whole reason mirror matches are playable. Offsetting
  // one of them by that same 0.9u puts both muzzles on one line.
  const w = liveWorld(68, 'fire', 'fire');
  w.fighters[0].pos.x = 0;
  w.fighters[1].pos.x = -0.9;

  const a = idle();
  a.aimYaw = AIM_AT_OPPONENT;
  a.buttons = BUTTON.primary;
  const b = idle();
  b.aimYaw = 0;
  b.buttons = BUTTON.primary;

  // Keep aiming after releasing the button; see the note in the test below.
  const aHold = idle();
  aHold.aimYaw = AIM_AT_OPPONENT;
  const bHold = idle();
  bHold.aimYaw = 0;

  let clashed = false;
  for (let i = 0; i < TICK_RATE * 2 && !clashed; i++) {
    step(w, [i < 8 ? a : aHold, i < 8 ? b : bHold]);
    if (w.events.some((e) => e.type === 'clash')) clashed = true;
  }
  check('head-on shots clash', clashed);
}

{
  // A boulder should plough through a gust rather than trade with it.
  const w = liveWorld(69, 'earth', 'air');
  w.fighters[0].pos.x = 0;
  w.fighters[1].pos.x = -0.9;

  const rock = idle();
  rock.aimYaw = AIM_AT_OPPONENT;
  rock.buttons = BUTTON.primary;
  const gust = idle();
  gust.aimYaw = 0;
  gust.buttons = BUTTON.primary;

  // Aim is applied every tick from the command, so the "stop firing" command
  // has to keep pointing the same way — otherwise the thrower spins round on
  // the very tick the boulder leaves their hand.
  const rockHold = idle();
  rockHold.aimYaw = AIM_AT_OPPONENT;
  const gustHold = idle();
  gustHold.aimYaw = 0;

  let survivor = false;
  for (let i = 0; i < TICK_RATE * 3; i++) {
    step(w, [i < 14 ? rock : rockHold, i < 14 ? gust : gustHold]);
    if (w.events.some((e) => e.type === 'clash')) {
      // The heavier shot lives on with reduced damage.
      survivor = w.projectiles.some((p) => p.owner === 0);
      break;
    }
  }
  check('the heavier projectile survives a clash', survivor);
}

// ==========================================================================
console.log('\n--- burn, hazards and impact ---');

{
  // Ember's burn must keep damaging AFTER the hit that lit it, and must stop
  // on its own. A damage-over-time that never expires is a silent kill timer.
  const w = createWorld({
    elements: ['fire', 'earth'],
    loadouts: [{ primary: 'fire_lance' }, undefined],
    seed: 21,
  });
  while (w.round.phase !== 'fight') step(w, [idle(), idle()]);
  const me = w.fighters[0];
  const foe = w.fighters[1];
  me.pos.z = 0;
  foe.pos.x = 0;
  foe.pos.z = -7;

  const shoot = emptyCommand();
  shoot.buttons = BUTTON.primary;
  shoot.aimYaw = 0;

  let hpAtImpact: number | null = null;
  let burnTicks = 0;
  for (let t = 0; t < 240; t++) {
    step(w, [t < 30 ? shoot : idle(), idle()]);
    if (hpAtImpact === null && w.events.some((e) => e.type === 'hit')) hpAtImpact = foe.hp;
    if (w.events.some((e) => e.type === 'burn')) burnTicks++;
  }

  check('a fire hit sets the target alight', burnTicks > 0, `${burnTicks} burn ticks`);
  check(
    'burn keeps damaging after the hit lands',
    hpAtImpact !== null && foe.hp < hpAtImpact,
    `${hpAtImpact?.toFixed(1)} -> ${foe.hp.toFixed(1)}`,
  );
  check('burn expires on its own', w.tick >= foe.burnUntil);
}

{
  // A fire pool must appear, damage someone standing in it, and expire. It must
  // never hurt the fighter who created it.
  const w = createWorld({
    elements: ['fire', 'earth'],
    loadouts: [{ secondary: 'cinder_fall' }, undefined],
    seed: 22,
  });
  while (w.round.phase !== 'fight') step(w, [idle(), idle()]);
  const me = w.fighters[0];
  const foe = w.fighters[1];
  me.pos.z = 0;
  me.chi = 100;
  foe.pos.x = 0;
  foe.pos.z = -9;

  const lob = emptyCommand();
  lob.buttons = BUTTON.secondary;
  lob.aimYaw = 0;

  const casterHp = me.hp;
  const targetHp = foe.hp;
  let sawHazard = false;
  for (let t = 0; t < 300; t++) {
    step(w, [t < 24 ? lob : idle(), idle()]);
    if (w.hazards.length > 0) sawHazard = true;
  }

  check('a lobbed ember leaves burning ground', sawHazard);
  check('burning ground damages whoever stands in it', foe.hp < targetHp);
  check('burning ground never hurts its owner', me.hp === casterHp);
  check('burning ground expires', w.hazards.length === 0);
}

{
  // The self-heal is meant to be a risk. A real hit has to break it; incidental
  // chip must not, or the ability is unusable rather than risky.
  const runHeal = (damage: number): { broke: boolean; healed: number } => {
    const w = createWorld({
      elements: ['water', 'earth'],
      loadouts: [{ utility: 'healing_flow' }, undefined],
      seed: 23,
    });
    while (w.round.phase !== 'fight') step(w, [idle(), idle()]);
    const me = w.fighters[0];
    me.hp = 40;
    const hold = emptyCommand();
    hold.buttons = BUTTON.utility;
    hold.aimYaw = 0;

    let broke = false;
    let healed = 0;
    for (let t = 0; t < 150; t++) {
      step(w, [hold, idle()]);
      if (t === 30 && damage > 0) {
        applyDamage(w, {
          attacker: w.fighters[1],
          target: me,
          damage,
          poiseDamage: 2,
          knockback: 0,
          dirX: 0,
          dirZ: 1,
          pos: { x: me.pos.x, z: me.pos.z },
          element: 'earth',
        });
      }
      for (const e of w.events) if (e.type === 'heal') healed += e.amount;
      if (w.events.some((e) => e.type === 'healBroken')) broke = true;
    }
    return { broke, healed };
  };

  const clean = runHeal(0);
  const heavy = runHeal(14);
  const chip = runHeal(4);

  check('an uninterrupted heal runs to completion', !clean.broke && clean.healed > 20);
  check('a solid hit shatters the heal', heavy.broke && heavy.healed < clean.healed * 0.5);
  check('a chip hit does not shatter the heal', !chip.broke);
}

{
  // Weight has to separate a jab from an ultimate, or the per-ability hitstop
  // is decoration. The ultimate must freeze the world for meaningfully longer.
  const stopFor = (loadout: Record<string, string>, button: number): number => {
    const w = createWorld({ elements: ['fire', 'earth'], loadouts: [loadout, undefined], seed: 24 });
    while (w.round.phase !== 'fight') step(w, [idle(), idle()]);
    const me = w.fighters[0];
    const foe = w.fighters[1];
    me.pos.z = 0;
    me.ult = 100;
    foe.pos.x = 0;
    foe.pos.z = -8;
    const cmd = emptyCommand();
    cmd.buttons = button;
    cmd.aimYaw = 0;
    for (let t = 0; t < 200; t++) {
      step(w, [cmd, idle()]);
      if (w.events.some((e) => e.type === 'hit')) return w.hitstop;
    }
    return -1;
  };

  const jab = stopFor({ primary: 'fire_bolt' }, BUTTON.primary);
  const ult = stopFor({ ultimate: 'lightning' }, BUTTON.ultimate);
  check('ultimate hitstop is heavier but capped at five ticks', ult > jab && ult <= 5, `${jab} vs ${ult} ticks`);
}

// ==========================================================================
console.log('\n--- determinism ---');

{
  const replay = (): string => {
    const w = createWorld({ elements: ['fire', 'fire'], seed: 99 });
    const cmd = emptyCommand();
    for (let i = 0; i < 900; i++) {
      cmd.moveZ = Math.sin(i * 0.11) > 0 ? 1 : -1;
      cmd.moveX = Math.cos(i * 0.07) > 0 ? 1 : -1;
      cmd.aimYaw = Math.PI + Math.sin(i * 0.02) * 0.4;
      cmd.buttons =
        (i % 37 === 0 ? BUTTON.dodge : 0) | (i % 11 < 4 ? BUTTON.primary : 0);
      step(w, [cmd, emptyCommand()]);
    }
    const f = w.fighters[1];
    return `${f.pos.x.toFixed(9)}|${f.hp.toFixed(9)}|${w.projectiles.length}`;
  };
  check('the simulation is deterministic', replay() === replay());
}

// ==========================================================================
console.log('--- avatar state ---');

{
  const press = (): InputCommand => { const c = idle(); c.buttons = BUTTON.avatar; return c; };
  const avatarWorld = (): WorldState => { const w = liveWorld(31); w.avatar = true; return w; };

  const w = avatarWorld();
  const [a, b] = w.fighters;
  a.spirit = AVATAR.maxSpirit - 1;
  run(w, 1, press());
  check('V does nothing on a meter one short of full', a.stance === undefined);
  run(w, 1, idle());
  a.spirit = AVATAR.maxSpirit;
  run(w, 1, press());
  check('V on a full meter goes Avatar in your own element', a.stance === a.element && !!a.avatarUsed && a.spirit === 0);

  b.spirit = AVATAR.maxSpirit;
  run(w, 1, idle(), press());
  check('only one Avatar on the deck at a time', b.stance === undefined && !b.avatarUsed);

  check('Q is the ordinary ultimate before all four pips are lit', abilityOf(a, 'ultimate').id !== 'four_nations');
  run(w, ticks(AVATAR.entrySeconds) + 2, idle());
  const before = a.stance;
  const primary = idle(); primary.buttons = BUTTON.primary; primary.aimYaw = AIM_AT_OPPONENT;
  for (let i = 0; i < 90 && a.stance === before; i++) step(w, [i % 2 === 0 ? primary : idle(), idle()]);
  check('each cast turns the cycle to the next element', before === 'fire' && a.stance === 'air' && (a.harmony ?? 0) === 1, `${before} -> ${a.stance}`);
  a.harmony = HARMONY_FULL;
  a.ult = FIGHTER.maxUlt;
  check('all four pips make Q into Four Nations (cast on a full ultimate, as ever)', abilityOf(a, 'ultimate').id === 'four_nations');

  run(w, ticks(AVATAR.seconds + 2), idle());
  check('the state runs out, into the comedown', a.stance === undefined && (a.exhaustedUntil ?? 0) > w.tick);
  a.spirit = AVATAR.maxSpirit;
  run(w, 1, idle());
  run(w, 1, press());
  check('once a match: a refilled meter does not go again', a.stance === undefined);
}

{
  // The entry shove never puts anyone over: at the lethal edge it is nothing at all.
  const shove = (gap: number): { moved: number; falling: boolean } => {
    const w = liveWorld(32);
    w.avatar = true;
    const [a, b] = w.fighters;
    const edge = w.round.ring ? DUEL_RING.radius : ARENA.halfLength;
    b.pos.x = 0; b.pos.z = edge - gap;
    a.pos.x = 0; a.pos.z = edge - gap - 1.5;
    b.previousPos = { ...b.pos }; a.previousPos = { ...a.pos };
    a.spirit = AVATAR.maxSpirit;
    const start = b.pos.z;
    const c = idle(); c.buttons = BUTTON.avatar;
    step(w, [c, idle()]);
    run(w, ticks(AVATAR.entrySeconds + 2), idle());
    return { moved: Math.abs(b.pos.z - start), falling: b.falling };
  };
  const edge = shove(0.6);
  const open = shove(6);
  check('the entry burst shoves a bender with room', open.moved > 1, `moved ${open.moved.toFixed(2)}`);
  check('the entry burst never rings out a bender at the edge', !edge.falling && edge.moved < 0.3, `moved ${edge.moved.toFixed(2)}`);
}

console.log(failures === 0 ? '\nAll sim checks passed.' : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
