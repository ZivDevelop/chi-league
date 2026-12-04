/**
 * Team combos, headless: Tide's Frost Line freezes a foe, Tide calls it, and
 * an Ember teammate's bolt sets off Steam Burst for exactly the table's
 * multiplier. The same bolt with no call pays nothing extra. Once the ice is
 * gone the foe cannot be frozen again until lock immunity runs out, and a hard
 * hit on the holding caster breaks the freeze.
 *
 *   npx tsx tools/combo-check.ts
 */
import { REACTIONS, COMBO } from '../src/data/combos';
import { BUTTON, emptyCommand, type InputCommand } from '../src/input/command';
import { applyDamage } from '../src/sim/combat';
import { markOf } from '../src/sim/marks';
import { TICK_RATE, type SimEvent, type WorldState } from '../src/sim/types';
import { dirToYaw } from '../src/sim/vec';
import { createLeagueWorld, step } from '../src/sim/world';
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';

let failed = 0;
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed += 1;
};

const WATER = 0, FIRE = 1, FOE = 2;

const setUp = (): WorldState => {
  const w = createLeagueWorld({
    seed: 11,
    teams: [
      [{ element: 'water', loadout: { utility: 'frost_line' } }, { element: 'fire', loadout: { primary: 'fire_bolt' } }],
      [{ element: 'earth' }],
    ],
  });
  w.round.phase = 'fight';
  w.round.clock = TICK_RATE * 60;
  const place = (i: number, x: number, z: number) => { const f = w.fighters[i]; f.pos = { x, z }; f.previousPos = { x, z }; };
  place(WATER, 0, -6);
  place(FIRE, 3, -6);
  place(FOE, 0, 6);
  return w;
};

const aimAt = (w: WorldState, from: number, to: number): number => {
  const a = w.fighters[from], b = w.fighters[to];
  return dirToYaw({ x: b.pos.x - a.pos.x, z: b.pos.z - a.pos.z });
};

/** Runs `n` ticks; `press(tick)` gives each seat's buttons. Returns every event seen. */
const run = (w: WorldState, n: number, press: (i: number, k: number) => number): SimEvent[] => {
  const seen: SimEvent[] = [];
  for (let k = 0; k < n; k++) {
    const inputs: InputCommand[] = w.fighters.map((_, i) => {
      const c = emptyCommand();
      c.aimYaw = i === FOE ? 0 : aimAt(w, i, FOE);
      c.buttons = press(i, k);
      return c;
    });
    step(w, inputs);
    seen.push(...w.events);
  }
  return seen;
};

const freeze = (w: WorldState): SimEvent[] => run(w, 70, (i, k) => (i === WATER && k < 2 ? BUTTON.utility : 0));

/** One scenario: freeze, optionally call, then the fire teammate throws one bolt. */
const scenario = (call: boolean) => {
  const w = setUp();
  const events = freeze(w);
  const foe = w.fighters[FOE];
  const frozen = markOf(foe, 'frozen');
  const callEvents = call ? run(w, 2, (i, k) => (i === WATER && k === 0 ? BUTTON.call : 0)) : run(w, 2, () => 0);
  const shot = run(w, 50, (i, k) => (i === FIRE && k < 2 ? BUTTON.primary : 0));
  const hit = shot.find((e): e is Extract<SimEvent, { type: 'hit' }> => e.type === 'hit' && e.target === FOE && e.by === FIRE);
  const combo = shot.find((e): e is Extract<SimEvent, { type: 'combo' }> => e.type === 'combo');
  return { w, events, frozen, callEvents, hit, combo };
};

// --- the setup ---------------------------------------------------------------
const plain = scenario(false);
check(!!plain.frozen && plain.frozen.lock && plain.frozen.byId === WATER, 'Frost Line leaves a frozen lock owned by the caster');
check(plain.events.some((e) => e.type === 'mark' && e.fighter === FOE && e.kind === 'frozen' && !e.ended), 'a mark event is emitted');
check(!!plain.hit, 'the uncalled bolt lands on the frozen foe');
check(!plain.combo, 'an uncalled mark pays no combo');

