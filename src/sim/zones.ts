/**
 * PRO-BENDING ZONES.
 *
 * Each team owns one half of the deck, split into three zones from the centre
 * line back to the drop. A bender may stand in their current zone or anywhere
 * behind it, never in front of it: get knocked across a zone line and you are
 * confined to the deeper zone for the rest of the round. Past zone three is the
 * drop, which is the existing ring-out.
 *
 * Nobody crosses the centre line. That is what turns knockback from "damage
 * with extra steps" into the whole game: every shove costs the victim ground
 * they will not get back this round.
 */
import { ARENA, DUEL_RING, FIGHTER, MATCH } from '@/data/arena';
import { heal } from './combat';
import { resetForRound } from './fighter';
import { ringOut } from './rounds';
import { rollModifier, setUpVenue, tractionFor, updateModifier } from './modifiers';
import { BUTTON, type InputCommand } from '@/input/command';
import { consume, requested } from './input-buffer';
import type { Fighter, WorldState } from './types';
import { ticks } from './types';

export const ZONES = 3;
export const ZONE_DEPTH = ARENA.halfLength / ZONES;
/** How far the two inner zone lines bow back toward the drop at the middle of the deck. */
export const ZONE_BOW = 1.1;

/**
 * Depth from the centre line of zone line k at x: 0 is the centre line, 3 the
 * drop (both straight); lines 1 and 2 are arcs, deepest at the middle of the
 * deck and meeting their straight position at the rails.
 */
export const zoneLine = (k: number, x: number): number => {
  if (k <= 0) return 0;
  if (k >= ZONES) return ARENA.halfLength;
  const u = Math.min(1, Math.abs(x) / ARENA.halfWidth);
  return k * ZONE_DEPTH + ZONE_BOW * (1 - u * u);
};

export const LEAGUE_MATCH = {
  /** First to four: up to seven rounds. */
  roundsToWin: 4,
  roundSeconds: 60,
} as const;

/**
 * CLUTCH. When both sides are down to one standing bender the round becomes a
 * one-on-one: the deck turns into a ring centred on the middle that closes in
 * over `shrinkSeconds`, the zones stop mattering, both survivors are patched
 * up to at least `healTo` of their health and keep their whole kit. First
 * knockout or ring-out takes the round.
 */
export const CLUTCH = {
  shrinkSeconds: 20,
  /** Where the ring stops closing. Tight enough that someone has to give. */
  endRadius: 4.5,
  /** Never starts tighter than the old duel platform. */
  minRadius: DUEL_RING.radius,
  healTo: 0.5,
  /** The clock is topped up so the ring can finish closing. */
  minClockSeconds: 26,
} as const;

/** The clutch ring's radius right now, or 0 when there is no ring. */
export const clutchRadius = (world: WorldState): number => {
  const c = world.round.clutchRing;
  if (!c) return 0;
  const u = Math.min(1, Math.max(0, (world.tick - c.start) / ticks(CLUTCH.shrinkSeconds)));
  const s = u * u * (3 - 2 * u);
  return c.from + (CLUTCH.endRadius - c.from) * s;
};

/**
 * SUDDEN DEATH. A round that runs out of clock with the sides level on
 * benders and within a zone of each other on ground is not settled on the
 * judges' cards: it goes to overtime, and the next team to take ground (a zone
 * push or a knockout) wins it. Everything hits harder as overtime runs on (see
 * league/match.ts); if nobody breaks it, health decides as before.
 */
export const OVERTIME = { enabled: true, seconds: 20, territoryGap: 1 };

/** Is the round close enough at the bell to go to sudden death? */
export const closeAtBell = (world: WorldState): boolean => {
  if (!OVERTIME.enabled || world.round.clutchRing) return false;
  if (standing(world, 0) !== standing(world, 1)) return false;
  return Math.abs(territory(world, 0) - territory(world, 1)) <= OVERTIME.territoryGap;
};

/** 0..1 through overtime, 0 when there is none. */
export const overtimeProgress = (world: WorldState): number =>
  world.round.overtime ? 1 - world.round.clock / ticks(OVERTIME.seconds) : 0;

