/**
 * The career's data model. Everything here is plain JSON so a save is a
 * structuredClone away from disk, and every rule that changes it lives in a
 * pure function elsewhere in src/league — no DOM, no Three.js.
 */
import type { ElementId } from '@/data/elements';

export type StatId = 'power' | 'speed' | 'accuracy' | 'reflexes' | 'chi' | 'composure';
export const STAT_IDS: StatId[] = ['power', 'speed', 'accuracy', 'reflexes', 'chi', 'composure'];
export const STAT_LABEL: Record<StatId, string> = {
  power: 'Power', speed: 'Speed', accuracy: 'Accuracy', reflexes: 'Reflexes', chi: 'Chi', composure: 'Composure',
};
export const STAT_SHORT: Record<StatId, string> = {
  power: 'PWR', speed: 'SPD', accuracy: 'ACC', reflexes: 'REF', chi: 'CHI', composure: 'CMP',
};

export type Stats = Record<StatId, number>;

export type QuirkId =
  | 'showboat' | 'clutch' | 'cabbage' | 'glass' | 'iron' | 'hothead' | 'zen'
  | 'snacker' | 'hype' | 'lazy' | 'gymrat' | 'lucky' | 'nervous' | 'veteran';

export interface Look {
  skin: string;
  hair: string;
  /** Portrait face seed: eyes, brows, mouth variant. */
  face: number;
  /** 0 none, 1 topknot, 2 long, 3 short, 4 bald, 5 bun. */
  style: number;
}

export interface Bender {
  id: string;
  name: string;
  nickname: string;
  element: ElementId;
  age: number;
  stats: Stats;
  /** Hidden ceiling for the average stat. Scouting reveals it gradually. */
  potential: number;
  quirks: QuirkId[];
  morale: number;
  /** Fatigue 0..100; high fatigue drags performance and invites injury. */
  fatigue: number;
  injuredWeeks: number;
  salary: number;
  xp: number;
  level: number;
  look: Look;
  career: {
    matches: number; wins: number; knockouts: number; pushes: number; mvps: number;
    /** Added later: older saves start these at zero. */
    damage?: number; taken?: number; parries?: number; ringOuts?: number; ratingSum?: number; rated?: number;
    /** Rounds won alone on a Last Stand. */
    stands?: number;
    /** Of those, rounds won alone against all three. */
    armies?: number;
    best?: MatchLine;
    /** The most recent matches, newest first (capped). */
    log?: MatchLine[];
  };
  /** Moves equipped on the Moves screen; anything unset uses their natural moveset. */
  moves?: Partial<Record<import('@/data/elements').AbilitySlot, string>>;
  /** Season awards won, e.g. "S3 Golden Fist". */
  awards?: string[];
  /** Techniques learned on the Moves screen, on top of the ones they arrived with. */
  learned?: string[];
  /** Three graded traits, F..S; rolled from the id for saves made before traits. */
  traits?: import('./traits').Trait[];
  /** The player's benders only; filled in for saves made before contracts. */
  contract?: Contract;
  /** Announced at the start of the season: they hang up the gloves when it ends. */
  retiring?: boolean;
  /** The season they joined the player's club. */
  joined?: number;
  /** Weeks in a row spent miserable. */
  unhappy?: number;
  /** They have asked to leave. */
  request?: boolean;
  /** season*1000+week of the manager's last sit-down with them. */
  talked?: number;
}

/** Seasons left including the current one, and the agreed weekly wage. */
export interface Contract { years: number; wage: number }

/** An off-season contract talk with a bender whose deal has run out. */
export interface Renewal {
  bender: string;
  /** The wage they want right now. */
  ask: number;
  years: number;
  /** Offers they will still listen to before walking out. */
  patience: number;
  status: 'open' | 'agreed' | 'walked';
}

/** A bender who left the club after making their mark, for the Hall of Fame. */
export interface Legend { id: string; joined?: number; left: number; reason: 'retired' | 'left' | 'released' | 'sold' }

