/**
 * The tactics layer: everything a coach decides before the whistle and how it
 * reaches the bots. A playbook sets the team's style and how it plays against
 * other styles; roles give each starter a job; the ultimate, tempo and
 * formation calls tune the details; and the game plan says what to change
 * when the team is behind or ahead after a round.
 *
 * Nothing here gives free stats except the two things a real coach earns: a
 * playbook that counters the opponent's, and familiarity with a playbook the
 * squad has drilled for weeks.
 */
import type { BotTier, Personality } from '@/ai/tiers';
import type { Bender, Stats, Tactics, Team } from './types';

export type PlaybookId = 'balanced' | 'press' | 'fortress' | 'snipers' | 'bully' | 'hitrun' | 'blitz';
export type RoleId = 'auto' | 'striker' | 'anchor' | 'sniper' | 'enforcer' | 'trickster';
export type UltPlan = 'save' | 'normal' | 'spam';
export type Tempo = 'patient' | 'normal' | 'frantic';
export type Shape = 'free' | 'group' | 'spread';
export type LosingPlan = 'allin' | 'steady' | 'regroup';
export type WinningPlan = 'kill' | 'steady' | 'park';
export type TargetPlan = 'lane' | 'weakest' | 'star' | 'focus';

interface PersonaMods { range?: number; aggression?: number; mixup?: number; feint?: number; guard?: number; adapt?: number }

export interface PlaybookDef {
  name: string;
  icon: string;
  desc: string;
  /** Added to the team's aggression slider. */
  aggression: number;
  persona: PersonaMods;
  ult: number;
  beats: PlaybookId[];
}

export const PLAYBOOKS: Record<PlaybookId, PlaybookDef> = {
  balanced: { name: 'Balanced', icon: '⚖️', desc: 'No tricks, no holes. Never countered, never counters.', aggression: 0, persona: {}, ult: 0, beats: [] },
  press: { name: 'Zone Press', icon: '⚡', desc: 'Everyone steps up and crowds the centre line. Smothers long-range teams.', aggression: 20, persona: { range: 0.75, aggression: 0.12 }, ult: 0, beats: ['snipers', 'hitrun'] },
  fortress: { name: 'Fortress', icon: '🏯', desc: 'Hold the back zones and guard everything. Rushing teams run onto the blocks.', aggression: -25, persona: { range: 1.15, guard: 0.35, aggression: -0.1 }, ult: -0.1, beats: ['press', 'blitz'] },
  snipers: { name: 'Sniper Line', icon: '🏹', desc: 'Stay at maximum range and pick shots. Out-ranges turtles and slow bruisers.', aggression: -10, persona: { range: 1.45, mixup: -0.1 }, ult: 0, beats: ['fortress', 'bully'] },
  bully: { name: 'Bully Ball', icon: '💪', desc: 'Close in and shove. Heavy pressure that overpowers presses and skirmishers.', aggression: 25, persona: { range: 0.6, aggression: 0.18, guard: -0.1 }, ult: 0, beats: ['press', 'hitrun'] },
  hitrun: { name: 'Hit & Run', icon: '💨', desc: 'Feints, mix-ups and quick exits. Picks fortresses and blitzes apart.', aggression: 0, persona: { mixup: 0.35, feint: 0.25, adapt: 0.2 }, ult: 0, beats: ['fortress', 'blitz'] },
  blitz: { name: 'Ultimate Blitz', icon: '☄️', desc: 'Build meter and dump ultimates the moment they are ready. Breaks snipers and bullies.', aggression: 10, persona: { aggression: 0.05 }, ult: 0.6, beats: ['snipers', 'bully'] },
};
export const PLAYBOOK_IDS = Object.keys(PLAYBOOKS) as PlaybookId[];

export interface RoleDef { name: string; icon: string; desc: string; aggression: number; persona: PersonaMods; target?: TargetPlan; mods?: Partial<Stats> }

export const ROLES: Record<RoleId, RoleDef> = {
  auto: { name: 'Free role', icon: '🎲', desc: 'Plays their natural game.', aggression: 0, persona: {} },
  striker: { name: 'Striker', icon: '🗡️', desc: 'Goes for the weakest enemy and finishes them. +Aggression.', aggression: 20, persona: { range: 0.8 }, target: 'weakest', mods: { power: 3 } },
  anchor: { name: 'Anchor', icon: '🛡️', desc: 'Holds the line, guards a lot, hard to shift. +Composure, −Aggression.', aggression: -20, persona: { guard: 0.3, range: 1.1 }, mods: { composure: 5, reflexes: 3 } },
  sniper: { name: 'Sniper', icon: '🎯', desc: 'Long range, careful shots. +Accuracy.', aggression: -10, persona: { range: 1.35 }, mods: { accuracy: 5 } },
  enforcer: { name: 'Enforcer', icon: '💪', desc: 'Hunts the enemy star all match. +Power.', aggression: 10, persona: {}, target: 'star', mods: { power: 4 } },
  trickster: { name: 'Trickster', icon: '🃏', desc: 'Feints and mix-ups. Hard to read.', aggression: 0, persona: { mixup: 0.3, feint: 0.25 }, mods: { reflexes: 3 } },
};
export const ROLE_IDS = Object.keys(ROLES) as RoleId[];