/**
/** +1 for the team that lives on +Z, -1 for the team on -Z. */
export const sideOf = (f: Fighter): number => ((f.team ?? 0) === 0 ? -1 : 1);

/**
 * Back In It: a fallen bender climbs out of the pool onto their own back
 * line, shaken but standing. They come back in the last zone, so their side
 * gives up the ground they lost, but the numbers are even again.
 */
export const reviveFighter = (world: WorldState, f: Fighter, by: number, hp: number): void => {
  const side = sideOf(f);
  f.pos.x = f.spawnX ?? 0;
  f.pos.z = side * ARENA.halfLength * 0.75;
  f.previousPos = { ...f.pos };
  f.vel.x = 0; f.vel.z = 0;
  f.knockback.x = 0; f.knockback.z = 0;
  f.y = 0; f.vy = 0;
  f.grounded = true;
  f.falling = false;
  f.clutch = undefined;
  f.zone = ZONES;
  f.hp = hp;
  f.state = 'idle';
  f.stateUntil = world.tick;
  f.activeAbility = null;
  f.blocking = false;
  f.airDashAvailable = true;
  f.jumpConsumed = false;
  f.yaw = (f.team ?? 0) === 0 ? Math.PI : 0;
  f.iframesUntil = world.tick + ticks(1);
  world.events.push({ type: 'backInIt', fighter: f.id, by });
};

/** Distance from the centre line into the fighter's own half. */
export const depthOf = (f: Fighter): number => f.pos.z * sideOf(f);

/** The drop below the deck at which a fall is final. The edge save must come before it. */
export const SPLASH_DEPTH = -2.5;

/** Seconds each element's save takes, rim to deck. */
const CLUTCH_SECONDS: Record<string, number> = { earth: 1.0, fire: 1.35, air: 1.25, water: 1.1 };

/**
 * The edge save: dodge while going over the drop, once a round. It only works
 * in the beat between leaving the deck and the splash.
 */
export const tryClutch = (world: WorldState, f: Fighter, cmd: InputCommand): void => {
  if (!f.falling || world.round.clutchRing || f.clutch || f.clutchUsed || f.state === 'down' || f.y <= SPLASH_DEPTH) return;
  if (!requested(f, cmd, BUTTON.dodge)) return;
  consume(f, BUTTON.dodge);
  const end = Math.sign(f.pos.z) || sideOf(f);
  f.clutchUsed = true;
  f.clutch = {
    start: world.tick,
    until: world.tick + ticks(CLUTCH_SECONDS[f.element] ?? 1.1),
    from: { x: f.pos.x, y: f.y, z: f.pos.z },
    // The middle of zone three: home, but no further.
    to: { x: Math.max(-(ARENA.halfWidth - 1.5), Math.min(ARENA.halfWidth - 1.5, f.pos.x * 0.8)), z: 0 },
  };
  // The middle of zone three under where they will land.
  f.clutch.to.z = end * (zoneLine(ZONES - 1, f.clutch.to.x) + ARENA.halfLength) / 2;
  f.activeAbility = null;
  f.blocking = false;
  f.state = 'idle';
  world.events.push({ type: 'clutch', fighter: f.id, element: f.element, phase: 'start' });
};

const smooth = (u: number): number => u * u * (3 - 2 * u);

/**
 * Where a save has the bender at progress u (0..1): h is the share of the way
 * home across the deck, y the height. Each element flies its own line.
 */
