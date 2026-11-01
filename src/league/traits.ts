/**
 * Traits: three graded talents (or curses) per bender, F to S. Unlike quirks,
 * which are on or off, a trait is a dial: an S in Stamina means a bender who
 * barely sweats, an F means one who needs a lie-down after the anthem. C is
 * dead average. Every trait has a real effect somewhere — in the match sim,
 * the training room, the medic tent or the wage bill — scaled by the grade.
 *
 * Grades are stored 0..6 (F..S); `g` below is the grade centred on C, -3..3.
 */
import type { Bender, Stats } from './types';

export type TraitId =
  | 'stamina' | 'durability' | 'work' | 'learner' | 'bigGame' | 'comeback' | 'starter' | 'closer'
  | 'footwork' | 'chiFlow' | 'heavy' | 'eagle' | 'nerves' | 'showman' | 'leader' | 'temper' | 'humble';

export interface Trait { id: TraitId; grade: number }

export const GRADES = ['F', 'E', 'D', 'C', 'B', 'A', 'S'] as const;
export type Grade = (typeof GRADES)[number];
export const gradeLetter = (grade: number): Grade => GRADES[Math.max(0, Math.min(6, grade))];

export interface TraitDef {
  name: string;
  icon: string;
  /** Where it bites, for grouping on the card. */
  area: 'match' | 'body' | 'growth' | 'club';
  /** What the grade does, in numbers. */
  effect: (g: number) => string;
  /** Flavour for a terrible and a great grade. */
  low: string;
  high: string;
}

const pct = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(Math.round(v * 100))}%`;
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(Math.round(v))}`;

export const TRAITS: Record<TraitId, TraitDef> = {
  stamina: { name: 'Stamina', icon: '🫁', area: 'body', effect: (g) => `Fatigue from matches and drills ${pct(-0.15 * g)}`, low: 'Wheezes during the anthem.', high: 'Could jog to the next province and back.' },
  durability: { name: 'Durability', icon: '🦴', area: 'body', effect: (g) => `Injury risk ${pct(-0.22 * g)}, damage taken ${pct(-0.03 * g)}`, low: 'Made of wet paper and hope.', high: 'Bones like temple pillars.' },
  work: { name: 'Work Ethic', icon: '🏋️', area: 'growth', effect: (g) => `Training gains ${pct(0.12 * g)}`, low: 'Treats the gym as a nap venue.', high: 'First in, last out, locks up.' },
  learner: { name: 'Fast Learner', icon: '📚', area: 'growth', effect: (g) => `Match XP ${pct(0.15 * g)}`, low: 'Forgets the playbook mid-sentence.', high: 'Watches a move once, owns it forever.' },
  bigGame: { name: 'Big-Game Player', icon: '🏆', area: 'match', effect: (g) => `All stats ${pts(4 * g)} in the playoffs`, low: 'Shrinks under the big lanterns.', high: 'Lives for the final.' },
  comeback: { name: 'Comeback Kid', icon: '🔄', area: 'match', effect: (g) => `Power ${pct(0.05 * g)} while the team is behind`, low: 'Gives up the moment it goes wrong.', high: 'Most dangerous when losing.' },
  starter: { name: 'Fast Starter', icon: '⚡', area: 'match', effect: (g) => `Power and speed ${pct(0.04 * g)} in round 1`, low: 'Still waking up in round one.', high: 'Out of the blocks like a sky bison.' },
  closer: { name: 'Closer', icon: '🎯', area: 'match', effect: (g) => `Power ${pct(0.05 * g)} from round 3 on`, low: 'Fades when it matters most.', high: 'Ice in the deciding round.' },
  footwork: { name: 'Footwork', icon: '👣', area: 'match', effect: (g) => `Knockback taken ${pct(-0.06 * g)}, Speed ${pts(2 * g)}`, low: 'Trips over the zone lines.', high: 'Feet glued to the deck.' },
  chiFlow: { name: 'Chi Flow', icon: '🌊', area: 'match', effect: (g) => `Chi regeneration ${pct(0.06 * g)}`, low: 'Chi leaks out like a broken kettle.', high: 'A bottomless well of chi.' },
  heavy: { name: 'Heavy Hands', icon: '👊', area: 'match', effect: (g) => `Power ${pts(3 * g)}`, low: 'Hits like a pillow fight.', high: 'Every jab feels like a boulder.' },
  eagle: { name: 'Eagle Eye', icon: '🦅', area: 'match', effect: (g) => `Accuracy ${pts(3 * g)}`, low: 'Could miss the sea from a boat.', high: 'Threads a needle at thirty paces.' },
  nerves: { name: 'Nerves of Steel', icon: '🧊', area: 'match', effect: (g) => `Composure ${pts(3 * g)}, Reflexes ${pts(g)}`, low: 'Panics at loud noises. And quiet ones.', high: 'Heart rate of a sleeping turtle.' },
  showman: { name: 'Showmanship', icon: '🎭', area: 'club', effect: (g) => `Composure ${pts(2 * g)} at home, fans from wins ${pct(0.1 * g)}`, low: 'Waves at the wrong crowd.', high: 'The crowd chants their name.' },
  leader: { name: 'Leadership', icon: '🫡', area: 'club', effect: (g) => `Teammates' Composure ${pts(g)} in matches, squad morale ${pts(g)}/week`, low: 'Starts arguments in the huddle.', high: 'The locker room would follow them into a volcano.' },
  temper: { name: 'Temperament', icon: '😤', area: 'club', effect: (g) => `Morale swings ${pct(-0.2 * g)}`, low: 'One bad game and they sulk for a month.', high: 'Unshakeably cheerful.' },
  humble: { name: 'Humility', icon: '🙏', area: 'club', effect: (g) => `Wage demands ${pct(-0.08 * g)}`, low: 'Wants a golden bathtub in the contract.', high: 'Would play for noodles.' },
};
export const TRAIT_IDS = Object.keys(TRAITS) as TraitId[];

