/**
 * Seeded content: benders, teams and the league ladder. Every name here is
 * original — the game wears its pro-bending inspiration on its sleeve but owns
 * its own world.
 */
import { PLAYABLE_ELEMENTS, type ElementId } from '@/data/elements';
import { random, type RngState } from '@/sim/rng';
import { STAT_IDS, type Bender, type QuirkId, type Stats, type Team, type TeamColors } from './types';
import { rollTraits, tg } from './traits';

const FIRST = [
  'Tamo', 'Rin', 'Kesh', 'Lio', 'Mako', 'Sura', 'Jae', 'Pema', 'Taro', 'Yuki', 'Nao', 'Kai', 'Bao', 'Lin', 'Oru',
  'Desh', 'Hana', 'Ilu', 'Juno', 'Kiro', 'Mei', 'Nima', 'Pon', 'Quill', 'Ryo', 'Sefa', 'Tuli', 'Ume', 'Vin', 'Wen',
  'Zhi', 'Ayo', 'Bei', 'Chen', 'Dara', 'Esh', 'Fen', 'Goro', 'Hiro', 'Isa', 'Jin', 'Kona', 'Lumi', 'Moko', 'Nell',
  'Obi', 'Pip', 'Ranu', 'Sol', 'Tavi', 'Uzo', 'Yara', 'Zuko-no', 'Biff', 'Dot', 'Gus', 'Moss', 'Pud', 'Rook', 'Tig',
].filter((n) => n !== 'Zuko-no');

const LAST = [
  'Ashfall', 'Brightwater', 'Clayfoot', 'Dunewind', 'Emberly', 'Frostgill', 'Grimstone', 'Hollowreed', 'Ironbark',
  'Jadecliff', 'Kettleby', 'Longtide', 'Mudcrest', 'Nettleby', 'Oxbow', 'Pebbleton', 'Quickpaw', 'Riverstep',
  'Saltmarsh', 'Thistlewick', 'Umberfall', 'Vapormoor', 'Willowgust', 'Yarrowind', 'Zephyrine', 'Puddlejump',
  'Turnipseed', 'Noodlewick', 'Sootwhistle', 'Gravelgut', 'Breezeby', 'Cinderpot',
];

const NICK: Record<ElementId, string[]> = {
  fire: ['Sparky', 'Toasty', 'The Kettle', 'Matchstick', 'Hot Sauce', 'Cinders', 'Smokey', 'Blaze-ish', 'Lil Wick'],
  water: ['Puddles', 'The Drip', 'Soggy', 'Tsunami(ish)', 'Bucket', 'Splash', 'Leaky', 'Mist Mist', 'Sponge'],
  earth: ['Pebble', 'The Boulder', 'Gravel', 'Rocky', 'Clod', 'Big Dirt', 'Mudpie', 'Slab', 'Stubborn'],
  air: ['Breezy', 'Gusty', 'Windbag', 'The Draft', 'Whoosh', 'Feather', 'Puff', 'Sneeze', 'Updraft'],
};

const STARTER_NICK = [
  'The Disaster', 'Butterfingers', 'Oops', 'Wobbles', 'Not Ready', 'The Intern', 'Backup Plan', 'Maybe Next Year',
];

const CITIES = [
  'Fishmarket', 'Turnip Hollow', 'Kettle Bay', 'Pebble Point', 'Steamvent', 'Cinder Gulch', 'Gale Terrace', 'Mudflats',
  'Lower Brinebottom', 'Jade Harbor', 'Rusty Anvil', 'Hot Rock', 'Chattering Teeth', 'High Wobble', 'Lantern Quay', 'Bamboo Row',
  'Thousand Steps', 'Soggy Ford', 'Dustbowl', 'Low Tide', 'Old Chimney', 'Crumbling Bridge', 'Windy Bottom', 'Sunburn Flats',
];

const MASCOTS = [
  'Grudge Badgers', 'Shellshockers', 'Scorchtails', 'Bearknuckles', 'Nap Attack', 'Live Wires', 'Banana Bandits',
  'Mooseketeers', 'Chompers', 'Battering Rhinos', 'Stampede', 'Nightmares', 'Tuxedo Brawlers', 'Mane Event',
  'Flamechasers', 'Henchmen', 'Prickly Customers', 'Soggy Doggies', 'Leafy Menace', 'Night Shift',
];