export const clutchPath = (element: string, u: number, fromY: number): { h: number; y: number } => {
  switch (element) {
    case 'earth': {
      // A ramp shoves up under them, then flings them in a hard flat arc.
      if (u < 0.28) { const k = u / 0.28; return { h: k * 0.12, y: fromY + (1.4 - fromY) * smooth(k) }; }
      const k = (u - 0.28) / 0.72;
      return { h: 0.12 + 0.88 * k, y: 1.4 * (1 - k) + 4.2 * 4 * k * (1 - k) };
    }
    case 'fire': {
      // Jets from the hands: a climb, a powered glide home, a soft set-down.
      if (u < 0.3) { const k = u / 0.3; return { h: k * 0.08, y: fromY + (2.6 - fromY) * smooth(k) }; }
      if (u < 0.82) { const k = (u - 0.3) / 0.52; return { h: 0.08 + 0.84 * smooth(k), y: 2.6 + Math.sin(k * Math.PI) * 0.6 }; }
      const k = (u - 0.82) / 0.18;
      return { h: 0.92 + 0.08 * k, y: 2.6 * (1 - smooth(k)) };
    }
    case 'air': {
      // A gust straight up out of the drop, then floated down onto the deck.
      if (u < 0.35) { const k = u / 0.35; return { h: k * 0.15, y: fromY + (7 - fromY) * (1 - (1 - k) * (1 - k)) }; }
      const k = (u - 0.35) / 0.65;
      return { h: 0.15 + 0.85 * smooth(k), y: 7 * (1 - k * k) };
    }
    default: {
      // Water: a ring of water catches them, sags, then springs them home.
      if (u < 0.3) { const k = u / 0.3; return { h: 0, y: fromY - 0.5 * Math.sin(k * Math.PI) + (0 - fromY) * k }; }
      const k = (u - 0.3) / 0.7;
      return { h: k, y: 5 * 4 * k * (1 - k) };
    }
  }
};

/** Flies a bender through their save. Runs after integration, so it has the last word on position. */
export const updateClutch = (world: WorldState, f: Fighter): void => {
  const c = f.clutch!;
  const u = Math.min(1, (world.tick - c.start) / Math.max(1, c.until - c.start));
  const { h, y } = clutchPath(f.element, u, c.from.y);
  f.pos.x = c.from.x + (c.to.x - c.from.x) * h;
  f.pos.z = c.from.z + (c.to.z - c.from.z) * h;
  f.y = y;
  f.vy = 0;
  f.vel.x = 0; f.vel.z = 0;
  f.knockback.x = 0; f.knockback.z = 0;
  f.falling = true;
  f.grounded = false;
  if (u < 1) return;
  f.clutch = undefined;
  f.falling = false;
  f.grounded = true;
  f.y = 0;
  f.zone = ZONES;
  f.state = 'idle';
  f.stateUntil = world.tick;
  f.airDashAvailable = true;
  f.jumpConsumed = false;
  // A breath to find their feet before the next shot lands.
  f.iframesUntil = world.tick + ticks(0.5);
  world.events.push({ type: 'clutch', fighter: f.id, element: f.element, phase: 'land' });
};

/** Holds every bender behind their zone line and moves them back when pushed. */
export const enforceZones = (world: WorldState): void => {
  for (const f of world.fighters) {
    if (f.clutch) { updateClutch(world, f); continue; }
    if (f.falling && f.state !== 'down') {
      // The pool behind zone three is final: no air-dash rescue, and the splash
      // comes as soon as they are clearly below the deck.
      f.airDashAvailable = false;
      if (world.round.clutchRing) {
        // Off the clutch ring: carried outward from its centre, never back on.
        const d = Math.hypot(f.pos.x, f.pos.z) || 1;
        const nx = f.pos.x / d; const nz = f.pos.z / d;
        const out = f.vel.x * nx + f.vel.z * nz;
        if (out < 4) { f.vel.x += (4 - out) * nx; f.vel.z += (4 - out) * nz; }
      } else {
        const out = sideOf(f);
        if (f.vel.z * out < 4) f.vel.z = out * 4;
      }
      if (f.y <= SPLASH_DEPTH) ringOut(world, f.id);
      continue;
    }
    // The clutch has no zones: the whole ring is open ground.
    if (world.round.clutchRing) continue;
    if (f.zone === undefined || f.state === 'down' || f.falling) continue;
    const side = sideOf(f);
    const front = zoneLine(f.zone - 1, f.pos.x) + f.radius;
    const depth = depthOf(f);

    if (depth < front) {
      f.pos.z = front * side;
      // Only cancel velocity carrying them forward, so a shove back still lands.
      if (f.vel.z * side < 0) f.vel.z = 0;
      if (f.knockback.z * side < 0) f.knockback.z = 0;
    }

    while (f.zone < ZONES && depthOf(f) > zoneLine(f.zone, f.pos.x)) {
      f.zone += 1;
      world.events.push({ type: 'zonePush', fighter: f.id, zone: f.zone });
    }
  }
};