/** How likely each grade is: mostly average, the odd S and the odd F. */
const GRADE_WEIGHTS = [7, 11, 17, 26, 19, 13, 7];

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const unit = (s: string): number => hash(s) / 4294967296;

const rollGrade = (key: string): number => {
  let r = unit(key) * GRADE_WEIGHTS.reduce((a, b) => a + b, 0);
  for (let i = 0; i < GRADE_WEIGHTS.length; i++) { r -= GRADE_WEIGHTS[i]; if (r < 0) return i; }
  return 3;
};

/** Three distinct traits fixed by the bender's id, so old saves get the same ones every load. */
export const rollTraits = (id: string): Trait[] => {
  const pool = [...TRAIT_IDS];
  const out: Trait[] = [];
  for (let k = 0; out.length < 3; k++) {
    const t = pool.splice(Math.floor(unit(`${id}:t${k}`) * pool.length), 1)[0];
    out.push({ id: t, grade: rollGrade(`${id}:g${k}`) });
  }
  return out;
};

/** A bender's traits, rolled on first sight for saves made before traits existed. */
export const traitsOf = (b: Bender): Trait[] => (b.traits ??= rollTraits(b.id));

/** The centred grade (-3..3) of one trait, 0 when the bender does not have it. */
export const tg = (b: Bender, id: TraitId): number => {
  const t = traitsOf(b).find((x) => x.id === id);
  return t ? t.grade - 3 : 0;
};

/** Stat changes from traits, given where the match is. */
export const traitStatMods = (b: Bender, ctx: { playoffs?: boolean; home?: boolean } = {}): Partial<Stats> => {
  const out: Partial<Stats> = {};
  const add = (k: keyof Stats, v: number) => { if (v) out[k] = (out[k] ?? 0) + v; };
  add('power', 3 * tg(b, 'heavy'));
  add('accuracy', 3 * tg(b, 'eagle'));
  add('composure', 3 * tg(b, 'nerves'));
  add('reflexes', tg(b, 'nerves'));
  add('speed', 2 * tg(b, 'footwork'));
  if (ctx.home) add('composure', 2 * tg(b, 'showman'));
  if (ctx.playoffs) for (const k of ['power', 'speed', 'accuracy', 'reflexes', 'chi', 'composure'] as const) add(k, 4 * tg(b, 'bigGame'));
  return out;
};

/** A trait's overall worth to a bender, -3..3 summed: for the card's mood colour. */
export const traitScore = (b: Bender): number => traitsOf(b).reduce((s, t) => s + t.grade - 3, 0);

// ---------------------------------------------------------------- combos --

/**
 * Trait combos: two traits that click when they both sit at B or better
 * somewhere in the starting three. The better the weaker of the two grades,
 * the bigger the payoff (B = tier 1, A = 2, S = 3), and a bender who carries
 * both halves alone gets one extra tier. Bonuses go to the whole lineup.
 */
export interface TraitCombo {
  id: string;
  name: string;
  icon: string;
  pair: [TraitId, TraitId];
  flavour: string;
  /** Lineup stat bonus at tier 1; scaled by the tier. */
  per: Partial<Stats>;
}

