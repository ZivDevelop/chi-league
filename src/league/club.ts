/**
 * The club: facilities, prestige and identity. A club is more than its three
 * starters — it is a training ground, a medic tent, a merch stall and a name
 * people know. Facilities cost upkeep every week, so building one is a bet,
 * and prestige is the slow-burning sum of everything the club has done: it
 * brings better sponsors, better prospects and faster fan growth.
 */
import type { Career, Team, Upgrades } from './types';

export type FacilityId = keyof Upgrades;

export interface FacilityDef {
  name: string;
  icon: string;
  /** What one level does, in a sentence. */
  desc: string;
  /** Level-by-level perks, shown as a ladder. */
  perks: string[];
  base: number;
  /** Weekly running cost per level. */
  upkeep: number;
}

export const FACILITY_MAX = 5;

export const FACILITIES: Record<FacilityId, FacilityDef> = {
  gym: { name: 'Training Gym', icon: '🏋️', desc: '+20% training gains per level, and more weekly training points.', base: 150, upkeep: 4,
    perks: ['+20% gains', '+1 training point/wk', '+60% gains', '+2 points/wk', '+100% gains, +2 points'] },
  medic: { name: 'Medic Tent', icon: '🩺', desc: 'Fewer injuries and faster recovery from fatigue.', base: 150, upkeep: 4,
    perks: ['−18% injuries', 'Faster rest', '−54% injuries', 'Fatigue melts', '−90% injuries'] },
  scouting: { name: 'Scouting Office', icon: '🔭', desc: 'Cheaper, sharper scouting and more prospects each refresh.', base: 140, upkeep: 3,
    perks: ['−15% scout cost', 'Double reports', '+1 prospect', 'Hidden gems more common', 'See every trait'] },
  arena: { name: 'Home Arena', icon: '🏟️', desc: '+25% ticket sales per level, and home crowds lift composure.', base: 180, upkeep: 6,
    perks: ['+25% gate', '+50% gate', 'Home crowd +2 composure', '+100% gate', 'Fortress: +4 composure at home'] },
  dojo: { name: 'Technique Dojo', icon: '🥋', desc: 'Moves are cheaper to learn and benders gain more match XP.', base: 160, upkeep: 4,
    perks: ['−15% move cost, +8% XP', '−30%, +16%', '−45%, +24%', '−60%, +32%', '−75%, +40%'] },
  canteen: { name: 'Canteen', icon: '🍜', desc: 'Proper meals: less fatigue from matches and better morale.', base: 120, upkeep: 5,
    perks: ['−6% match fatigue', '+1 morale/wk', '−18% fatigue', '+2 morale/wk', '−30% fatigue, +3 morale'] },
  merch: { name: 'Merch Stall', icon: '🧣', desc: 'Sells scarves and foam fists to your fans every week.', base: 200, upkeep: 2,
    perks: ['Fans buy scarves', 'Foam fists', 'Bobbleheads', 'Replica kits', 'Flagship store'] },
  mentor: { name: 'Mentor Hall', icon: '🧙', desc: 'A retired master who can coach a trait up a grade.', base: 220, upkeep: 6,
    perks: ['Coach traits up to B', 'Up to A', 'Up to S', 'Cheaper lessons', 'Lessons cost no points'] },
  academy: { name: 'Youth Academy', icon: '🎒', desc: 'A free youth prospect every season, and better kids in the scouting pool.', base: 240, upkeep: 5,
    perks: ['1 free youngster/season', 'Higher potential', '2 youngsters/season', 'Wonderkids appear', 'Golden generation'] },
  media: { name: 'Media Office', icon: '📻', desc: 'Bigger sponsor rewards, more hype from wins, a third sponsor slot.', base: 180, upkeep: 4,
    perks: ['+12% sponsor money', '3rd sponsor slot', '+36% sponsor money', 'Radio show: +hype', '+60% sponsor money'] },
};
export const FACILITY_IDS = Object.keys(FACILITIES) as FacilityId[];

export const lvl = (c: Career, id: FacilityId): number => c.upgrades[id] ?? 0;

export const facilityCost = (c: Career, id: FacilityId): number => Math.round(FACILITIES[id].base * Math.pow(2.05, lvl(c, id)));

export const upkeep = (c: Career): number =>
  FACILITY_IDS.reduce((s, id) => s + lvl(c, id) * FACILITIES[id].upkeep * (1 + c.tier * 0.6), 0);

export const merchIncome = (c: Career): number => {
  const l = lvl(c, 'merch');
  return l ? Math.round(c.fans * (0.012 + l * 0.01) * (1 + c.hype / 150)) : 0;
};

export const buildFacility = (c: Career, id: FacilityId): boolean => {
  const cost = facilityCost(c, id);
  if (lvl(c, id) >= FACILITY_MAX || c.money < cost) return false;
  c.money -= cost;
  c.upgrades[id] = lvl(c, id) + 1;
  addLedger(c, 'Construction', -cost);
  return true;
};

export const sponsorSlots = (c: Career): number => 2 + (lvl(c, 'media') >= 2 ? 1 : 0);
export const sponsorMult = (c: Career): number => 1 + [0, 0.12, 0.12, 0.36, 0.36, 0.6][lvl(c, 'media')] + prestigeOf(c).level * 0.06;