/** Is this fighter past the edge of the clutch ring? */
export const offRing = (world: WorldState, f: Fighter): boolean => {
  const r = clutchRadius(world);
  return r > 0 && Math.hypot(f.pos.x, f.pos.z) > r;
};

/** Outside a live round the ring's edge is just impassable. */
export const clampToRing = (f: Fighter, radius: number): void => {
  if (radius <= 0) return;
  const d = Math.hypot(f.pos.x, f.pos.z);
  const limit = radius - f.radius;
  if (d <= limit) return;
  f.pos.x *= limit / d;
  f.pos.z *= limit / d;
};

export const teamOf = (world: WorldState, team: number): Fighter[] =>
  world.fighters.filter((f) => (f.team ?? 0) === team);

export const standing = (world: WorldState, team: number): number =>
  teamOf(world, team).filter((f) => f.state !== 'down').length;

/**
 * Ground a team has taken this round: every zone it pushed an enemy back, and a
 * knockout counts as being pushed off the deck entirely.
 */
export const territory = (world: WorldState, team: number): number =>
  teamOf(world, 1 - team).reduce((sum, f) => sum + (f.benched ? 0 : f.state === 'down' ? ZONES : (f.zone ?? 1) - 1), 0);

const health = (world: WorldState, team: number): number =>
  teamOf(world, team).reduce((sum, f) => sum + (f.benched ? 0 : f.hp), 0);

/** Round and match flow for league play. Winners are team ids, not fighter ids. */
export const updateLeagueRound = (world: WorldState): void => {
  const r = world.round;
  r.teamWins ??= [0, 0];

  switch (r.phase) {
    case 'intro':
      if (world.tick >= r.phaseUntil) {
        r.phase = 'fight';
        world.events.push({ type: 'roundStart', number: r.number });
      }
      return;

    case 'fight': {
      const a = standing(world, 0);
      const b = standing(world, 1);
      if (a === 0 || b === 0) {
        endRound(world, a === 0 && b === 0 ? null : a === 0 ? 1 : 0);
        return;
      }
      if (a === 1 && b === 1 && !r.clutchRing) startClutch(world);
      updateModifier(world);
      if (r.overtime) {
        // Sudden death: the first side to take ground takes the round.
        const gain = [territory(world, 0) - r.overtime[0], territory(world, 1) - r.overtime[1]];
        if (gain[0] !== gain[1] && Math.max(gain[0], gain[1]) > 0) { endRound(world, gain[0] > gain[1] ? 0 : 1); return; }
        // Ground given back (a bender back in) or traded evenly resets the line.
        if (gain[0] || gain[1]) r.overtime = [territory(world, 0), territory(world, 1)];
      }
      r.clock -= 1;
      if (r.clock <= 0) {
        if (!r.overtime && !r.clutchRing && closeAtBell(world)) {
          r.overtime = [territory(world, 0), territory(world, 1)];
          r.clock = ticks(OVERTIME.seconds);
          world.events.push({ type: 'overtime' });
          return;
        }
        endRound(world, decideOnTime(world));
      }
      return;
    }

    case 'roundOver':
      if (world.tick >= r.phaseUntil) {
        if (r.matchWinner !== null) {
          r.phase = 'matchOver';
          world.events.push({ type: 'matchEnd', winner: r.matchWinner });
        } else {
          startNextRound(world);
        }
      }
      return;

    case 'matchOver':
      return;
  }
};

