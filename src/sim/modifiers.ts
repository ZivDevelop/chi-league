/**
 * ROUND CONDITIONS. Every league round used to be the same deck under the
 * same rules, so round four played exactly like round one. From round 2 on a
 * round may walk out under a condition that changes how it has to be fought:
 * a crosswind that bends every shot, embers falling from the lantern rigging,
 * a wet deck, and so on.
 *
 * Rolled from the world's own rng, so every machine in an online match (and
 * every replay of a seeded sim) gets the same condition on the same round.
 * The decider ring never gets one: that round is about the two benders alone.
 */
import { FIGHTER } from '@/data/arena';
import { random } from './rng';
import { TICK_DT, ticks, type RoundModifier, type WorldState } from './types';
import { clamp } from './vec';

export interface ModifierInfo {
  name: string;
  /** One line for the intro banner: what changes and how to play it. */
  blurb: string;
}

export const MODIFIERS: Record<RoundModifier, ModifierInfo> = {
  crosswind: { name: 'Crosswind', blurb: 'Every shot bends with the wind. Aim off.' },
  emberRain: { name: 'Ember Rain', blurb: 'Burning embers fall on the deck. Watch the glow.' },
  slick: { name: 'Slick Deck', blurb: 'The deck is soaked. Slow to stop, slow to turn.' },
  overcharge: { name: 'Overcharge', blurb: 'Ultimates charge on their own. Expect fireworks.' },
  heavy: { name: 'Heavy Hands', blurb: 'Everything shoves 30% harder. Mind the edge.' },
  chiSurge: { name: 'Chi Surge', blurb: 'Chi flows twice as fast. Spend it.' },
};

const ALL = Object.keys(MODIFIERS) as RoundModifier[];

/** Chance a round from round 2 on gets a condition. Not every round, so a plain one still feels like home. */
export const MODIFIER_CHANCE = 0.6;

/** Knockback taken under Heavy Hands. Read by the league runner. */
export const HEAVY_KNOCKBACK = 1.3;
/** Chi regen under Chi Surge. */
export const SURGE_CHI = 2;
/** Ultimate charge per second under Overcharge. */
const OVERCHARGE_ULT = 2.6;
/** Ground acceleration and friction under Slick Deck. */
const SLICK_TRACTION = 0.28;
/** Crosswind strength, units/s² of sideways push on shots. */
const WIND = 7;

// ---------------------------------------------------------------- venues --
/**
 * Every league tier plays on its own deck. The deck's size is the same
 * everywhere (the zones and the ring-out drop are tuned to it); what changes is
 * what is on it and how it moves. Props are neutral obstacles (owner -1), so
 * they block shots and bodies for both sides and break like an Earth Wall.
 */
export interface VenueInfo { name: string; feature: string }
export const VENUES: VenueInfo[] = [
  { name: 'The Fishmarket Pit', feature: 'Rock piles on the halfway line, and a clay deck that slides underfoot.' },
  { name: 'Kettle Bay Docks', feature: 'The floating stage is listing. Everyone drifts toward the low rail.' },
  { name: 'Jade Harbor Pavilion', feature: 'Two stone pillars on the halfway line: cover for anyone, until they crumble.' },
  { name: 'The Grand Arena', feature: 'A clean deck under the big lights. Nowhere to hide.' },
];
/** Mudpit clay: a little less grip than a proper deck. */
const MUD_TRACTION = 0.75;
/** Harbor list: sideways drift, units/s. Enough to notice, never enough to fight. */
const LIST = 0.7;

