/**
 * One league match, independent of how it is shown. The same runner drives the
 * instant quick-sim (stepped flat out, headless) and the live 3D broadcast
 * (stepped once per frame tick), so a watched match and a simmed match obey
 * identical rules.
 *
 * It owns the bots, the quirks that act at runtime (Clutch, Cabbage Curse),
 * per-bender box scores and the commentary feed.
 */
import { Bot } from '@/ai/bot';
import { FIGHTER } from '@/data/arena';
import { REACTIONS } from '@/data/combos';
import { adjustTier, PERSONALITIES, type Personality, type PlayDifficulty } from '@/ai/tiers';
import type { ElementId, Loadout } from '@/data/elements';
import { emptyCommand, type InputCommand } from '@/input/command';
import { createRng, random, type RngState } from '@/sim/rng';
import { TICK_RATE, ticks, type WorldState } from '@/sim/types';
import { createLeagueWorld } from '@/sim/world';
import { createFighter, resetForRound } from '@/sim/fighter';
import { step } from '@/sim/world';
import { LEAGUE_MATCH, overtimeProgress, reviveFighter, teamOf } from '@/sim/zones';
import { HEAVY_KNOCKBACK, SURGE_CHI, VENUES, setUpVenue, tractionFor } from '@/sim/modifiers';
import { benderOvr, effectiveStats, slotOf, synergyBonus, tierOf, toughnessOf } from './ratings';
import { COUNTER_EDGE, familiarityBonus, fullTactics, inPlay, matchup, PLAYBOOKS, roleOf, ROLES, seatAggression, tacticalPersona, tacticalTier, type FullTactics, type Momentum } from './tactics';
import { comboBonus, tg } from './traits';
import { hasNode, treeStatBonus } from './tree';
import { STAT_IDS, type Bender, type StatId, type Stats, type Tactics, type Team } from './types';

/**
 * LAST STAND. The last bender standing against two or three gets a second
 * wind, so being down to one is a moment instead of a formality: harder to
 * hurt, harder to shove, faster, more chi, and ultimate charge on the spot.
 * Level 1 is one against two, level 2 one against three.
 *
 * It is a surge, not a round-long buff: it lasts `burst` seconds, and every
 * knockout inside it buys `perKo` more and some health back. When it runs dry
 * the bender is spent for the rest of the round, so it pays to go hunting
 * rather than hide until the clock decides. Composure sets how big the surge
 * is (`grit`); the Clutch quirk adds to it.
 */
export const LAST_STAND = {
  enabled: false, // Off: the Clutch 1v1 is the last-bender moment now.
  power: [1, 1.1, 1.26],
  resist: [1, 0.86, 0.74],
  stability: [1, 0.86, 0.72],
  speed: [1, 1.06, 1.1],
  chiRegen: [1, 1.5, 1.7],
  /** Ultimate charge granted on the spot, and health back. */
  ult: [0, 35, 60],
  heal: [0, 8, 12],
  burst: 12,
  perKo: 6,
  koHeal: 14,
  /** The cost once the surge runs dry. */
  spent: { power: 0.9, speed: 0.93, resist: 1.08 },
  /** Surge size from composure: `low` at 40 or under, 1 at 85 or over. */
  grit: { low: 0.6, from: 40, to: 85, clutch: 0.15 },
  /** Enemy coaches at or above this aggression swarm a surge; below it they back off and wait it out. */
  swarmAggression: 60,
  /** Extra distance the waiting side keeps while the surge is up. */
  standoff: 3,
};

/**
 * Clutch rules beyond the Last Stand. Back In It: a Last Stand knockout returns
 * a fallen teammate. Backs to the wall: ultimate charge for a team facing
 * elimination. Overtime power: the hit multiplier at the start and the end of
 * sudden death (see sim/zones OVERTIME).
 */
export const COMEBACK = {
  /** Health a teammate comes Back In It with. Once per team per round. */
  backInHp: 40,
  /** Chance the first knockout of a 1v3 stand brings a teammate back, scaled by grit (0.6..1.15). */
  backInChance: 0.3,
  wallUlt: 35, otPower: [1.1, 1.4] as [number, number],
  /** Two against three: the short-handed pair dig in. */
  rally: { power: 1.08, resist: 0.88, stability: 0.88 },
};

export interface LastStandCall {
  tick: number; seat: number; level: 1 | 2;
  /** `start` and the 1v3 upgrade, `extend` on a knockout inside the surge, `spent` when it runs dry. */
  kind: 'start' | 'extend' | 'spent';
  /** Enemies still standing when it was called: the knockouts needed to win. */
  need: number;
}

/** A Last Stand as the broadcast draws it. */
export interface StandState { level: 1 | 2; left: number; total: number; spent: boolean }

/**
 * A call from the coach (or the player, mid-fight) to their own benders:
 * everybody on one enemy, close up, spread out, or back to the game plan.
 */
export type TeamCall = { kind: 'focus'; target: number } | { kind: 'group' } | { kind: 'spread' } | { kind: 'free' };
export interface TeamCallState { focus: number | null; formation: 'free' | 'group' | 'spread' }

/** What standing shoulder to shoulder is worth on a group-up call. */
export const GROUP_COVER = { range: 4.5, power: 1.08, resist: 0.88 };

/**
 * The announcer noticing someone having a night: a second knockout in one
 * round, a whole team wiped by one bender, or a big match total.
 */
export type PraiseKind = 'double' | 'triple' | 'amazing' | 'wrecking';
export interface PraiseCall { tick: number; seat: number; kind: PraiseKind }

/** Match damage totals the announcer calls out, per bender. */
const DAMAGE_MILESTONES = [110, 200, 300];

/** Stat points every bot gains when a human is playing. */
const PLAY_MODE_EDGE = 14;

export type PepTalk = 'fire' | 'calm' | 'joke';
export const PEP_TALKS: Record<PepTalk, { label: string; line: string; icon: string }> = {
  fire: { label: 'Fire them up', line: '+10% power, more aggressive', icon: '🔥' },
  calm: { label: 'Deep breaths', line: '+Composure, +Accuracy', icon: '🍃' },
  joke: { label: 'Tell a joke', line: 'Could go either way…', icon: '🤡' },
};

export interface BoxScore {
  bender: string;
  damage: number;
  taken: number;
  knockouts: number;
  pushes: number;
  ringOuts: number;
  parries: number;
  /** Rounds won on a Last Stand. */
  stands: number;
  /** Of those, rounds won alone against all three (One-Man Army). */
  armies: number;
  /** Clutch one-on-ones won (both sides down to one, ring closing). Ranked pays a bonus for these. */
  clutchWins: number;
  /** Called team combos this bender cashed in. */
  combos: number;
}

