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
import { ARENA, DUEL_RING, MATCH } from '@/data/arena';
import { resetForRound } from './fighter';
import { ringOut } from './rounds';
import { random } from './rng';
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
  /** Best of five. */
  roundsToWin: 3,
  roundSeconds: 45,
} as const;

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
  if (!OVERTIME.enabled || world.round.ring) return false;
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
  if (!f.falling || world.round.ring || f.clutch || f.clutchUsed || f.state === 'down' || f.y <= SPLASH_DEPTH) return;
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
      if (world.round.ring) {
        // Off the duel platform: carried outward from its centre, never back on.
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
    // The decider has no zones: the whole platform is open ground.
    if (world.round.ring) continue;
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

/** Is this fighter past the edge of the raised duel platform? */
export const offRing = (world: WorldState, f: Fighter): boolean =>
  !!world.round.ring && Math.hypot(f.pos.x, f.pos.z) > DUEL_RING.radius;

/** Between rounds the platform edge is just impassable. */
export const clampToRing = (f: Fighter): void => {
  const d = Math.hypot(f.pos.x, f.pos.z);
  const limit = DUEL_RING.radius - f.radius;
  if (d <= limit) return;
  f.pos.x *= limit / d;
  f.pos.z *= limit / d;
};

export const teamOf = (world: WorldState, team: number): Fighter[] =>
  world.fighters.filter((f) => (f.team ?? 0) === team);

const standing = (world: WorldState, team: number): number =>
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
        world.events.push({ type: 'roundStart', number: r.number, clash: r.clash ?? null, duel: !!(r.clash || r.duel) });
      }
      return;

    case 'fight': {
      const a = standing(world, 0);
      const b = standing(world, 1);
      if (a === 0 || b === 0) {
        endRound(world, a === 0 && b === 0 ? null : a === 0 ? 1 : 0);
        return;
      }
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
        if (!r.overtime && closeAtBell(world)) {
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
  // The decider cannot be drawn: on the platform, whoever holds the middle wins.
  if (world.round.ring) {
    const reach = (t: number) => Math.min(...teamOf(world, t).filter((f) => !f.benched).map((f) => Math.hypot(f.pos.x, f.pos.z)));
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
    if (r.teamWins![winner] >= LEAGUE_MATCH.roundsToWin) r.matchWinner = winner;
  } else if (r.number >= 7) {
    // Draws cannot drag a match on forever: after seven rounds, health decides.
    const ha = health(world, 0);
    const hb = health(world, 1);
    r.matchWinner = ha >= hb ? 0 : 1;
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
  r.clash = null;
  r.duel = false;
  r.ring = false;
  if (r.teamWins![0] === LEAGUE_MATCH.roundsToWin - 1 && r.teamWins![1] === LEAGUE_MATCH.roundsToWin - 1) setUpDecider(world);
  rollModifier(world);
  setUpVenue(world);
  for (const f of world.fighters) f.traction = tractionFor(world);
  world.events.push({ type: 'respawn' });
};

/**
 * Two rounds each: the decider is always a one-on-one on the raised duel platform,
 * while everyone else watches from the bench.
 *
 * A coach may send a bender of their choosing (round.deciderPick). The other
 * side answers with a bender of the same element when it has one, which makes
 * it an Element Clash, and with its hardest hitter otherwise. With no pick it
 * draws an element BOTH teams have on the deck and those two settle it; in the
 * rare case the lineups share no element, each side sends its hardest hitter.
 */
const setUpDecider = (world: WorldState): void => {
  const r = world.round;
  const hardest = (t: number) => teamOf(world, t).reduce((a, b) => ((b.powerScale ?? 1) > (a.powerScale ?? 1) ? b : a));
  const chosen = (t: number): Fighter | undefined => {
    const id = r.deciderPick?.[t];
    const f = id === null || id === undefined ? undefined : world.fighters[id];
    return f && (f.team ?? 0) === t ? f : undefined;
  };
  let duelists: Fighter[];
  const lead = chosen(0) ?? chosen(1);
  if (lead) {
    duelists = [0, 1].map((t) => chosen(t) ?? teamOf(world, t).find((f) => f.element === lead.element) ?? hardest(t));
  } else {
    const has = (t: number) => new Set(teamOf(world, t).map((f) => f.element));
    const theirs = has(1);
    const shared = [...has(0)].filter((e) => theirs.has(e)).sort();
    if (shared.length) {
      const pick = shared[Math.floor(random(world.rng) * shared.length)];
      duelists = [0, 1].map((t) => teamOf(world, t).find((f) => f.element === pick)!);
    } else {
      duelists = [0, 1].map(hardest);
    }
  }
  r.clash = duelists[0].element === duelists[1].element ? duelists[0].element : null;
  r.duel = !r.clash;
  r.ring = true;
  for (const f of world.fighters) {
    if (duelists.includes(f)) { f.pos.x = 0; f.previousPos = { ...f.pos }; f.clutchUsed = true; continue; }
    f.benched = true;
    f.state = 'down';
    f.hp = 0;
    // Off the deck, out past the rope rails: the view hides them.
    f.pos.x = (ARENA.halfWidth + 6) * Math.sign(f.spawnX || 1);
  }
};
