/**
 * Stats -> gameplay. A bender's numbers become two things the combat sim
 * already understands: physical multipliers on their fighter (power, speed,
 * chi) and a BotTier describing how well the AI plays them (reaction, aim,
 * dodging, composure). Skill never cheats — a weak bender is a slow, sloppy
 * player, which is far funnier than a sponge.
 */
import type { BotTier } from '@/ai/tiers';
import { ABILITY_SLOTS, MOVE_BOOK, arenaLoadout, legacyArenaLoadout, type ElementId, type Loadout } from '@/data/elements';
import type { TeamSlot } from '@/sim/world';
import { tg, traitStatMods } from './traits';
import { STAT_IDS, type Bender, type QuirkId, type StatId, type Stats, type Tactics } from './types';

export interface QuirkDef {
  name: string;
  desc: string;
  good: boolean;
  mods?: Partial<Stats>;
  /** Added to the team's aggression for this bender. */
  aggression?: number;
  /** Incoming damage multiplier. */
  toughness?: number;
}

export const QUIRKS: Record<QuirkId, QuirkDef> = {
  showboat: { name: 'Showboat', desc: 'Poses mid-fight. +Power, +hype, −Reflexes.', good: true, mods: { power: 6, reflexes: -8 } },
  clutch: { name: 'Clutch', desc: 'Hits 15% harder when the team is trailing.', good: true },
  cabbage: { name: 'Cabbage Curse', desc: 'Randomly trips over nothing. Nobody knows why.', good: false },
  glass: { name: 'Glass Jaw', desc: 'Takes 15% more damage.', good: false, toughness: 1.15 },
  iron: { name: 'Iron Gut', desc: 'Takes 12% less damage.', good: true, toughness: 0.88 },
  hothead: { name: 'Hothead', desc: 'Charges in. +Power, +Aggression, −Accuracy.', good: false, mods: { power: 6, accuracy: -8 }, aggression: 25 },
  zen: { name: 'Zen Master', desc: 'Calm breathing. +Chi, +Composure, plays safe.', good: true, mods: { chi: 10, composure: 8 }, aggression: -15 },
  snacker: { name: 'Snack Break', desc: 'Recovers fatigue twice as fast. Slightly slower.', good: true, mods: { speed: -4 } },
  hype: { name: 'Crowd Darling', desc: 'Every win brings extra fans.', good: true },
  lazy: { name: 'Couch Bender', desc: 'Training gains −35%. Very relaxed about it.', good: false },
  gymrat: { name: 'Gym Rat', desc: 'Training gains +40%, but tires faster.', good: true },
  lucky: { name: 'Lucky Charm', desc: 'Half the injury risk. Finds coins.', good: true },
  nervous: { name: 'Stage Fright', desc: '−15 Composure in playoffs.', good: false },
  veteran: { name: 'Old Hand', desc: '+Composure, +Accuracy, −Speed.', good: true, mods: { composure: 10, accuracy: 5, speed: -6 } },
};

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Overall rating: the headline number on every card. */
export const ovr = (stats: Stats): number => {
  const w: Record<StatId, number> = { power: 1.15, speed: 0.9, accuracy: 1.1, reflexes: 1.1, chi: 0.85, composure: 0.9 };
  let sum = 0;
  let weight = 0;
  for (const id of STAT_IDS) { sum += stats[id] * w[id]; weight += w[id]; }
  return Math.round(sum / weight);
};

export const benderOvr = (b: Bender): number => ovr(b.stats);

/** Stats as they will play today: quirks, fatigue and morale applied. */
export const effectiveStats = (b: Bender, context: { playoffs?: boolean; home?: boolean; bond?: number } = {}): Stats => {
  const out = { ...b.stats };
  const traitMods = traitStatMods(b, context);
  for (const id of STAT_IDS) out[id] += traitMods[id] ?? 0;
  for (const q of b.quirks) {
    const mods = QUIRKS[q].mods;
    if (mods) for (const id of STAT_IDS) out[id] += mods[id] ?? 0;
  }
  if (context.playoffs && b.quirks.includes('nervous')) out.composure -= 15;
  const tired = Math.max(0, b.fatigue - 40) / 60; // 0 below 40 fatigue, 1 at 100
  const mood = (b.morale - 50) / 50; // -1..1
  const bond = context.bond ?? 0; // -1..1, from playing together
  for (const id of STAT_IDS) out[id] = clamp(Math.round(out[id] - tired * 14 + mood * 4 + bond * 3), 1, 99);
  return out;
};

const idSeed = (id: string): number => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h;
};

/** The moveset a bender arrived with, fixed for their career by their id. */
export const naturalMoves = (b: Bender): Loadout => arenaLoadout(b.element, idSeed(b.id));

/**
 * Save migration: the moveset roll changed, so a bender from an older save
 * learns and equips what they used to arrive with. Only benders generated
 * after the change get the wider spread.
 */
export const keepLegacyMoves = (b: Bender): void => {
  const old = legacyArenaLoadout(b.element, idSeed(b.id));
  const learned = new Set(b.learned ?? []);
  const moves = { ...(b.moves ?? {}) };
  for (const slot of ABILITY_SLOTS) {
    learned.add(old[slot]);
    if (!moves[slot]) moves[slot] = old[slot];
  }
  b.learned = [...learned];
  b.moves = moves;
};