export const ULT_PLANS: Record<UltPlan, { name: string; icon: string; desc: string }> = {
  save: { name: 'Save it', icon: '🔒', desc: 'Hold ultimates for a sure hit.' },
  normal: { name: 'When ready', icon: '✨', desc: 'Use them when the shot is there.' },
  spam: { name: 'Fire at will', icon: '☄️', desc: 'The moment the bar fills.' },
};
export const TEMPOS: Record<Tempo, { name: string; icon: string; desc: string }> = {
  patient: { name: 'Patient', icon: '🐢', desc: 'Slower attacks, fewer mistakes.' },
  normal: { name: 'Normal', icon: '▶️', desc: 'Their own rhythm.' },
  frantic: { name: 'Frantic', icon: '⚡', desc: 'Never stop attacking.' },
};
export const SHAPES: Record<Shape, { name: string; icon: string; desc: string }> = {
  free: { name: 'Free', icon: '🌀', desc: 'Everyone finds their own space.' },
  group: { name: 'Tight', icon: '🤝', desc: 'Shoulder to shoulder: cover each other (+power, −damage), but one wide ultimate hits all.' },
  spread: { name: 'Wide', icon: '↔️', desc: 'Use the whole deck: hard to sweep, slow to help.' },
};
export const LOSING_PLANS: Record<LosingPlan, { name: string; icon: string; desc: string }> = {
  allin: { name: 'All in', icon: '💥', desc: 'Behind? Max aggression and dump every ultimate.' },
  steady: { name: 'Stay the course', icon: '⚓', desc: 'Trust the plan.' },
  regroup: { name: 'Regroup', icon: '🧘', desc: 'Tighten up, calm down: +Composure, tight shape.' },
};
export const WINNING_PLANS: Record<WinningPlan, { name: string; icon: string; desc: string }> = {
  kill: { name: 'Go for the kill', icon: '⚔️', desc: 'Ahead? Smell blood and press harder.' },
  steady: { name: 'Stay the course', icon: '⚓', desc: 'Trust the plan.' },
  park: { name: 'Park the bus', icon: '🚌', desc: 'Protect the lead: guard up, hang back.' },
};
export const TARGETS: Record<TargetPlan, { name: string; icon: string; desc: string }> = {
  lane: { name: 'Own lane', icon: '🛤️', desc: 'Fight whoever is across from you.' },
  weakest: { name: 'Weakest', icon: '🩹', desc: 'Gang up on whoever is hurt.' },
  star: { name: 'Their star', icon: '⭐', desc: 'Everyone hunts their best bender.' },
  focus: { name: 'An element', icon: '🎯', desc: 'Hunt one element.' },
};

/** Every tactic field with a value, for saves and AI teams that never set them. */
export interface FullTactics extends Required<Omit<Tactics, 'roles' | 'familiarity' | 'drilled'>> {
  roles: Record<string, RoleId>;
  familiarity: number;
}

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** AI clubs each have a house style, fixed by their id until the off-season shuffles it. */
const houseStyle = (team: Team): PlaybookId => {
  if (team.isPlayer) return 'balanced';
  const ids = PLAYBOOK_IDS.filter((p) => p !== 'balanced');
  return hash(team.id + (team.tactics.styleSeed ?? '')) % 5 === 0 ? 'balanced' : ids[hash(team.id + 'pb' + (team.tactics.styleSeed ?? '')) % ids.length];
};

export const fullTactics = (team: Team): FullTactics => {
  const t = team.tactics;
  const h = hash(team.id);
  return {
    aggression: t.aggression,
    target: t.target,
    focusElement: t.focusElement,
    playbook: t.playbook ?? houseStyle(team),
    ults: t.ults ?? (team.isPlayer ? 'normal' : (['save', 'normal', 'normal', 'spam'] as const)[h % 4]),
    tempo: t.tempo ?? (team.isPlayer ? 'normal' : (['patient', 'normal', 'normal', 'frantic'] as const)[(h >>> 3) % 4]),
    shape: t.shape ?? (team.isPlayer ? 'free' : (['free', 'free', 'group', 'spread'] as const)[(h >>> 5) % 4]),
    whenLosing: t.whenLosing ?? (team.isPlayer ? 'steady' : (['allin', 'steady', 'regroup'] as const)[(h >>> 7) % 3]),
    whenWinning: t.whenWinning ?? (team.isPlayer ? 'steady' : (['kill', 'steady', 'park'] as const)[(h >>> 9) % 3]),
    styleSeed: t.styleSeed ?? '',
    roles: t.roles ?? {},
    // AI clubs have drilled their house style for years.
    familiarity: team.isPlayer ? (t.familiarity ?? 40) : 70,
  };
};