/** The highest grade the Mentor can coach a trait to (as 0..6), or -1 with no hall. */
export const mentorCap = (c: Career): number => [-1, 4, 5, 6, 6, 6][lvl(c, 'mentor')];
export const mentorCost = (c: Career, grade: number): { money: number; points: number } => ({
  money: Math.round((60 + grade * 45) * (lvl(c, 'mentor') >= 4 ? 0.7 : 1)),
  points: lvl(c, 'mentor') >= 5 ? 0 : 2,
});

// --------------------------------------------------------------- prestige --

export const PRESTIGE = [
  { name: 'Back-Alley Outfit', icon: '🪣' },
  { name: 'Neighbourhood Club', icon: '🏮' },
  { name: 'Local Favourites', icon: '🎏' },
  { name: 'Regional Force', icon: '🐉' },
  { name: 'Provincial Powerhouse', icon: '🏯' },
  { name: 'National Giants', icon: '🌋' },
  { name: 'Legendary Dynasty', icon: '👑' },
] as const;
const PRESTIGE_STEPS = [0, 60, 150, 280, 450, 680, 950];

export interface Prestige { points: number; level: number; name: string; icon: string; next?: number; parts: [string, number][] }

export const prestigeOf = (c: Career): Prestige => {
  const facilities = FACILITY_IDS.reduce((s, id) => s + lvl(c, id), 0);
  const parts: [string, number][] = [
    ['Facilities', facilities * 9],
    ['Trophies', c.trophies.reduce((s, t) => s + 40 + t.tier * 40, 0)],
    ['Fan base', Math.round(Math.sqrt(c.fans) * 2.2)],
    ['League', c.tier * 55],
    ['Hype', Math.round(c.hype / 4)],
    ['History', Math.min(60, (c.season - 1) * 6 + c.stats.wins)],
  ];
  const points = parts.reduce((s, [, v]) => s + v, 0);
  let level = 0;
  while (level < PRESTIGE_STEPS.length - 1 && points >= PRESTIGE_STEPS[level + 1]) level++;
  return { points, level, ...PRESTIGE[level], next: PRESTIGE_STEPS[level + 1], parts };
};

/** A rough prestige level for an AI club, from its tier and trophy cabinet. */
export const aiPrestige = (c: Career, team: Team): number => {
  const tier = c.tiers.findIndex((ids) => ids.includes(team.id));
  return Math.min(6, Math.max(0, tier + Math.floor((team.trophies ?? 0) / 2) + (hash(team.id) % 2)));
};

// --------------------------------------------------------------- identity --

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

const MOTTOS = [
  'Bend, don\'t break.', 'We came, we splashed.', 'Fortune favours the soggy.', 'Never back down. Unless pushed.',
  'Born in mud, raised in mud.', 'Three hearts, one chi.', 'Hit first, apologise never.', 'Our zone, our rules.',
  'Fear the cabbage.', 'Stand tall, fall forward.', 'Loud fans, louder benders.', 'Small club, big lungs.',
];
const STADIUM_WORDS = ['Lantern', 'Kettle', 'Copper', 'Jade', 'Dragonbone', 'Tidewall', 'Ashpit', 'Turnip', 'Cloudgate', 'Ironroot', 'Saltmarsh', 'Hollow'];
const STADIUM_KINDS = ['Pit', 'Bowl', 'Dome', 'Pavilion', 'Yard', 'Stadium', 'Ring', 'Grounds'];

export const clubIdentity = (c: Career, team: Team): { founded: number; stadium: string; motto: string } => {
  const h = hash(team.id + team.name);
  team.founded ??= team.isPlayer ? 1990 + c.season : 1650 + (h % 330);
  team.stadium ??= team.isPlayer ? `${team.city} Backyard` : `${STADIUM_WORDS[h % STADIUM_WORDS.length]} ${STADIUM_KINDS[(h >>> 4) % STADIUM_KINDS.length]}`;
  team.motto ??= MOTTOS[(h >>> 8) % MOTTOS.length];
  return { founded: team.founded, stadium: team.stadium, motto: team.motto };
};

/** The player's stadium grows with the arena. */
export const stadiumName = (c: Career, team: Team): string => {
  if (!team.isPlayer) return clubIdentity(c, team).stadium;
  const l = lvl(c, 'arena');
  return [`${team.city} Backyard`, `${team.city} Bleachers`, `${team.mascot} Yard`, `${team.mascot} Bowl`, `${team.city} Stadium`, `The ${team.mascot} Dome`][l];
};

export const stadiumCapacity = (c: Career): number => [60, 300, 900, 2500, 7000, 18000][lvl(c, 'arena')];

// ----------------------------------------------------------------- ledger --

export const addLedger = (c: Career, line: string, amount: number): void => {
  if (!amount) return;
  c.ledger ??= {};
  c.ledger[line] = (c.ledger[line] ?? 0) + amount;
  c.weekLedger ??= {};
  c.weekLedger[line] = (c.weekLedger[line] ?? 0) + amount;
};