/** `star`: a line the results screen always keeps, like a round won alone. */
export interface Commentary { tick: number; text: string; tone: 'hype' | 'funny' | 'info' | 'bad'; team?: number; star?: boolean }

/** `bond` is the starting three's understanding as a -1..1 edge (see league/squad). */
export interface MatchSide { team: Team; lineup: Bender[]; bond?: number }

export interface MatchOptions {
  home: MatchSide;
  away: MatchSide;
  seed: number;
  playoffs?: boolean;
  /** League tier whose venue this is played in (sim/modifiers VENUES). Unset: a bare deck. */
  venue?: number;
  /** Fighter id the human drives, if any. */
  humanSeat?: number;
  /** Play-mode difficulty: sharpens or softens the rival bots' reactions, never their stats. */
  difficulty?: PlayDifficulty;
  /**
   * Online play: every seat driven by a human somewhere, fed through tickWith().
   * Every machine builds the match from the same options, so nothing here may
   * depend on which of those humans is local (humanSeat stays unset).
   */
  humanSeats?: number[];
  /** Online loadouts supplied by the host, keyed by bender ID. */
  customLoadouts?: ReadonlyMap<string, Loadout>;
}

const ELEMENT_WORD: Record<ElementId, string> = { fire: 'firebender', water: 'waterbender', earth: 'earthbender', air: 'airbender' };

const pick = <T,>(rng: RngState, list: T[]): T => list[Math.floor(random(rng) * list.length)];

/**
 * A bender's fighting temperament: quirks first, then their strongest match
 * trait, then a pick fixed by their id. It used to fall back on element, so
 * every fire and air bender in the league zoned and the rest played the same
 * balanced game: two opponents, endlessly repeated.
 */
const personaFor = (b: Bender): Personality => {
  if (b.quirks.includes('hothead')) return PERSONALITIES.brawler;
  if (b.quirks.includes('showboat')) return PERSONALITIES.rushdown;
  if (b.quirks.includes('zen')) return PERSONALITIES.counter;
  if (b.quirks.includes('veteran')) return PERSONALITIES.trickster;
  if (b.quirks.includes('iron') || b.quirks.includes('gymrat')) return PERSONALITIES.brawler;
  if (tg(b, 'leader') >= 1) return PERSONALITIES.anchor;
  if (tg(b, 'heavy') >= 1 || tg(b, 'closer') >= 1) return PERSONALITIES.hunter;
  if (tg(b, 'nerves') >= 1) return PERSONALITIES.counter;
  if (tg(b, 'eagle') >= 1) return PERSONALITIES.zoner;
  let h = 2166136261;
  for (let i = 0; i < b.id.length; i++) h = Math.imul(h ^ b.id.charCodeAt(i), 16777619);
  const pool = ['balanced', 'balanced', 'zoner', 'rushdown', 'trickster', 'counter', 'hunter', 'anchor', 'brawler'];
  return PERSONALITIES[pool[(h >>> 0) % pool.length]];
};

export class LeagueMatch {
  readonly world: WorldState;
  readonly benders: Bender[];
  readonly bots: (Bot | null)[];
  /** Buttons held down on top of a seat's bot for the next tick (the ?trailer capture mode). */
  readonly forced = new Map<number, number>();
  readonly box: BoxScore[];
  readonly feed: Commentary[] = [];
  private readonly rng: RngState;
  private readonly basePower: number[];
  private lastHitBy: number[];
  private firstBlood = false;
  private nextTrip: number[];
  /** Per seat: base multipliers the runtime effects scale from. */
  private baseTough: number[] = [];
  private baseSpeed: number[] = [];
  private baseRegen: number[] = [];
  private baseStability: number[] = [];
  /** Per seat: the Last Stand level reached this round. */
  private stand: number[] = [];
  /** Back In It already used this round, per side. */
  private backUsed = [false, false];
  /** Per seat: when the Last Stand surge runs dry, and how long it was given in all. */
  private standUntil: number[] = [];
  private standTotal: number[] = [];
  /** Every Last Stand triggered, for the broadcast to call. */
  readonly lastStands: LastStandCall[] = [];
  /** Every hot-streak call, for the broadcast to voice. */
  readonly praise: PraiseCall[] = [];
  private seenKos: number[] = [];
  private roundKos: number[] = [];
  private damageCalled: number[] = [];
  private lastPraise: number[] = [];
  /** Each side's standing calls. */
  readonly calls: [TeamCallState, TeamCallState] = [{ focus: null, formation: 'free' }, { focus: null, formation: 'free' }];

  constructor(readonly options: MatchOptions) {
    const { home, away, seed, playoffs } = options;
    this.benders = [...home.lineup, ...away.lineup];
    const stats = this.benders.map((b, i) => effectiveStats(b, { playoffs, home: i < home.lineup.length, bond: (i < home.lineup.length ? home : away).bond }));
    const slots = this.benders.map((b, i) => {
      const slot = slotOf(b, stats[i]);
      return { ...slot, loadout: options.customLoadouts?.get(b.id) ?? slot.loadout };
    });
    this.world = createLeagueWorld({
      seed,
      teams: [slots.slice(0, home.lineup.length), slots.slice(home.lineup.length)],
    });
    this.world.fighters.forEach((f, i) => { f.damageResistance = toughnessOf(this.benders[i]); this.stand[i] = 0; });
    this.world.venue = options.venue;
    setUpVenue(this.world);
    for (const f of this.world.fighters) f.traction = tractionFor(this.world);
    this.basePower = this.world.fighters.map((f) => f.powerScale ?? 1);
    this.rng = createRng(seed ^ 0x5eed);
    this.bots = this.benders.map((b, i) => {
      if (i === options.humanSeat || options.humanSeats?.includes(i)) return null;
      const team = i < home.lineup.length ? home.team : away.team;
      return new Bot(i, tierOf(b, stats[i], team.tactics), personaFor(b));
    });
    this.box = this.benders.map((b) => ({ bender: b.id, damage: 0, taken: 0, knockouts: 0, pushes: 0, ringOuts: 0, parries: 0, stands: 0, armies: 0, clutchWins: 0, combos: 0 }));
    this.lastHitBy = this.benders.map(() => -1);
    this.nextTrip = this.benders.map(() => ticks(6 + random(this.rng) * 10));
    // Element synergies are coaching bonuses that are always on.
    // Element combos and trait combos both lift the whole lineup.
    const lift = (l: Bender[]): Partial<Stats> => {
      const out = synergyBonus(l.map((b) => b.element));
      for (const [k, v] of Object.entries(comboBonus(l))) out[k as StatId] = (out[k as StatId] ?? 0) + (v ?? 0);
      return out;
    };
    this.coaching[0].bonus = lift(home.lineup);
    this.coaching[1].bonus = lift(away.lineup);
    this.calls[0].formation = this.planFor(0).shape;
    this.calls[1].formation = this.planFor(1).shape;
    this.world.fighters.forEach((_, i) => this.rebuildSeat(i));
    this.say(0, `${home.team.name} vs ${away.team.name}! Benders, take your zones!`, 'hype');
    const [ph, pa] = [this.planFor(0).playbook, this.planFor(1).playbook];
    const edge = matchup(ph, pa);
    this.say(0, `Tactics: ${PLAYBOOKS[ph].icon} ${PLAYBOOKS[ph].name} against ${PLAYBOOKS[pa].icon} ${PLAYBOOKS[pa].name}${edge ? ` — advantage ${edge > 0 ? home.team.name : away.team.name}!` : '.'}`, 'info', edge > 0 ? 0 : edge < 0 ? 1 : undefined);
  }