/** Territory first, then total health; a dead heat is a drawn round. */
export const decideOnTime = (world: WorldState): number | null => {
  const ta = territory(world, 0);
  const tb = territory(world, 1);
  if (ta !== tb) return ta > tb ? 0 : 1;
  const ha = health(world, 0);
  const hb = health(world, 1);
  if (Math.abs(ha - hb) >= 0.5) return ha > hb ? 0 : 1;
  // A clutch cannot be drawn: whoever holds the middle of the ring wins.
  if (world.round.clutchRing) {
    const reach = (t: number) => Math.min(...teamOf(world, t).filter((f) => !f.benched && f.state !== 'down').map((f) => Math.hypot(f.pos.x, f.pos.z)));
    return reach(0) <= reach(1) ? 0 : 1;
  }
  return null;
};

const endRound = (world: WorldState, winner: number | null): void => {
  const r = world.round;
  r.phase = 'roundOver';
  r.lastWinner = winner;
  r.overtime = null;
  r.phaseUntil = world.tick + ticks(MATCH.roundOverSeconds);
  if (winner !== null) {
    r.teamWins![winner] += 1;
    for (const f of teamOf(world, winner)) f.roundWins += 1;
    // The bender who won the one-on-one gets the credit (ranked pays a bonus for it).
    if (r.clutchRing) for (const id of r.clutchRing.fighters) if ((world.fighters[id].team ?? 0) === winner) world.fighters[id].clutchWins += 1;
    if (r.teamWins![winner] >= LEAGUE_MATCH.roundsToWin) r.matchWinner = winner;
  } else if (r.number >= LEAGUE_MATCH.roundsToWin * 2 + 1) {
    // Draws cannot drag a match on forever: two rounds past the longest series,
    // the side ahead on rounds takes it, and health splits a level score.
    const [wa, wb] = r.teamWins!;
    const ha = health(world, 0);
    const hb = health(world, 1);
    r.matchWinner = wa !== wb ? (wa > wb ? 0 : 1) : ha >= hb ? 0 : 1;
  }
  world.events.push({ type: 'roundEnd', winner });
};

const startNextRound = (world: WorldState): void => {
  const r = world.round;
  r.number += 1;
  r.phase = 'intro';
  r.phaseUntil = world.tick + ticks(MATCH.introSeconds);
  r.clock = ticks(LEAGUE_MATCH.roundSeconds);
  r.lastWinner = null;
  world.projectiles.length = 0;
  world.obstacles.length = 0;
  world.hazards.length = 0;
  world.hitstop = 0;
  world.fighters.forEach((f) => { f.benched = false; resetForRound(f, world.tick); });
  r.clutchRing = null;
  rollModifier(world);
  setUpVenue(world);
  for (const f of world.fighters) f.traction = tractionFor(world);
  world.events.push({ type: 'respawn' });
};

/**
 * Both sides are down to one: the round becomes the clutch. Waits a tick if
 * either survivor is mid-fall (the drop settles it first).
 */
const startClutch = (world: WorldState): void => {
  const r = world.round;
  const pair = [0, 1].map((t) => teamOf(world, t).find((f) => f.state !== 'down' && !f.benched));
  if (!pair[0] || !pair[1] || pair[0].falling || pair[1].falling || pair[0].clutch || pair[1].clutch) return;
  const out = Math.max(...pair.map((f) => Math.hypot(f!.pos.x, f!.pos.z)));
  const from = Math.min(Math.hypot(ARENA.halfWidth, ARENA.halfLength), Math.max(CLUTCH.minRadius, out + 2));
  r.clutchRing = { start: world.tick, from, fighters: pair.map((f) => f!.id) };
  r.overtime = null;
  r.clock = Math.max(r.clock, ticks(CLUTCH.minClockSeconds));
  for (const f of pair as Fighter[]) {
    const floor = FIGHTER.maxHp * CLUTCH.healTo;
    if (f.hp < floor) heal(world, f, floor - f.hp);
    // No edge save in the clutch: the ring is the whole game.
    f.clutchUsed = true;
  }
  world.events.push({ type: 'clutchStart', fighters: r.clutchRing.fighters, radius: from });
};