/** Picks a playbook, keeping what the squad has learned only if it is the same one. */
export const setPlaybook = (team: Team, id: PlaybookId): void => {
  const t = team.tactics;
  if ((t.playbook ?? 'balanced') === id) return;
  t.playbook = id;
  t.familiarity = Math.min(t.familiarity ?? 40, id === t.drilled ? 100 : 15);
};

/** After a match: the playbook just used sinks in a little deeper. */
export const drillPlaybook = (team: Team, gain = 20): void => {
  const t = team.tactics;
  const id = t.playbook ?? 'balanced';
  t.familiarity = Math.min(100, (t.familiarity ?? 40) + gain);
  if ((t.familiarity ?? 0) >= 100) t.drilled = id;
};

/** Familiarity → a small all-stat bonus (0..+4) for knowing the plan cold. */
export const familiarityBonus = (familiarity: number): number => Math.floor(familiarity / 25);

/** +1 when `mine` counters `theirs`, -1 when it is countered, 0 otherwise. */
export const matchup = (mine: PlaybookId, theirs: PlaybookId): number =>
  PLAYBOOKS[mine].beats.includes(theirs) ? 1 : PLAYBOOKS[theirs].beats.includes(mine) ? -1 : 0;

/** What winning the tactical battle is worth, to every starter. */
export const COUNTER_EDGE: Partial<Stats> = { accuracy: 4, composure: 4, reflexes: 4, power: 2 };

export type Momentum = 'level' | 'behind' | 'ahead';

/** The tactics as they stand after the game plan reacts to the score. */
export const inPlay = (t: FullTactics, momentum: Momentum): FullTactics => {
  const out = { ...t };
  if (momentum === 'behind' && t.whenLosing === 'allin') { out.aggression = Math.min(100, t.aggression + 30); out.ults = 'spam'; out.tempo = 'frantic'; }
  if (momentum === 'behind' && t.whenLosing === 'regroup') { out.aggression = Math.max(0, t.aggression - 15); out.shape = 'group'; }
  if (momentum === 'ahead' && t.whenWinning === 'kill') { out.aggression = Math.min(100, t.aggression + 18); }
  if (momentum === 'ahead' && t.whenWinning === 'park') { out.aggression = Math.max(0, t.aggression - 28); out.shape = 'group'; out.ults = 'save'; }
  return out;
};

/** The effective aggression slider for one bender: team plus playbook plus role. */
export const seatAggression = (t: FullTactics, role: RoleId): number =>
  Math.max(0, Math.min(100, t.aggression + PLAYBOOKS[t.playbook].aggression + ROLES[role].aggression));

const applyPersona = (p: Personality, m: PersonaMods): Personality => ({
  ...p,
  rangeBias: p.rangeBias * (m.range ?? 1),
  aggressionBias: p.aggressionBias + (m.aggression ?? 0),
  mixup: Math.max(0, Math.min(1, p.mixup + (m.mixup ?? 0))),
  feintChance: Math.max(0, Math.min(1, p.feintChance + (m.feint ?? 0))),
  guardTendency: Math.max(0, Math.min(1, p.guardTendency + (m.guard ?? 0))),
  adapt: Math.max(0, Math.min(1, p.adapt + (m.adapt ?? 0))),
});

/** A bender's natural personality bent by the playbook and their role. */
export const tacticalPersona = (base: Personality, t: FullTactics, role: RoleId): Personality => {
  let p = applyPersona(base, PLAYBOOKS[t.playbook].persona);
  p = applyPersona(p, ROLES[role].persona);
  if (t.tempo === 'frantic') p = applyPersona(p, { mixup: 0.1, aggression: 0.06 });
  if (t.tempo === 'patient') p = applyPersona(p, { aggression: -0.06, guard: 0.1 });
  return { ...p, label: `${PLAYBOOKS[t.playbook].name} ${ROLES[role].name}` };
};

/** Ultimate and tempo calls folded into the skill tier. */
export const tacticalTier = (tier: BotTier, t: FullTactics): BotTier => {
  const out = { ...tier };
  const ult = PLAYBOOKS[t.playbook].ult + (t.ults === 'spam' ? 0.5 : t.ults === 'save' ? -0.45 : 0);
  out.ultDiscipline = Math.max(0.04, Math.min(1, ult >= 0 ? out.ultDiscipline + (1 - out.ultDiscipline) * ult : out.ultDiscipline * (1 + ult)));
  if (t.tempo === 'patient') out.attackPauseTicks += 16;
  if (t.tempo === 'frantic') out.attackPauseTicks = Math.round(out.attackPauseTicks * 0.3);
  return out;
};

export const roleOf = (t: FullTactics, b: Bender): RoleId => t.roles[b.id] ?? 'auto';

/** A one-line scouting read on an opponent's style and how to beat it. */
export const counterTo = (theirs: PlaybookId): PlaybookId[] => PLAYBOOK_IDS.filter((p) => PLAYBOOKS[p].beats.includes(theirs));