  get done(): boolean { return this.world.round.phase === 'matchOver'; }
  /** Winning team index, 0 home / 1 away. */
  get winner(): number | null { return this.world.round.matchWinner; }

  private nameOf(id: number): string { return this.benders[id].nickname || this.benders[id].name; }
  private teamOfFighter(id: number): number { return this.world.fighters[id].team ?? 0; }
  private say(tick: number, text: string, tone: Commentary['tone'], team?: number, star?: boolean): void {
    this.feed.push({ tick, text, tone, team, star });
    if (this.feed.length > 80) this.feed.shift();
  }

  /** Advance one tick. `human` is the human's command when a seat is taken. */
  tick(human?: InputCommand): void {
    const w = this.world;
    const inputs = this.bots.map((bot) => (bot ? bot.think(w, w.rng) : human ?? emptyCommand()));
    for (const [seat, buttons] of this.forced) inputs[seat].buttons |= buttons;
    this.forced.clear();
    this.applyRuntimeQuirks();
    step(w, inputs);
    this.observe();
    this.watchForm();
    this.releaseFocus();
  }

  /**
   * Online: advance one tick with a command for every human seat (null for a
   * seat whose command is neutral). Bots think in seat order exactly as tick()
   * does, so every machine fed the same commands stays in step.
   */
  tickWith(commands: (InputCommand | null)[]): void {
    const w = this.world;
    const inputs = this.bots.map((bot, i) => (bot ? bot.think(w, w.rng) : commands[i] ?? emptyCommand()));
    this.applyRuntimeQuirks();
    step(w, inputs);
    this.observe();
    this.watchForm();
    this.releaseFocus();
  }

  /** Online: a player left, so the AI takes their bender for the rest of the match. */
  dropToBot(seat: number): void {
    if (this.bots[seat]) return;
    const side = this.sideOf(this.teamOfFighter(seat));
    this.bots[seat] = new Bot(seat, tierOf(this.benders[seat], effectiveStats(this.benders[seat]), side.team.tactics), personaFor(this.benders[seat]));
    this.rebuildSeat(seat);
    this.say(this.world.tick, `${this.nameOf(seat)} lost connection. The AI takes over!`, 'bad', this.teamOfFighter(seat));
  }

  /** Online: a dropped player is back, so their bender stops being the AI's. */
  restoreHuman(seat: number): void {
    if (!this.bots[seat]) return;
    this.bots[seat] = null;
    this.rebuildSeat(seat);
    this.say(this.world.tick, `${this.nameOf(seat)} is back!`, 'info', this.teamOfFighter(seat));
  }

  /** Runs flat out to the end. Returns ticks simulated. */
  simulate(maxTicks = ticks(60 * 12)): number {
    let n = 0;
    while (!this.done && n < maxTicks) { this.tick(); n += 1; }
    return n;
  }