/** Mascots renamed since early saves: old name → current. Applied when a save loads. */
export const MASCOT_RENAMES: Record<string, string> = {
  'Badger-Moles': 'Grudge Badgers',
  'Turtle-Ducks': 'Shellshockers',
  'Fire Ferrets': 'Scorchtails',
  'Platypus-Bears': 'Bearknuckles',
  'Koala-Otters': 'Nap Attack',
  'Eel-Hounds': 'Live Wires',
  'Hog-Monkeys': 'Banana Bandits',
  'Saber-Moose': 'Mooseketeers',
  Catgators: 'Chompers',
  'Rhino-Beetles': 'Battering Rhinos',
  'Sky Bison': 'Stampede',
  'Ostrich-Horses': 'Nightmares',
  'Puffin-Seals': 'Tuxedo Brawlers',
  'Lion-Turtles': 'Mane Event',
  'Dragon-Moths': 'Flamechasers',
  'Possum-Chickens': 'Henchmen',
  'Armadillo-Lions': 'Prickly Customers',
  'Shirshu Pups': 'Soggy Doggies',
  'Cabbage Merchants': 'Leafy Menace',
  'Lemur-Bats': 'Night Shift',
  'Burrow Badgers': 'Grudge Badgers',
  'Snapping Turtles': 'Shellshockers',
  'Ember Foxes': 'Scorchtails',
  'Thunder Bears': 'Bearknuckles',
  'Sleepy Koalas': 'Nap Attack',
  'Lightning Eels': 'Live Wires',
  'Howler Monkeys': 'Banana Bandits',
  'Mad Moose': 'Mooseketeers',
  Snapjaws: 'Chompers',
  'Iron Rhinos': 'Battering Rhinos',
  'Storm Bison': 'Stampede',
  'Wild Stallions': 'Nightmares',
  Waddlers: 'Tuxedo Brawlers',
  'Golden Lions': 'Mane Event',
  'Lantern Moths': 'Flamechasers',
  'Fighting Hens': 'Henchmen',
  Pincushions: 'Prickly Customers',
  'Puddle Pups': 'Soggy Doggies',
  'Cabbage Kings': 'Leafy Menace',
  'Dusk Bats': 'Night Shift',
};
/** Cities renamed the same way. */
export const CITY_RENAMES: Record<string, string> = {
  Mistwater: 'Steamvent',
  Saltreach: 'Lower Brinebottom',
  Ironvale: 'Rusty Anvil',
  'Ember Rock': 'Hot Rock',
  Frostmouth: 'Chattering Teeth',
  Skyreach: 'High Wobble',
  'Copper Steps': 'Thousand Steps',
  'Willow Ford': 'Soggy Ford',
  Duneholt: 'Dustbowl',
  Tidegate: 'Low Tide',
  Ashenford: 'Old Chimney',
  Stonebridge: 'Crumbling Bridge',
  'Whisper Pass': 'Windy Bottom',
  Sunfall: 'Sunburn Flats',
};

const PALETTES: TeamColors[] = [
  { primary: '#c8452f', secondary: '#2a1b18', trim: '#f2c14e' },
  { primary: '#2f6fb3', secondary: '#0f1d33', trim: '#9fd6ff' },
  { primary: '#3f8a4a', secondary: '#13261a', trim: '#d8e7a0' },
  { primary: '#d98a2b', secondary: '#33210c', trim: '#ffe2a8' },
  { primary: '#7b4bb5', secondary: '#1f1430', trim: '#e2c7ff' },
  { primary: '#1f9c97', secondary: '#0a2826', trim: '#b5fff6' },
  { primary: '#b8336a', secondary: '#2d0d1b', trim: '#ffc2dc' },
  { primary: '#6b6f78', secondary: '#1a1c20', trim: '#e8e8e8' },
  { primary: '#a3772c', secondary: '#2a1e0b', trim: '#f7e3a1' },
  { primary: '#3b5bdb', secondary: '#101a40', trim: '#ffd43b' },
  { primary: '#e8590c', secondary: '#3a1503', trim: '#fff3bf' },
  { primary: '#2b8a3e', secondary: '#0b2611', trim: '#ffec99' },
];

const SKINS = ['#f3d2b3', '#e8b98f', '#d39b6f', '#b57a4f', '#8d5a3b', '#6b4329', '#f6dcc4', '#c58c62'];
const HAIRS = ['#1b1512', '#3a2618', '#5c3a1f', '#8a5a2b', '#c99a5b', '#e8d3a0', '#7a7a7a', '#a33a2a', '#2b2b45'];

const QUIRK_POOL: QuirkId[] = ['showboat', 'clutch', 'cabbage', 'glass', 'iron', 'hothead', 'zen', 'snacker', 'hype', 'lazy', 'gymrat', 'lucky', 'nervous', 'veteran'];