/** Puts the venue's props on the deck for this round. Called after the deck is cleared. */
export const setUpVenue = (world: WorldState): void => {
  const v = world.venue;
  world.round.list = 0;
  if (v === undefined || world.round.ring) return;
  if (v === 1) world.round.list = random(world.rng) < 0.5 ? -LIST : LIST;
  const prop = (x: number, height: number, halfWidth: number, thickness: number, hp: number): void => {
    const obstacle = {
      id: world.nextObstacleId++, owner: -1, y: 0, pos: { x, z: 0 }, yaw: 0,
      halfWidth, height, thickness, hp, maxHp: hp, expiresAt: world.tick + ticks(3600),
    };
    world.obstacles.push(obstacle);
    world.events.push({ type: 'wallUp', obstacle });
  };
  // Low enough to jump, soft enough to blast through.
  if (v === 0) { prop(-5.5, 1.2, 1.1, 1, 45); prop(5.5, 1.2, 1.1, 1, 45); }
  // Taller than a jump, and it takes real work to bring one down.
  if (v === 2) { prop(-6.5, 3, 0.8, 1.6, 160); prop(6.5, 3, 0.8, 1.6, 160); }
};

/** Ground grip for this round: the condition, then the venue's deck. */
export const tractionFor = (world: WorldState): number =>
  (world.round.modifier === 'slick' ? SLICK_TRACTION : 1) * (world.venue === 0 ? MUD_TRACTION : 1);

/** Picks (or skips) this round's condition. Never the same one twice running. */
export const rollModifier = (world: WorldState): void => {
  const r = world.round;
  const last = r.modifier ?? null;
  r.modifier = null;
  r.wind = 0;
  if (r.ring || r.number < 2) return;
  if (random(world.rng) >= MODIFIER_CHANCE) return;
  const options = ALL.filter((m) => m !== last);
  r.modifier = options[Math.floor(random(world.rng) * options.length)];
  if (r.modifier === 'crosswind') r.wind = random(world.rng) < 0.5 ? -WIND : WIND;
};

/** Per-tick effects of the live condition. Called during the fight phase only. */
export const updateModifier = (world: WorldState): void => {
  const m = world.round.modifier;
  for (const f of world.fighters) f.traction = tractionFor(world);
  const list = world.round.list ?? 0;
  if (list) {
    // The stage lists: anyone with their feet on it slides toward the low rail.
    for (const f of world.fighters) {
      if (f.state === 'down' || f.falling || f.benched || !f.grounded || f.clutch) continue;
      f.pos.x += list * TICK_DT;
    }
  }
  if (!m) return;

  if (m === 'crosswind') {
    // Sideways across the deck: shots drift toward one rail, so a straight
    // shot down the middle lands a step off, and a curler can ride it.
    const wind = world.round.wind ?? 0;
    for (const p of world.projectiles) p.vel.x += wind * TICK_DT;
  }

  if (m === 'overcharge') {
    for (const f of world.fighters) {
      if (f.state === 'down' || f.falling || f.benched) continue;
      f.ult = clamp(f.ult + OVERCHARGE_ULT * TICK_DT, 0, FIGHTER.maxUlt);
    }
  }

  if (m === 'emberRain' && world.tick % ticks(1.6) === 0) {
    // An ember lands near someone who is standing still too long: the rain
    // keeps a deck moving instead of being pure noise. It glows for a beat
    // before it burns, so a player who is watching can always step off.
    const live = world.fighters.filter((f) => f.state !== 'down' && !f.falling && !f.benched);
    if (!live.length) return;
    const near = live[Math.floor(random(world.rng) * live.length)];
    const x = near.pos.x + (random(world.rng) - 0.5) * 6;
    const z = near.pos.z + (random(world.rng) - 0.5) * 6;
    world.hazards.push({
      id: world.nextHazardId++,
      owner: -1,
      y: 0,
      element: 'fire',
      pos: { x, z },
      radius: 1.3,
      dps: 9,
      status: undefined,
      expiresAt: world.tick + ticks(3.2),
      nextTick: world.tick + ticks(0.8),
      armsAt: world.tick + ticks(0.8),
    });
    world.events.push({ type: 'hazardUp', hazard: world.hazards[world.hazards.length - 1] });
  }
};