/** A rival club's offer for one of the player's benders. */
export interface Bid {
  id: string;
  team: string;
  bender: string;
  fee: number;
  season: number;
  /** The week it was made; it lapses two weeks later (or when the season starts). */
  week: number;
  /** They already raised once when asked; asking again ends it. */
  raised?: boolean;
}

export interface Tactics {
  /** 0 = cautious, 100 = reckless. */
  aggression: number;
  target: 'lane' | 'weakest' | 'focus' | 'star';
  /** Element to hunt when target is focus. */
  focusElement: import('@/data/elements').ElementId;
  playbook?: import('./tactics').PlaybookId;
  ults?: import('./tactics').UltPlan;
  tempo?: import('./tactics').Tempo;
  shape?: import('./tactics').Shape;
  whenLosing?: import('./tactics').LosingPlan;
  whenWinning?: import('./tactics').WinningPlan;
  /** Per-bender roles by bender id. */
  roles?: Record<string, import('./tactics').RoleId>;
  /** 0..100: how well the squad knows the current playbook. */
  familiarity?: number;
  /** The last playbook drilled to 100, which comes back at full familiarity. */
  drilled?: import('./tactics').PlaybookId;
  /** AI clubs reshuffle their house style with this. */
  styleSeed?: string;
}

export interface TeamColors { primary: string; secondary: string; trim: string }

export interface Team {
  id: string;
  name: string;
  city: string;
  mascot: string;
  colors: TeamColors;
  /** Bender ids; the first three are the starting lineup. */
  roster: string[];
  tactics: Tactics;
  isPlayer: boolean;
  /** Club identity, filled in lazily for old saves. */
  founded?: number;
  stadium?: string;
  motto?: string;
  trophies?: number;
  /** Dojo skill-tree nodes the club owns (player club only). */
  tree?: string[];
  /** The captain's bender id (player club only). */
  captain?: string;
}

export interface Fixture {
  week: number;
  home: string;
  away: string;
  result?: { winner: string; homeRounds: number; awayRounds: number; mvp?: string; played: 'live' | 'watched' | 'sim' };
}

export interface Standing { team: string; played: number; won: number; lost: number; roundsFor: number; roundsAgainst: number; points: number }

export interface Upgrades {
  gym: number; scouting: number; medic: number; arena: number;
  dojo?: number; canteen?: number; merch?: number; mentor?: number; academy?: number; media?: number;
}

export interface SponsorDeal { id: string; name: string; goal: string; kind: SponsorGoal; target: number; progress: number; reward: number; done: boolean }
export type SponsorGoal = 'wins' | 'kos' | 'pushes' | 'flawless' | 'streak' | 'noElement';

export interface Prospect { bender: Bender; scouted: number; askingFee: number }

export type NewsKind = 'match' | 'league' | 'club' | 'transfer' | 'gossip' | 'injury' | 'money';
export interface NewsItem {
  week: number; season: number; text: string; tone: 'good' | 'bad' | 'funny' | 'neutral';
  kind?: NewsKind;
  /** A headline for the front page; plain items show the text only. */
  headline?: string;
}

/** The player's history with one club. Heat builds with close games, playoff meetings and losses. */
export interface Rivalry {
  won: number;
  lost: number;
  heat: number;
  last?: { season: number; won: boolean; mine: number; theirs: number; mvp?: string; playoffs: boolean };
}

/** One bender's line from one match, for the stats page. */
export interface MatchLine {
  season: number; week: number; opponent: string; won: boolean; score: string;
  damage: number; taken: number; knockouts: number; pushes: number; parries: number; ringOuts: number;
  rating: number; mvp: boolean;
  /** Rounds won alone on a Last Stand, and how many of those were 1 vs 3. Missing on older lines. */
  stands?: number; armies?: number;
  /** Clutch one-on-ones won, and called combos cashed in. Missing on older lines. */
  clutchWins?: number; combos?: number;
}

export interface LastMatch { opponent: string; won: boolean; mine: number; theirs: number; mvp?: string; season: number; week: number }