  private applyRuntimeQuirks(): void {
    const w = this.world;
    if (w.round.phase !== 'fight') return;
    const wins = w.round.teamWins ?? [0, 0];
    const up = [0, 1].map((t) => w.fighters.filter((f) => (f.team ?? 0) === t && f.state !== 'down' && !f.falling).length);
    w.fighters.forEach((f, i) => {
      const t = f.team ?? 0;
      if (LAST_STAND.enabled && up[t] === 1 && up[1 - t] >= 2 && f.state !== 'down' && !f.falling && !f.benched) {
        const level = (up[1 - t] >= 3 ? 2 : 1) as 1 | 2;
        if (level > this.stand[i]) this.triggerLastStand(i, level, up[1 - t]);
      }
      if (this.stand[i] && this.standUntil[i] > 0 && w.tick >= this.standUntil[i]) {
        this.standUntil[i] = -1;
        this.lastStands.push({ tick: w.tick, seat: i, level: this.stand[i] as 1 | 2, kind: 'spent', need: up[1 - t] });
        this.say(w.tick, `${this.nameOf(i)} is running on fumes — the surge is gone!`, 'info', 1 - t);
      }
    });
    this.reactToStands();
    // Sudden death: every hit lands harder the longer overtime runs.
    // The round condition: Heavy Hands shoves harder, Chi Surge refills faster.
    const heavy = w.round.modifier === 'heavy' ? HEAVY_KNOCKBACK : 1;
    const flow = w.round.modifier === 'chiSurge' ? SURGE_CHI : 1;
    const ot = w.round.overtime ? COMEBACK.otPower[0] + (COMEBACK.otPower[1] - COMEBACK.otPower[0]) * overtimeProgress(w) : 1;
    w.fighters.forEach((f, i) => {
      const b = this.benders[i];
      const t = f.team ?? 0;
      // A live surge scales by grit; a spent one leaves the bender a step slow.
      const surging = this.standUntil[i] > 0;
      const spent = this.stand[i] > 0 && this.standUntil[i] < 0;
      const g = surging ? this.gritOf(i) : 0;
      const lv = surging ? this.stand[i] : 0;
      const surge = (k: 'power' | 'resist' | 'stability' | 'speed' | 'chiRegen') => 1 + (LAST_STAND[k][lv] - 1) * g;
      const tired = spent ? LAST_STAND.spent : { power: 1, speed: 1, resist: 1 };
      // Grouped up: a teammate at your shoulder covers you and backs your shots.
      const covered = this.calls[t].formation === 'group' && w.fighters.some((o) => o !== f && (o.team ?? 0) === t && o.state !== 'down' && !o.falling && Math.hypot(o.pos.x - f.pos.x, o.pos.z - f.pos.z) < GROUP_COVER.range);
      const cover = covered ? GROUP_COVER : { power: 1, resist: 1 };
      // Rally: two against three, the short-handed pair dig in (a lone bender has the Last Stand instead).
      const rally = up[t] === 2 && up[1 - t] === 3 ? COMEBACK.rally : { power: 1, resist: 1, stability: 1 };
      const behind = wins[t] < wins[1 - t];
      const clutch = b.quirks.includes('clutch') && behind ? 1.15 : 1;
      // Traits that wake up with the scoreboard: Comeback Kid, Fast Starter, Closer.
      const round = w.round.number;
      const trait = (behind ? 1 + 0.05 * tg(b, 'comeback') : 1)
        * (round === 1 ? 1 + 0.04 * tg(b, 'starter') : 1)
        * (round >= 3 ? 1 + 0.05 * tg(b, 'closer') : 1);
      const quick = round === 1 ? 1 + 0.04 * tg(b, 'starter') : 1;
      f.powerScale = this.basePower[i] * clutch * trait * surge('power') * tired.power * cover.power * rally.power * ot;
      f.damageResistance = this.baseTough[i] * surge('resist') * tired.resist * cover.resist * rally.resist;
      f.speedScale = this.baseSpeed[i] * quick * surge('speed') * tired.speed;
      f.chiRegenScale = this.baseRegen[i] * surge('chiRegen') * flow;
      f.stability = this.baseStability[i] * surge('stability') * rally.stability * heavy;
      if (b.quirks.includes('cabbage') && w.tick >= this.nextTrip[i] && f.state === 'idle' && f.grounded) {
        this.nextTrip[i] = w.tick + ticks(7 + random(this.rng) * 12);
        if (random(this.rng) < 0.55) {
          f.state = 'stagger';
          f.stateUntil = w.tick + ticks(0.7);
          this.say(w.tick, pick(this.rng, [
            `${this.nameOf(i)} trips over absolutely nothing!`,
            `${this.nameOf(i)} slips on a stray cabbage leaf!`,
            `Oh no — ${this.nameOf(i)} has tied their own shoelaces together!`,
          ]), 'funny', f.team);
        }
      }
    });
  }

  /**
   * MATCH POINT. A team one round from going home walks out with its backs to
   * the wall: every starter's ultimate charged a chunk on the spot.
   */
  private backsToTheWall(): void {
    const w = this.world;
    const wins = w.round.teamWins ?? [0, 0];
    for (const t of [0, 1]) {
      if (wins[1 - t] !== LEAGUE_MATCH.roundsToWin - 1 || wins[t] >= wins[1 - t]) continue;
      for (const f of w.fighters) if ((f.team ?? 0) === t && !f.benched) f.ult = Math.min(FIGHTER.maxUlt, f.ult + COMEBACK.wallUlt);
      this.say(w.tick, `${this.sideOf(t).team.name} are one round from going home. Backs to the wall — ultimates charging!`, 'info', t);
    }
  }

  /** How big this bender's surge is: composure, plus a kick for the Clutch quirk. */
  private gritOf(i: number): number {
    const { low, from, to, clutch } = LAST_STAND.grit;
    const b = this.benders[i];
    const k = Math.max(0, Math.min(1, (b.stats.composure - from) / (to - from)));
    return low + (1 - low) * k + (b.quirks.includes('clutch') ? clutch : 0);
  }

  /** What a seat's Last Stand looks like right now, for the broadcast. Null when there is none. */
  standOf(i: number): StandState | null {
    const lv = this.stand[i];
    if (!lv) return null;
    const left = this.standUntil[i] > 0 ? Math.max(0, (this.standUntil[i] - this.world.tick) / TICK_RATE) : 0;
    return { level: lv as 1 | 2, left, total: this.standTotal[i] / TICK_RATE, spent: this.standUntil[i] < 0 };
  }

  /**
   * The other side's answer to a live surge. An aggressive coach swarms it
   * shoulder to shoulder; a patient one backs off and lets the clock on the
   * surge run down. Spent, or no surge at all, and everyone plays as normal.
   */
  private reactToStands(): void {
    const w = this.world;
    for (const t of [0, 1]) {
      const hunted = w.fighters.some((f, i) => (f.team ?? 0) !== t && this.standUntil[i] > 0 && f.state !== 'down' && !f.falling);
      const swarm = this.sideOf(t).team.tactics.aggression >= LAST_STAND.swarmAggression;
      w.fighters.forEach((f, i) => {
        const bot = this.bots[i];
        if (!bot || (f.team ?? 0) !== t) return;
        bot.standoff = hunted && !swarm ? LAST_STAND.standoff : 0;
        bot.formation = hunted && swarm ? 'group' : this.calls[t].formation;
      });
    }
  }

  private triggerLastStand(i: number, level: 1 | 2, need: number): void {
    const f = this.world.fighters[i];
    const gained = level - this.stand[i];
    const first = !this.stand[i];
    this.stand[i] = level;
    const g = this.gritOf(i);
    f.ult = Math.min(FIGHTER.maxUlt, f.ult + LAST_STAND.ult[level] * g * (gained === 2 ? 1 : level === 2 ? 0.5 : 1));
    f.hp = Math.min(f.maxHp ?? FIGHTER.maxHp, f.hp + LAST_STAND.heal[level] * g);
    f.chi = f.chiCap ?? FIGHTER.maxChi;
    // A fresh surge on the first call; going from 1v2 to 1v3 tops it back up.
    const burst = ticks(LAST_STAND.burst);
    if (first || this.standUntil[i] < 0) { this.standUntil[i] = this.world.tick + burst; this.standTotal[i] = burst; } else {
      const gain = Math.max(0, this.world.tick + burst - this.standUntil[i]);
      this.standUntil[i] += gain; this.standTotal[i] += gain;
    }
    this.lastStands.push({ tick: this.world.tick, seat: i, level, kind: 'start', need });
    const name = this.nameOf(i);
    this.say(this.world.tick, level === 2
      ? pick(this.rng, [
        `LAST STAND! ${name} is alone against THREE and something just woke up!`,
        `One versus three! ${name}'s eyes are GLOWING. The crowd is on its feet!`,
        `${name} cracks their neck. One against three. LAST STAND!`,
      ])
      : `${name} is on their own — LAST STAND!`, 'hype', f.team);
  }