export const LEAGUES = [
  { name: 'Mudpit League', short: 'Mudpit', venue: 'The Fishmarket Pit', blurb: 'A dirt ring behind a fish market. The crowd throws cabbages.', base: 24, spread: 10, prize: 120, ticket: 40, crowd: 80 },
  { name: 'Harbor Circuit', short: 'Harbor', venue: 'Kettle Bay Docks', blurb: 'A floating stage on the docks. Occasionally sinks.', base: 40, spread: 10, prize: 320, ticket: 110, crowd: 600 },
  { name: 'Provincial Cup', short: 'Provincial', venue: 'Jade Harbor Pavilion', blurb: 'Real seats. Real lanterns. Real pressure.', base: 57, spread: 10, prize: 800, ticket: 280, crowd: 4000 },
  { name: 'Grand Arena Championship', short: 'Grand Arena', venue: 'The Grand Arena', blurb: 'Radio broadcasts, a sold-out bowl and a golden trophy.', base: 74, spread: 10, prize: 2200, ticket: 700, crowd: 22000 },
] as const;

export const TEAMS_PER_LEAGUE = 8;

const pick = <T,>(rng: RngState, list: readonly T[]): T => list[Math.floor(random(rng) * list.length)];
const between = (rng: RngState, lo: number, hi: number): number => lo + random(rng) * (hi - lo);
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Each element leans into the stats its kit actually uses. */
const ELEMENT_BIAS: Record<ElementId, Partial<Stats>> = {
  fire: { power: 6, accuracy: 3, chi: -3 },
  water: { reflexes: 4, chi: 4, power: -3 },
  earth: { power: 7, speed: -6, composure: 3 },
  air: { speed: 8, reflexes: 3, power: -6 },
};

export interface BenderSeed { element?: ElementId; base: number; spread: number; age?: number; starter?: boolean }

export const makeBender = (rng: RngState, id: string, seed: BenderSeed): Bender => {
  const element = seed.element ?? pick(rng, PLAYABLE_ELEMENTS);
  const stats = {} as Stats;
  for (const s of STAT_IDS) {
    stats[s] = Math.round(clamp(seed.base + between(rng, -seed.spread, seed.spread) + (ELEMENT_BIAS[element][s] ?? 0), 4, 97));
  }
  const age = seed.age ?? Math.round(between(rng, 17, 31));
  const youth = clamp((27 - age) / 10, 0, 1);
  const avg = STAT_IDS.reduce((s, k) => s + stats[k], 0) / STAT_IDS.length;
  const potential = Math.round(clamp(avg + 6 + youth * between(rng, 8, 34) + (random(rng) < 0.08 ? 15 : 0), avg + 3, 97));
  const quirkCount = random(rng) < 0.25 ? 2 : 1;
  const quirks: QuirkId[] = [];
  if (seed.starter) quirks.push(pick(rng, ['cabbage', 'nervous', 'lazy', 'glass'] as QuirkId[]));
  while (quirks.length < quirkCount + (seed.starter ? 0 : 0)) {
    const q = pick(rng, QUIRK_POOL);
    if (!quirks.includes(q)) quirks.push(q);
  }
  const first = pick(rng, FIRST);
  const b: Bender = {
    id,
    name: `${first} ${pick(rng, LAST)}`,
    nickname: seed.starter ? pick(rng, STARTER_NICK) : random(rng) < 0.6 ? pick(rng, NICK[element]) : '',
    element,
    age,
    stats,
    potential,
    quirks,
    morale: Math.round(between(rng, 55, 75)),
    fatigue: 0,
    injuredWeeks: 0,
    salary: 0,
    xp: 0,
    level: 1,
    look: {
      skin: pick(rng, SKINS),
      hair: pick(rng, HAIRS),
      face: Math.floor(random(rng) * 1000),
      style: Math.floor(random(rng) * 6),
    },
    career: { matches: 0, wins: 0, knockouts: 0, pushes: 0, mvps: 0 },
  };
  b.traits = rollTraits(id);
  b.salary = Math.max(4, Math.round((8 + Math.pow(avg / 10, 2.1) * 1.4) * (1 - 0.08 * tg(b, 'humble'))));
  return b;
};

export const makeTeam = (rng: RngState, id: string, used: Set<string>): Team => {
  let city = pick(rng, CITIES);
  let mascot = pick(rng, MASCOTS);
  for (let n = 0; n < 50 && (used.has(city) || used.has(mascot)); n++) {
    city = pick(rng, CITIES);
    mascot = pick(rng, MASCOTS);
  }
  used.add(city);
  used.add(mascot);
  return {
    id,
    name: `${city} ${mascot}`,
    city,
    mascot,
    colors: pick(rng, PALETTES),
    roster: [],
    tactics: { aggression: Math.round(between(rng, 30, 75)), target: pick(rng, ['lane', 'lane', 'weakest'] as const), focusElement: 'water' },
    isPlayer: false,
    founded: 1650 + Math.floor(random(rng) * 300),
  };
};

export const PLAYER_NAMES = { city: 'Turnip Hollow', mascot: 'Underdogs' };
export { MASCOTS, PALETTES, QUIRK_POOL };