// --- the call and the payoff ---------------------------------------------------
const called = scenario(true);
check(called.callEvents.some((e) => e.type === 'comboCall' && e.fighter === WATER && e.target === FOE), 'Call Combo opens a window on the frozen foe');
check(called.w.fighters[WATER].chi < plain.w.fighters[WATER].chi, 'the call costs chi');
check(called.combo?.reaction === 'steamBurst', `the fire teammate sets off Steam Burst (got ${called.combo?.reaction})`);
check(called.combo?.mult === REACTIONS.steamBurst.mult, `Steam Burst reports ×${REACTIONS.steamBurst.mult}`);
const ratio = called.hit && plain.hit ? called.hit.damage / plain.hit.damage : 0;
check(Math.abs(ratio - REACTIONS.steamBurst.mult) < 1e-6, `the bolt hits ${ratio.toFixed(3)}× harder than uncalled (want ${REACTIONS.steamBurst.mult})`);
const foe = called.w.fighters[FOE];
check(!markOf(foe, 'frozen'), 'Steam Burst ends the freeze');
check(foe.state !== 'stagger' || foe.stateUntil <= called.w.tick + 30, 'the foe is free to act again');
check(called.w.fighters[WATER].holdTarget === -1, 'the caster is released from the hold');

// --- no chain-lock -------------------------------------------------------------
{
  const w = called.w;
  const water = w.fighters[WATER];
  water.cooldowns = {}; water.chi = 100;
  check(w.tick < foe.lockImmuneUntil, `lock immunity is up (${((foe.lockImmuneUntil - w.tick) / TICK_RATE).toFixed(1)} s left)`);
  freeze(w);
  check(!markOf(foe, 'frozen'), 'a second Frost Line inside the immunity window does not freeze');
  run(w, Math.ceil(COMBO.lockImmunity * TICK_RATE), () => 0);
  water.cooldowns = {}; water.chi = 100;
  freeze(w);
  check(!!markOf(foe, 'frozen'), 'once immunity runs out the freeze lands again');
  // A hard hit on the holding caster breaks the ice.
  applyDamage(w, { attacker: foe, target: water, damage: 20, poiseDamage: 10, knockback: 2, dirX: 0, dirZ: -1, pos: { ...water.pos }, element: 'earth' });
  check(!markOf(foe, 'frozen') && water.holdTarget === -1, 'a hard hit on the caster breaks the freeze');
}

// --- bots play it ------------------------------------------------------------
// Full bot 3v3s: setups go out, calls get made, teammates cash them in.
{
  const MATCHES = Number(process.argv[2] ?? 6);
  let calls = 0, combos = 0, marks = 0;
  const reactions: Record<string, number> = {};
  for (let m = 0; m < MATCHES; m++) {
    const seed = 700 + m;
    const rng = createRng(seed);
    const used = new Set<string>();
    const mk = (s: number) => { const g = createRng(s); return [0, 1, 2].map((i) => makeBender(g, `b${s}-${i}`, { base: 70, spread: 6 })); };
    const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: mk(seed * 5) }, away: { team: makeTeam(rng, 'a', used), lineup: mk(seed * 5 + 1) }, seed });
    for (let t = 0; t < TICK_RATE * 60 * 12 && !match.done; t++) {
      match.tick();
      for (const e of match.world.events) {
        if (e.type === 'mark' && !e.ended) marks++;
        if (e.type === 'comboCall') calls++;
        if (e.type === 'combo') { combos++; reactions[e.reaction] = (reactions[e.reaction] ?? 0) + 1; }
      }
    }
  }
  console.log(`bots over ${MATCHES} matches: ${marks} marks, ${calls} calls, ${combos} combos`, reactions);
  check(calls > 0 && combos > 0, 'bots call combos and cash them in');
}

if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('OK');