export interface Career {
  version: 1;
  /** 2 = benders roll from the wider moveset spread. Older saves are migrated on load (save.ts). */
  movesVersion?: number;
  seed: number;
  rng: { seed: number };
  season: number;
  week: number;
  /** 0 Mudpit .. 3 Grand Arena. */
  tier: number;
  phase: 'season' | 'playoffs' | 'offseason';
  playerTeam: string;
  teams: Record<string, Team>;
  benders: Record<string, Bender>;
  /** Team ids per tier, Mudpit first. The player's league is tiers[tier]. */
  tiers: string[][];
  fixtures: Fixture[];
  playoff?: { semis: Fixture[]; final?: Fixture; champion?: string };
  money: number;
  fans: number;
  hype: number;
  trainingPoints: number;
  /** Dojo skill points, earned on match day. Missing on saves made before the tree. */
  skillPoints?: number;
  upgrades: Upgrades;
  sponsors: SponsorDeal[];
  prospects: Prospect[];
  news: NewsItem[];
  trophies: { season: number; tier: number; title: string }[];
  streak: number;
  best: { tier: number; season: number };
  stats: { matches: number; wins: number };
  nextId: number;
  /** One-shot UI flags: tutorial seen, etc. */
  flags: Record<string, boolean>;
  /** Head-to-head with every club the player has faced, by team id. */
  rivals?: Record<string, Rivalry>;
  /** The player's last result, for the pre-match show. */
  lastMatch?: LastMatch;
  /** This season's money in and out by category, for the club ledger. */
  ledger?: Record<string, number>;
  /** This week's money so far, rolled into lastLedger on advanceWeek. */
  weekLedger?: Record<string, number>;
  /** The last week's ledger, shown on the club page. */
  lastLedger?: Record<string, number>;
  /** Off-season contract talks; cleared when the new season starts. */
  renewals?: Renewal[];
  /** The club's Hall of Fame. */
  legends?: Legend[];
  /** Unattached benders anyone can sign for wages alone, by id. */
  freeAgents?: string[];
  /** Open offers from rival clubs for the player's benders. */
  bids?: Bid[];
  /** How well each pair of the player's benders know each other, by "idA|idB". */
  bonds?: Record<string, number>;
  /** A decision waiting on the manager's desk. */
  dilemma?: Dilemma;
  /** Stamp of the fixture the last team talk was given for. */
  talked?: string;
  /** The board: confidence, this season's objectives and past verdicts. */
  board?: Board;
  /** One entry per finished season, oldest first. */
  history?: SeasonEntry[];
  /** The club records book. */
  records?: Partial<Record<RecordId, ClubRecord>>;
}

export type AwardId = 'mvp' | 'rookie' | 'striker' | 'wall' | 'clutch';
export interface Award { id: AwardId; bender: string; name: string; team: string; mine: boolean; value: string }
export type RecordId = 'rating' | 'kosMatch' | 'kosSeason' | 'streak' | 'winsSeason' | 'sweep' | 'standsSeason';
export interface ClubRecord { value: number; text: string; season: number; bender?: string }
export interface SeasonEntry {
  season: number; tier: number; pos: number; moved: 'up' | 'down' | null;
  champion?: string; trophy: boolean; grade?: string;
  awards: Award[];
  /** The club's best bender that season by match rating. */
  top?: { id: string; name: string };
}

export interface Objective { id: 'finish' | 'budget' | 'youth' | 'rival' | 'fans'; target: number; label: string; team?: string; done?: boolean }
export interface Verdict { season: number; tier: number; pos: number; moved: 'up' | 'down' | null; grade: string; met: number; of: number; confidence: number }
export interface Board {
  confidence: number;
  season: number;
  objectives: Objective[];
  /** Seasons in a row ended below the failure line. */
  failures: number;
  verdicts: Verdict[];
  /** Starts given to benders aged 21 or under this season. */
  youth: number;
  /** Clubs beaten this season. */
  beat: string[];
  /** A vote of no confidence waiting to be resolved. */
  ultimatum?: boolean;
}

export interface Dilemma { kind: 'shoot' | 'raise' | 'feud' | 'party' | 'charity'; a: string; b?: string; week: number; season: number }