export const TRAIT_COMBOS: TraitCombo[] = [
  { id: 'sniper', name: 'Sniper Fist', icon: '🎯', pair: ['heavy', 'eagle'], flavour: 'Hits hard, hits where it hurts.', per: { power: 2, accuracy: 2 } },
  { id: 'untouchable', name: 'Untouchable', icon: '💨', pair: ['footwork', 'nerves'], flavour: 'Calm feet, calm mind, nothing lands.', per: { reflexes: 3, speed: 1 } },
  { id: 'bottomless', name: 'Bottomless', icon: '🌊', pair: ['stamina', 'chiFlow'], flavour: 'They never, ever run dry.', per: { chi: 4 } },
  { id: 'wire', name: 'Wire to Wire', icon: '⚡', pair: ['starter', 'closer'], flavour: 'Fast out of the gate, deadly at the end.', per: { power: 2, composure: 1 } },
  { id: 'primetime', name: 'Prime Time', icon: '🎭', pair: ['bigGame', 'showman'], flavour: 'Bright lights make them brighter.', per: { composure: 3, power: 1 } },
  { id: 'captain', name: 'Calm Captain', icon: '🫡', pair: ['leader', 'nerves'], flavour: 'Nobody panics when the skipper does not.', per: { composure: 3, reflexes: 1 } },
  { id: 'neverdie', name: 'Never Say Die', icon: '🔄', pair: ['comeback', 'temper'], flavour: 'Down three zones? Still smiling.', per: { composure: 2, chi: 2 } },
  { id: 'prodigy', name: 'Prodigy', icon: '📚', pair: ['work', 'learner'], flavour: 'Studied every tape twice.', per: { accuracy: 2, reflexes: 1 } },
  { id: 'wrecking', name: 'Wrecking Ball', icon: '💪', pair: ['durability', 'heavy'], flavour: 'Takes a hit, gives back three.', per: { power: 2, chi: 1 } },
  { id: 'hitrun', name: 'Hit and Run', icon: '🏹', pair: ['eagle', 'footwork'], flavour: 'Shoot, slide, shoot again.', per: { speed: 2, accuracy: 1 } },
  { id: 'family', name: 'Band of Siblings', icon: '🤝', pair: ['humble', 'leader'], flavour: 'No egos in this huddle.', per: { composure: 2, chi: 1 } },
  { id: 'ironlungs', name: 'Iron Lungs', icon: '🫁', pair: ['durability', 'stamina'], flavour: 'Built for the long, ugly rounds.', per: { chi: 2, reflexes: 1 } },
];

/** The grade a combo needs from both halves: B. */
export const COMBO_GRADE = 4;

export interface ActiveCombo {
  combo: TraitCombo;
  tier: number;
  /** Who brings each half (may be the same bender twice). */
  holders: [Bender, Bender];
  bonus: Partial<Stats>;
}

export interface NearCombo {
  combo: TraitCombo;
  /** The half the lineup already has at B+. */
  have: { bender: Bender; trait: TraitId; grade: number };
  /** The missing half, and the best grade anyone in the lineup has for it (-1 if nobody). */
  need: TraitId;
  best: number;
}

const bestHolder = (lineup: Bender[], id: TraitId): { bender: Bender; grade: number } | null => {
  let best: { bender: Bender; grade: number } | null = null;
  for (const b of lineup) {
    const t = traitsOf(b).find((x) => x.id === id);
    if (t && (!best || t.grade > best.grade)) best = { bender: b, grade: t.grade };
  }
  return best;
};

/** Which combos a lineup has switched on, and which are one trait away. */
export const traitCombos = (lineup: Bender[]): { active: ActiveCombo[]; near: NearCombo[] } => {
  const active: ActiveCombo[] = [];
  const near: NearCombo[] = [];
  for (const combo of TRAIT_COMBOS) {
    const [a, b] = combo.pair;
    const ha = bestHolder(lineup, a);
    const hb = bestHolder(lineup, b);
    const okA = !!ha && ha.grade >= COMBO_GRADE;
    const okB = !!hb && hb.grade >= COMBO_GRADE;
    if (okA && okB) {
      // One bender with both halves at B+ counts as a "solo" combo: a tier better.
      const solo = lineup.find((x) => tg(x, a) >= COMBO_GRADE - 3 && tg(x, b) >= COMBO_GRADE - 3);
      const tier = Math.min(ha.grade, hb.grade) - 3 + (solo ? 1 : 0);
      const bonus: Partial<Stats> = {};
      for (const [k, v] of Object.entries(combo.per)) bonus[k as keyof Stats] = (v ?? 0) * tier;
      active.push({ combo, tier, holders: solo ? [solo, solo] : [ha.bender, hb.bender], bonus });
    } else if (okA || okB) {
      const have = okA ? { bender: ha.bender, trait: a, grade: ha.grade } : { bender: hb!.bender, trait: b, grade: hb!.grade };
      const other = okA ? hb : ha;
      near.push({ combo, have, need: okA ? b : a, best: other ? other.grade : -1 });
    }
  }
  return { active, near };
};

/** All active combos' bonuses, summed: added to every starter in the match. */
export const comboBonus = (lineup: Bender[]): Partial<Stats> => {
  const total: Partial<Stats> = {};
  for (const c of traitCombos(lineup).active) for (const [k, v] of Object.entries(c.bonus)) total[k as keyof Stats] = (total[k as keyof Stats] ?? 0) + (v ?? 0);
  return total;
};

/** "+4 Power, +2 Chi" for a stat bonus. */
export const bonusText = (bonus: Partial<Stats>): string =>
  Object.entries(bonus).filter(([, v]) => v).map(([k, v]) => `+${v} ${k[0].toUpperCase()}${k.slice(1)}`).join(', ');