/** Every move this bender can equip: the league staples, their natural set and anything learned. */
export const knownMoves = (b: Bender): Set<string> => {
  const out = new Set<string>(b.learned ?? []);
  for (const slot of ABILITY_SLOTS) { out.add(MOVE_BOOK[b.element][slot][0]); out.add(naturalMoves(b)[slot]); }
  return out;
};

/** What they actually walk out holding: their natural set with any known move they equipped on top. */
export const movesOf = (b: Bender): Loadout => {
  const out = naturalMoves(b);
  if (!b.moves) return out;
  const known = knownMoves(b);
  for (const slot of ABILITY_SLOTS) {
    const id = b.moves[slot];
    if (id && known.has(id) && MOVE_BOOK[b.element][slot].includes(id)) out[slot] = id;
  }
  return out;
};

export const toughnessOf = (b: Bender): number =>
  b.quirks.reduce((t, q) => t * (QUIRKS[q].toughness ?? 1), 1) * (1 - 0.03 * tg(b, 'durability'));

/**
 * Physical side: what goes onto the fighter itself. Every stat gets a body
 * effect as well as (for the mental ones) an AI effect, sized so that maxing
 * any single stat is worth roughly the same: Power hits harder, Reflexes
 * braces against knockback, Composure keeps footing when battered, Chi lasts
 * and refills, Speed moves. Power counts on both damage and knockback, so its
 * range is the narrowest. Measured with tools/stat-check.ts.
 */
export const slotOf = (b: Bender, stats: Stats): TeamSlot => ({
  element: b.element,
  loadout: movesOf(b),
  powerScale: lerp(0.86, 1.14, stats.power / 99),
  speedScale: lerp(0.78, 1.22, stats.speed / 99),
  chiCap: Math.round(lerp(70, 130, stats.chi / 99)),
  chiRegenScale: lerp(0.75, 1.3, stats.chi / 99) * (1 + 0.06 * tg(b, 'chiFlow')),
  stability: lerp(1.25, 0.75, stats.reflexes / 99) * (1 - 0.06 * tg(b, 'footwork')),
  nerve: lerp(1.35, 0.65, stats.composure / 99),
});

/** Skill side: how well the AI drives this bender. */
export const tierOf = (b: Bender, stats: Stats, tactics: Tactics): BotTier => {
  const r = stats.reflexes / 99;
  const a = stats.accuracy / 99;
  const c = stats.composure / 99;
  const quirkAggro = b.quirks.reduce((s, q) => s + (QUIRKS[q].aggression ?? 0), 0);
  const aggro = clamp((tactics.aggression + quirkAggro) / 100, 0, 1);
  return {
    label: `OVR ${ovr(stats)}`,
    reactionTicks: Math.round(lerp(58, 6, Math.pow(r, 0.85))),
    aimError: lerp(0.38, 0.04, Math.pow(a, 0.8)),
    leadAccuracy: lerp(0.3, 0.9, Math.pow(a, 1.3)),
    dodgeSkill: lerp(0, 0.88, Math.pow(r, 1.2)),
    aggression: lerp(0.12, 0.8, aggro),
    ultDiscipline: lerp(0, 0.85, Math.pow(c, 1.2)),
    attackPauseTicks: Math.round(Math.max(0, 0.45 - c) * 320),
  };
};

// ------------------------------------------------------------- synergies --

export interface Synergy { id: string; name: string; desc: string; bonus: Partial<Stats> }

const PAIRS: Record<string, Omit<Synergy, 'id'>> = {
  'air+fire': { name: 'Wildfire', desc: 'Air fans the flames. +4 Power', bonus: { power: 4 } },
  'earth+water': { name: 'Mudslide', desc: 'Mud everywhere. +4 Composure', bonus: { composure: 4 } },
  'earth+fire': { name: 'Lava Rock', desc: 'Molten and mean. +3 Power, +2 Chi', bonus: { power: 3, chi: 2 } },
  'air+water': { name: 'Storm Front', desc: 'Sideways rain. +4 Reflexes', bonus: { reflexes: 4 } },
  'fire+water': { name: 'Steam Room', desc: 'Nobody can see a thing. +4 Accuracy', bonus: { accuracy: 4 } },
  'air+earth': { name: 'Dust Devil', desc: 'Sand in every eye. +4 Speed', bonus: { speed: 4 } },
};

/** Element combos in a lineup. Each distinct pair is a synergy; a mono team gets its own. */
export const synergiesOf = (elements: ElementId[]): Synergy[] => {
  const set = [...new Set(elements)].sort();
  if (set.length === 1 && elements.length >= 3) {
    return [{ id: 'mono', name: 'One-Trick Ponies', desc: 'All the same element. +5 Chi, +3 Composure', bonus: { chi: 5, composure: 3 } }];
  }
  const out: Synergy[] = [];
  for (let i = 0; i < set.length; i++) {
    for (let j = i + 1; j < set.length; j++) {
      const id = `${set[i]}+${set[j]}`;
      if (PAIRS[id]) out.push({ id, ...PAIRS[id] });
    }
  }
  return out;
};

export const synergyBonus = (elements: ElementId[]): Partial<Stats> => {
  const total: Partial<Stats> = {};
  for (const s of synergiesOf(elements)) for (const [k, v] of Object.entries(s.bonus)) total[k as StatId] = (total[k as StatId] ?? 0) + (v ?? 0);
  return total;
};