  private observe(): void {
    const w = this.world;
    for (const e of w.events) {
      switch (e.type) {
        case 'hit':
          if (e.by !== undefined) {
            this.box[e.by].damage += e.damage;
            this.lastHitBy[e.target] = e.by;
          }
          this.box[e.target].taken += e.damage;
          if (e.weight > 0.8 && e.by !== undefined && random(this.rng) < 0.35) {
            this.say(w.tick, pick(this.rng, [
              `WHAM! ${this.nameOf(e.by)} lands a monster hit on ${this.nameOf(e.target)}!`,
              `${this.nameOf(e.target)} felt that one in their ancestors.`,
              `What a shot from ${this.nameOf(e.by)}!`,
            ]), 'hype', this.teamOfFighter(e.by));
          }
          break;
        case 'zonePush': {
          const by = this.lastHitBy[e.fighter];
          if (by >= 0) this.box[by].pushes += 1;
          const zoneWord = e.zone === 3 ? 'into the LAST zone' : 'back a zone';
          this.say(w.tick, `${this.nameOf(e.fighter)} is knocked ${zoneWord}!`, e.zone === 3 ? 'hype' : 'info', by >= 0 ? this.teamOfFighter(by) : undefined);
          break;
        }
        case 'ringOut': {
          const by = this.lastHitBy[e.fighter];
          this.box[e.fighter].ringOuts += 1;
          if (by >= 0) { this.box[by].knockouts += 1; this.box[by].pushes += 1; }
          this.say(w.tick, pick(this.rng, [
            `${this.nameOf(e.fighter)} is OUT!`,
            `Overboard! ${this.nameOf(e.fighter)} is out of the round!`,
            `${this.nameOf(e.fighter)} takes the long way down. Ring out!`,
          ]), 'hype', by >= 0 ? this.teamOfFighter(by) : undefined);
          break;
        }
        case 'parry':
        case 'deflect':
          this.box[e.fighter].parries += 1;
          if (random(this.rng) < 0.25) this.say(w.tick, `Beautiful parry by ${this.nameOf(e.fighter)}!`, 'info', this.teamOfFighter(e.fighter));
          break;
        case 'roundStart':
          if (e.number === 1 && w.venue !== undefined && VENUES[w.venue]) this.say(w.tick, `${VENUES[w.venue].name}: ${VENUES[w.venue].feature}`, 'info');
          this.adjustGamePlans();
          this.firstBlood = false;
          this.stand.fill(0);
          this.standUntil.fill(0);
          this.backUsed = [false, false];
          this.backsToTheWall();
          this.roundKos = this.benders.map(() => 0);
          this.say(w.tick, `Round ${e.number} — FIGHT!`, 'hype');
          break;
        case 'clutchStart': {
          const [a, b] = e.fighters;
          this.say(w.tick, pick(this.rng, [
            `CLUTCH! ${this.nameOf(a)} against ${this.nameOf(b)}, and the ring is closing in!`,
            `One each! ${this.nameOf(a)} and ${this.nameOf(b)} settle it in the ring. CLUTCH TIME!`,
          ]), 'hype');
          break;
        }
        case 'combo':
          this.box[e.attacker].combos += 1;
          if (e.reaction !== 'combo' || random(this.rng) < 0.4) {
            const label = REACTIONS[e.reaction].name.toUpperCase();
            this.say(w.tick, `${label}! ${this.nameOf(e.attacker)} cashes in the call on ${this.nameOf(e.target)}!`, 'hype', this.teamOfFighter(e.attacker));
          }
          break;
        case 'overtime':
          this.say(w.tick, pick(this.rng, [
            'TIME! But it is too close to call — SUDDEN DEATH! Next team to take ground wins it!',
            'The bell goes and NOBODY can split them! OVERTIME! One push decides it!',
          ]), 'hype');
          break;
        case 'roundEnd': {
          const name = e.winner === null ? null : e.winner === 0 ? this.options.home.team.name : this.options.away.team.name;
          this.say(w.tick, name ? `${name} take round ${w.round.number}!` : `Round ${w.round.number} is a dead heat!`, 'hype', e.winner ?? undefined);
          // The clutch winner goes in the book.
          const clutch = w.round.clutchRing;
          if (clutch && e.winner !== null) {
            for (const id of clutch.fighters) {
              if ((w.fighters[id].team ?? 0) !== e.winner) continue;
              this.box[id].clutchWins += 1;
              this.say(w.tick, `${this.nameOf(id)} WINS THE CLUTCH!`, 'hype', e.winner);
            }
          }
          // A Last Stand that won the round goes in the book.
          w.fighters.forEach((f, i) => {
            // Alone at the bell: a round won after a teammate came Back In It is a team round.
            if (!this.stand[i] || e.winner === null || (f.team ?? 0) !== e.winner || f.state === 'down' || !this.aloneOnDeck(i)) return;
            this.box[i].stands += 1;
            const army = this.stand[i] === 2;
            if (army) this.box[i].armies += 1;
            this.say(w.tick, army
              ? pick(this.rng, [
                `ONE-MAN ARMY! ${this.nameOf(i)} took on all three and won the round ALONE!`,
                `One against three, and ${this.nameOf(i)} is the one still standing. ONE-MAN ARMY!`,
              ])
              : pick(this.rng, [
                `${this.nameOf(i)} did it ALONE! That Last Stand will be talked about for years!`,
                `One bender, one round, one LEGEND. ${this.nameOf(i)}!`,
              ]), 'hype', e.winner, true);
          });
          break;
        }
        case 'matchEnd': {
          const name = e.winner === 0 ? this.options.home.team.name : this.options.away.team.name;
          this.say(w.tick, `${name} WIN THE MATCH!`, 'hype', e.winner ?? undefined);
          break;
        }
      }
    }
    // KOs by health: a fighter just went down this tick without a ring-out.
    w.fighters.forEach((f, i) => {
      if (f.state === 'down' && !this.downSeen[i]) {
        this.downSeen[i] = true;
        if (!f.falling && f.hp <= 0) {
          const by = this.lastHitBy[i];
          if (by >= 0 && this.box[i].ringOuts === this.ringOutsAtRound[i]) this.box[by].knockouts += 1;
          if (!this.firstBlood && by >= 0) {
            this.firstBlood = true;
            this.say(w.tick, `${this.nameOf(by)} draws first blood — ${this.nameOf(i)} is down!`, 'hype', this.teamOfFighter(by));
          } else {
            this.say(w.tick, `${this.nameOf(i)} is down for the count!`, 'info', by >= 0 ? this.teamOfFighter(by) : undefined);
          }
        }
      }
      if (f.state !== 'down') { this.downSeen[i] = false; this.ringOutsAtRound[i] = this.box[i].ringOuts; }
    });
  }

  /** A knockout inside the surge feeds it: more time, some health back. */
  private extendStand(i: number, kos: number): void {
    const w = this.world;
    const f = w.fighters[i];
    const gain = ticks(LAST_STAND.perKo) * kos;
    this.standUntil[i] += gain;
    this.standTotal[i] += gain;
    f.hp = Math.min(f.maxHp ?? FIGHTER.maxHp, f.hp + LAST_STAND.koHeal * kos);
    const t = f.team ?? 0;
    const need = w.fighters.filter((o) => (o.team ?? 0) !== t && !o.benched && o.state !== 'down' && !o.falling).length;
    this.lastStands.push({ tick: w.tick, seat: i, level: this.stand[i] as 1 | 2, kind: 'extend', need });
    // Back In It: the first knockout of a 1v3 stand drags a fallen teammate back out of
    // the pool. Only the 1v3: anything more common and it stops being a moment.
    // Rolled once per stand (the flag is spent either way), likelier for a bender with grit.
    if (need > 0 && this.stand[i] === 2 && !this.backUsed[t]) {
      this.backUsed[t] = true;
      if (random(this.rng) >= COMEBACK.backInChance * this.gritOf(i)) return;
      const j = w.fighters.findIndex((o) => (o.team ?? 0) === t && o !== f && !o.benched && o.state === 'down');
      if (j >= 0) {
        reviveFighter(w, w.fighters[j], i, COMEBACK.backInHp);
        this.say(w.tick, pick(this.rng, [
          `BACK IN IT! ${this.nameOf(i)}'s knockout drags ${this.nameOf(j)} back out of the water!`,
          `${this.nameOf(j)} is climbing back onto the deck! ${this.nameOf(i)} is not alone any more!`,
        ]), 'hype', t, true);
      }
    }
  }

  /** Whether `i` is the only one of their side still standing. */
  private aloneOnDeck(i: number): boolean {
    const t = this.world.fighters[i].team ?? 0;
    return !this.world.fighters.some((o, j) => j !== i && (o.team ?? 0) === t && !o.benched && o.state !== 'down' && !o.falling);
  }

  /** Spots knockouts and damage milestones as they happen and calls the hot hands. */
  private watchForm(): void {
    this.box.forEach((line, i) => {
      const kos = line.knockouts - (this.seenKos[i] ?? 0);
      this.seenKos[i] = line.knockouts;
      if (kos > 0 && this.standUntil[i] > 0) this.extendStand(i, kos);
      if (kos > 0) {
        this.roundKos[i] = (this.roundKos[i] ?? 0) + kos;
        const r = this.roundKos[i];
        if (r >= 3) return this.praiseFor(i, 'triple', true);
        if (r === 2) return this.praiseFor(i, 'double', true);
        if (line.knockouts >= 3 && line.knockouts % 2 === 1) return this.praiseFor(i, 'amazing');
      }
      const step = this.damageCalled[i] ?? 0;
      if (step < DAMAGE_MILESTONES.length && line.damage >= DAMAGE_MILESTONES[step]) {
        this.damageCalled[i] = step + 1;
        this.praiseFor(i, line.knockouts >= 2 ? 'amazing' : 'wrecking');
      }
    });
  }

  private praiseFor(i: number, kind: PraiseKind, force = false): void {
    const t = this.world.tick;
    if (!force && t - (this.lastPraise[i] ?? -1e9) < ticks(12)) return;
    this.lastPraise[i] = t;
    this.praise.push({ tick: t, seat: i, kind });
    const name = this.nameOf(i);
    const b = this.box[i];
    const lines: Record<PraiseKind, string[]> = {
      double: [`TWO in one round for ${name}! ${name} is AMAZING today!`, `Another one! ${name} is on a RAMPAGE!`],
      triple: [`${name} has wiped out the ENTIRE team! Somebody check on them!`, `THREE! ${name} cleared the deck alone! Legendary!`],
      amazing: [`${name} is AMAZING today! ${b.knockouts} knockouts and counting!`, `${name} is having the game of their LIFE!`],
      wrecking: [`${name} has dealt ${Math.round(b.damage)} damage. That's not bending, that's demolition!`, `${name} is absolutely COOKING out there!`],
    };
    this.say(t, pick(this.rng, lines[kind]), 'hype', this.teamOfFighter(i));
  }

  private downSeen: boolean[] = [];
  private ringOutsAtRound: number[] = [];
  /** The bender with the best combined line on the winning side. */
  mvp(): string | undefined {
    const winner = this.winner;
    if (winner === null) return undefined;
    const ids = teamOf(this.world, winner).map((f) => f.id);
    let best = ids[0];
    let bestScore = -1;
    for (const i of ids) {
      const b = this.box[i];
      const score = b.damage + b.knockouts * 40 + b.pushes * 15 + b.parries * 6;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    return this.benders[best]?.id;
  }

  /** Short highlight reel for the results screen, newest last. */
  highlights(limit = 6): Commentary[] {
    // Rounds won alone always make the reel; the rest fills in, newest last.
    const pool = this.feed.filter((c) => c.tone === 'hype' || c.tone === 'funny');
    const stars = pool.filter((c) => c.star).slice(-limit);
    const room = limit - stars.length;
    const rest = room > 0 ? pool.filter((c) => !c.star).slice(-room) : [];
    return [...stars, ...rest].sort((a, b) => a.tick - b.tick);
  }

  describeElement(e: ElementId): string { return ELEMENT_WORD[e]; }

  // ------------------------------------------------------------ timeouts --

  /** Per-team coaching effects from timeouts: a power multiplier and stat bonus. */
  private coaching = [{ power: 1, bonus: {} as Partial<Stats> }, { power: 1, bonus: {} as Partial<Stats> }];
  readonly timeoutsLeft: [number, number] = [2, 2];
  /** Box lines of benders substituted out, so their work still counts. */
  readonly benched: BoxScore[] = [];

  private sideOf(team: number): MatchSide { return team === 0 ? this.options.home : this.options.away; }

  /** Each side's score situation, which the game plans react to. */
  private momentum: [Momentum, Momentum] = ['level', 'level'];

  /** A side's tactics as they stand right now, after its game plan has reacted to the score. */
  planFor(team: number): FullTactics { return inPlay(fullTactics(this.sideOf(team).team), this.momentum[team]); }

  /** Between rounds, each side's game plan kicks in if they are ahead or behind. */
  private adjustGamePlans(): void {
    const wins = this.world.round.teamWins ?? [0, 0];
    for (const t of [0, 1]) {
      const m: Momentum = wins[t] < wins[1 - t] ? 'behind' : wins[t] > wins[1 - t] ? 'ahead' : 'level';
      if (m === this.momentum[t]) continue;
      this.momentum[t] = m;
      const raw = fullTactics(this.sideOf(t).team);
      const plan = this.planFor(t);
      const name = this.sideOf(t).team.name;
      const line = m === 'behind' && raw.whenLosing === 'allin' ? `${name} go ALL IN — nothing held back!`
        : m === 'behind' && raw.whenLosing === 'regroup' ? `${name} pull together and reset. Calm heads.`
          : m === 'ahead' && raw.whenWinning === 'kill' ? `${name} smell blood and push for the kill!`
            : m === 'ahead' && raw.whenWinning === 'park' ? `${name} park the bus. Guards up, nobody move.` : null;
      if (line) this.say(this.world.tick, `📋 ${line}`, 'info', t);
      if (this.calls[t].focus === null) this.calls[t].formation = plan.shape;
      this.world.fighters.forEach((f, i) => { if ((f.team ?? 0) === t) this.rebuildSeat(i); });
    }
  }

  /** Stat bonuses a seat earns from the tactics board and the dressing room. */
  private tacticalBonus(i: number, plan: FullTactics, team: number): Partial<Stats> {
    const out: Partial<Stats> = {};
    const add = (k: StatId, v: number) => { if (v) out[k] = (out[k] ?? 0) + v; };
    const theirs = this.planFor(1 - team).playbook;
    const club = team === 0 ? this.options.home.team : this.options.away.team;
    const counter = hasNode(club, 'm2') ? 2 : 1;
    if (matchup(plan.playbook, theirs) > 0) for (const [k, v] of Object.entries(COUNTER_EDGE)) add(k as StatId, (v ?? 0) * counter);
    const known = familiarityBonus(plan.familiarity);
    for (const s of STAT_IDS) add(s, known);
    const role = ROLES[roleOf(plan, this.benders[i])];
    const mastery = hasNode(club, 'm3') ? 1 : 0;
    for (const [k, v] of Object.entries(role.mods ?? {})) add(k as StatId, (v ?? 0) + ((v ?? 0) > 0 ? mastery : 0));
    for (const [k, v] of Object.entries(treeStatBonus(club, plan.familiarity))) add(k as StatId, v ?? 0);
    // Leadership: every teammate's leader grade moves this bender's composure.
    this.world.fighters.forEach((f, j) => { if (j !== i && (f.team ?? 0) === team) add('composure', tg(this.benders[j], 'leader')); });
    return out;
  }

  /** Re-derives one seat's fighter multipliers and bot skill from its bender and coaching. */
  private rebuildSeat(i: number): void {
    const team = this.teamOfFighter(i);
    const side = this.sideOf(team);
    const coach = this.coaching[team];
    const plan = this.planFor(team);
    const base = effectiveStats(this.benders[i], { playoffs: this.options.playoffs, home: team === 0, bond: side.bond });
    const stats = { ...base };
    const tactical = this.tacticalBonus(i, plan, team);
    for (const s of STAT_IDS) stats[s] = Math.max(1, Math.min(99, stats[s] + (coach.bonus[s] ?? 0) + (tactical[s] ?? 0)));
    const slot = slotOf(this.benders[i], stats);
    const f = this.world.fighters[i];
    f.powerScale = (slot.powerScale ?? 1) * coach.power;
    f.speedScale = slot.speedScale;
    f.chiCap = slot.chiCap;
    f.chiRegenScale = slot.chiRegenScale;
    f.stability = slot.stability;
    f.nerve = slot.nerve;
    this.basePower[i] = f.powerScale;
    this.baseTough[i] = toughnessOf(this.benders[i]);
    this.baseSpeed[i] = f.speedScale ?? 1;
    this.baseRegen[i] = f.chiRegenScale ?? 1;
    this.baseStability[i] = f.stability ?? 1;
    const bot = this.bots[i];
    if (bot) {
      const roleId = roleOf(plan, this.benders[i]);
      const seatTactics = { ...side.team.tactics, aggression: seatAggression(plan, roleId) };
      bot.setTier(tacticalTier(tierOf(this.benders[i], stats, seatTactics), plan));
      bot.setPersona(tacticalPersona(personaFor(this.benders[i]), plan, roleId));
      const target = ROLES[roleId].target ?? plan.target;
      const enemies = this.world.fighters.filter((o) => (o.team ?? 0) !== team && !o.benched);
      bot.targetPolicy = target === 'star' ? 'focus' : target;
      bot.focusId = null;
      if (target === 'focus') {
        const hit = enemies.find((o) => o.element === plan.focusElement);
        bot.focusId = hit ? hit.id : null;
        if (!hit) bot.targetPolicy = 'weakest';
      } else if (target === 'star') {
        const star = [...enemies].sort((a, b) => benderOvr(this.benders[b.id]) - benderOvr(this.benders[a.id]))[0];
        bot.focusId = star ? star.id : null;
        if (!star) bot.targetPolicy = 'lane';
      }
      // Play mode: a human out-thinks any bot, so every bot gets sharper to keep
      // up. Both sides get the same edge, so the player's teammates fight as well
      // as the rivals do; the rivals also hunt the player.
      const human = this.options.humanSeat;
      if (human !== undefined) {
        const rival = (this.world.fighters[human].team ?? 0) !== team;
        const sharp = { ...stats };
        for (const s of STAT_IDS) sharp[s] = Math.min(99, sharp[s] + PLAY_MODE_EDGE);
        const tier = tacticalTier(tierOf(this.benders[i], sharp, { ...seatTactics, aggression: Math.max(rival ? 70 : 55, seatTactics.aggression) }), plan);
        const diff = this.options.difficulty ?? 'normal';
        bot.setTier(rival ? adjustTier(tier, diff) : tier);
        f.powerScale *= rival ? (diff === 'story' ? 1 : 1.06) : 1.04;
        this.basePower[i] = f.powerScale;
        if (rival && (i % 2 === 0 || this.world.fighters.filter((o) => (o.team ?? 0) === team).length === 1)) {
          bot.targetPolicy = 'focus';
          bot.focusId = human;
        }
      } else if (this.options.humanSeats?.length) {
        // Online: the same edge for every bot on both sides, and nobody singled out.
        const sharp = { ...stats };
        for (const s of STAT_IDS) sharp[s] = Math.min(99, sharp[s] + PLAY_MODE_EDGE);
        bot.setTier(tacticalTier(tierOf(this.benders[i], sharp, { ...seatTactics, aggression: Math.max(55, seatTactics.aggression) }), plan));
        f.powerScale *= 1.04;
        this.basePower[i] = f.powerScale;
      }
    }
    this.applyCalls(i);
  }

  /** Gives a call to one side's benders. Returns the line for the feed. */
  call(team: number, order: TeamCall): string {
    const state = this.calls[team];
    let line: string;
    if (order.kind === 'focus') {
      state.focus = order.target;
      const b = this.benders[order.target];
      line = `Everybody on ${this.nameOf(order.target)}, the ${ELEMENT_WORD[b.element]}!`;
    } else if (order.kind === 'free') {
      state.focus = null; state.formation = 'free';
      line = 'Back to the game plan!';
    } else {
      state.formation = order.kind;
      line = order.kind === 'group' ? 'Group up! Stay together!' : 'Spread out! Use the whole deck!';
    }
    this.world.fighters.forEach((f, i) => { if ((f.team ?? 0) === team) this.applyCalls(i); });
    this.say(this.world.tick, `📣 ${this.sideOf(team).team.name}: "${line}"`, 'info', team);
    return line;
  }

  /** Lays the side's standing calls over a bot's tactics. */
  private applyCalls(i: number): void {
    const bot = this.bots[i];
    if (!bot) return;
    const state = this.calls[this.teamOfFighter(i)];
    bot.formation = state.formation;
    const target = state.focus === null ? null : this.world.fighters[state.focus];
    if (target && target.state !== 'down' && !target.falling && !target.benched) {
      if (bot.targetPolicy !== 'focus' || bot.focusId !== target.id) bot.retarget();
      bot.targetPolicy = 'focus';
      bot.focusId = target.id;
    }
  }

  /** A focus call lapses when its target goes down; the bots go back to their tactics. */
  private releaseFocus(): void {
    for (const team of [0, 1]) {
      const id = this.calls[team].focus;
      if (id === null) continue;
      const f = this.world.fighters[id];
      if (f.state === 'down' || f.falling) {
        this.calls[team].focus = null;
        this.world.fighters.forEach((g, i) => { if ((g.team ?? 0) === team) { this.rebuildSeat(i); } });
      }
    }
  }

  /**
   * Calls a timeout for one side: new tactics plus a pep talk. Returns the
   * line the commentator reads out, or null when no timeouts remain.
   */
  timeout(team: number, tactics: Tactics, talk: PepTalk): string | null {
    if (this.timeoutsLeft[team] <= 0) return null;
    this.timeoutsLeft[team] -= 1;
    const side = this.sideOf(team);
    side.team.tactics = { ...tactics };
    const coach = this.coaching[team];
    let line: string;
    const add = (s: StatId, v: number) => { coach.bonus[s] = (coach.bonus[s] ?? 0) + v; };
    if (talk === 'fire') {
      coach.power *= 1.1;
      side.team.tactics.aggression = Math.min(100, side.team.tactics.aggression + 15);
      line = `${side.team.name} come out of the huddle SCREAMING. Somebody's getting hit.`;
    } else if (talk === 'calm') {
      add('composure', 12); add('accuracy', 8);
      line = `${side.team.name} take a long, collective breath. Very zen. Slightly creepy.`;
    } else if (random(this.rng) < 0.6) {
      coach.power *= 1.06; add('composure', 8);
      line = `The joke LANDS! ${side.team.name} are cracking up and loose as noodles.`;
    } else {
      add('composure', -6);
      line = `The joke was about cabbages. Nobody laughed. ${side.team.name} look rattled.`;
    }
    this.world.fighters.forEach((f, i) => { if ((f.team ?? 0) === team) this.rebuildSeat(i); });
    this.say(this.world.tick, `TIMEOUT ${side.team.name}! ${line}`, talk === 'joke' ? 'funny' : 'info', team);
    return line;
  }

  /** Hands the human's seat back to the AI, e.g. when the player bails out mid-match. */
  releaseHuman(): void {
    const i = this.options.humanSeat;
    if (i === undefined || this.bots[i]) return;
    const side = this.sideOf(this.teamOfFighter(i));
    this.bots[i] = new Bot(i, tierOf(this.benders[i], effectiveStats(this.benders[i]), side.team.tactics), personaFor(this.benders[i]));
    this.rebuildSeat(i);
  }

  /** Puts the human in `seat`, handing any seat they held before back to the AI. */
  takeSeat(seat: number): void {
    if (this.options.humanSeat === seat && !this.bots[seat]) return;
    this.releaseHuman();
    this.options.humanSeat = seat;
    this.bots[seat] = null;
    this.world.fighters.forEach((_, i) => this.rebuildSeat(i));
  }

  /** Substitutions are only allowed between rounds. */
  get canSubstitute(): boolean { return this.world.round.phase === 'roundOver' || this.world.round.phase === 'intro'; }

  /** Swaps a fresh bender into a seat. The renderer must rebuild that seat's view. */
  substitute(seat: number, bender: Bender): boolean {
    if (!this.canSubstitute) return false;
    const old = this.world.fighters[seat];
    const f = createFighter(seat, bender.element);
    f.team = old.team;
    f.zone = 1;
    f.spawnX = old.spawnX;
    f.roundWins = old.roundWins;
    f.damageResistance = toughnessOf(bender);
    this.world.fighters[seat] = f;
    this.benched.push(this.box[seat]);
    this.box[seat] = { bender: bender.id, damage: 0, taken: 0, knockouts: 0, pushes: 0, ringOuts: 0, parries: 0, stands: 0, armies: 0, clutchWins: 0, combos: 0 };
    this.benders[seat] = bender;
    if (this.bots[seat]) this.bots[seat] = new Bot(seat, tierOf(bender, effectiveStats(bender), this.sideOf(f.team ?? 0).team.tactics), personaFor(bender));
    this.rebuildSeat(seat);
    resetForRound(f, this.world.tick);
    this.say(this.world.tick, `Substitution: ${bender.nickname || bender.name} is coming in!`, 'info', f.team);
    return true;
  }
}
