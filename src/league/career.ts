/**
 * The career engine. Every rule that moves the save forward — fixtures, the
 * weekly economy, growth, injuries, playoffs, promotion — is a pure function
 * of (career, inputs) that mutates the career and reports what happened, so
 * the UI only ever has to render a Career and a list of Rewards.
 */
import { fileSeason, recordsAfterMatch, seasonAwards } from './history';
import { boardAfterMatch, boardReview, boardWeek, resolveUltimatum, setObjectives } from './board';
import { MOVE_BOOK, PLAYABLE_ELEMENTS, type AbilitySlot, type ElementId } from '@/data/elements';
import { random } from '@/sim/rng';
import { LEAGUES, PLAYER_NAMES, TEAMS_PER_LEAGUE, makeBender, makeTeam, PALETTES } from './generate';
import { QUIRKS, benderOvr, knownMoves, ovr } from './ratings';
import { STAT_IDS, type Bender, type Career, type Fixture, type MatchLine, type NewsItem, type SponsorDeal, type Standing, type StatId, type Team } from './types';
import { addLedger, buildFacility, clubIdentity, FACILITIES, facilityCost, FACILITY_MAX, lvl, mentorCap, mentorCost, merchIncome, prestigeOf, sponsorMult, sponsorSlots, upkeep, type FacilityId } from './club';
import { fileMatchStory, fileWeeklyRoundup } from './press';
import { drillPlaybook } from './tactics';
import { grantSkillPoints, hasNode } from './tree';
import { gradeLetter, TRAITS, tg, traitsOf, type TraitId } from './traits';
import { closeContracts, depart, openSeasonContracts, signContract } from './contracts';
import { aiMarket, marketWeek, offseasonBids, pruneBenders } from './market';
import { squadAfterMatch, squadWeek } from './squad';

export const ROSTER_MAX = 6;
export const LINEUP = 3;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const rand = (c: Career): number => random(c.rng);
const pick = <T,>(c: Career, list: readonly T[]): T => list[Math.floor(rand(c) * list.length)];
const nextId = (c: Career, prefix: string): string => `${prefix}${c.nextId++}`;

// ---------------------------------------------------------------- creation --

/** `mascot` should come from the voiced pool so the announcer can call the team by name. */
export const newCareer = (seed: number, club: { city?: string; mascot?: string } = {}): Career => {
  const city = club.city?.trim() || PLAYER_NAMES.city;
  const mascot = club.mascot?.trim() || PLAYER_NAMES.mascot;
  const c: Career = {
    version: 1,
    movesVersion: 2,
    seed,
    rng: { seed: seed >>> 0 },
    season: 1,
    week: 1,
    tier: 0,
    phase: 'season',
    playerTeam: '',
    teams: {},
    benders: {},
    tiers: [],
    fixtures: [],
    money: 250,
    fans: 40,
    hype: 20,
    trainingPoints: 3,
    skillPoints: 2,
    upgrades: { gym: 0, scouting: 0, medic: 0, arena: 0, dojo: 0, canteen: 0, merch: 0, mentor: 0, academy: 0, media: 0 },
    sponsors: [],
    prospects: [],
    news: [],
    trophies: [],
    streak: 0,
    best: { tier: 0, season: 1 },
    stats: { matches: 0, wins: 0 },
    nextId: 1,
    flags: {},
  };
  const used = new Set<string>([city, mascot]);

  for (let tier = 0; tier < LEAGUES.length; tier++) {
    const ids: string[] = [];
    for (let n = 0; n < TEAMS_PER_LEAGUE - (tier === 0 ? 1 : 0); n++) {
      const team = makeTeam(c.rng, nextId(c, 't'), used);
      const strength = LEAGUES[tier].base + AI_EDGE[tier] + (n - 2) * 1.6;
      for (let k = 0; k < 4; k++) {
        const b = makeBender(c.rng, nextId(c, 'b'), { base: strength, spread: LEAGUES[tier].spread * 0.6 });
        c.benders[b.id] = b;
        team.roster.push(b.id);
      }
      c.teams[team.id] = team;
      ids.push(team.id);
    }
    c.tiers.push(ids);
  }

  // The Underdogs: three lovable disasters, one per element, worst in the land.
  const player: Team = {
    id: 'player',
    name: `${city} ${mascot}`,
    city,
    mascot,
    colors: PALETTES[0],
    roster: [],
    tactics: { aggression: 50, target: 'lane', focusElement: 'water' },
    isPlayer: true,
    founded: 1990,
  };
  const elements: ElementId[] = ['fire', 'water', 'earth'];
  elements.forEach((element) => {
    const b = makeBender(c.rng, nextId(c, 'b'), { element, base: 15, spread: 6, age: 18 + Math.floor(rand(c) * 5), starter: true });
    b.potential = Math.max(b.potential, 62 + Math.floor(rand(c) * 22));
    b.salary = 6;
    signContract(c, b, 2);
    c.benders[b.id] = b;
    player.roster.push(b.id);
  });
  c.teams.player = player;
  c.playerTeam = 'player';
  c.tiers[0].push('player');

  c.fixtures = schedule(c, c.tiers[0]);
  refreshProspects(c);
  c.sponsors = [];
  for (const t of Object.values(c.teams)) clubIdentity(c, t);
  news(c, `${player.name} enter the Mudpit League. Bookmakers have stopped taking bets.`, 'funny', 'club', 'NEW CLUB JOINS THE MUDPIT');
  return c;
};

// ---------------------------------------------------------------- queries --

export const playerTeam = (c: Career): Team => c.teams[c.playerTeam];
export const leagueTeams = (c: Career): string[] => c.tiers[c.tier];
/** The first three fit benders; when the bench runs dry, the walking wounded play too. */
export const lineupOf = (c: Career, team: Team): Bender[] => {
  const all = team.roster.map((id) => c.benders[id]).filter(Boolean);
  return [...all.filter((b) => b.injuredWeeks === 0), ...all.filter((b) => b.injuredWeeks > 0)].slice(0, LINEUP);
};
/**
 * How far the clubs of each league sit above its nominal level. The higher you
 * climb, the more the league starts ahead of you: a promoted side should be
 * the underdog, not the favourite.
 */
const AI_EDGE = [0, 4, 7, 10];
/** A league's nominal level: where its clubs start before reacting to the player. */
export const leagueLevel = (tier: number): number => LEAGUES[tier].base + AI_EDGE[tier];
/**
 * The level a league's clubs build towards. In the player's league they also
 * keep a few points ahead of the player's lineup, so signing a star does not
 * make the whole division a walkover. The Mudpit only starts reacting from the
 * second season, so a new club gets one gentle year to learn the ropes.
 */
export const aiTarget = (c: Career, tier: number): number => {
  const t = leagueLevel(tier);
  if (tier !== c.tier || (tier === 0 && c.season === 1)) return t;
  return Math.max(t, Math.min(t + 12, teamOvr(c, playerTeam(c)) + 3));
};
/** Rival clubs train too: during the season they close in on their target every week. */
const developRivals = (c: Career): void => {
  const target = aiTarget(c, c.tier);
  for (const id of c.tiers[c.tier] ?? []) {
    const team = c.teams[id];
    if (!team || team.isPlayer) continue;
    for (const bid of team.roster) {
      const b = c.benders[bid];
      const gap = target + 2 - benderOvr(b);
      if (gap <= 0) continue;
      const step = Math.min(2, gap * 0.12);
      for (const s of STAT_IDS) b.stats[s] = clamp(b.stats[s] + Math.round(step * (0.5 + rand(c))), 3, 97);
    }
  }
};
export const teamOvr = (c: Career, team: Team): number => {
  const l = lineupOf(c, team);
  return l.length ? Math.round(l.reduce((s, b) => s + benderOvr(b), 0) / l.length) : 0;
};
export const wageBill = (c: Career): number =>
  playerTeam(c).roster.reduce((s, id) => s + c.benders[id].salary, 0);

export const nextFixture = (c: Career): Fixture | undefined => {
  if (c.phase === 'season') return c.fixtures.find((f) => f.week === c.week && (f.home === c.playerTeam || f.away === c.playerTeam));
  if (c.phase === 'playoffs' && c.playoff) {
    const mine = (f?: Fixture) => f && !f.result && (f.home === c.playerTeam || f.away === c.playerTeam);
    return c.playoff.semis.find(mine) ?? (mine(c.playoff.final) ? c.playoff.final : undefined);
  }
  return undefined;
};

export const seasonWeeks = (c: Career): number => Math.max(...c.fixtures.map((f) => f.week));

export const standings = (c: Career): Standing[] => {
  const table = new Map<string, Standing>();
  for (const id of leagueTeams(c)) table.set(id, { team: id, played: 0, won: 0, lost: 0, roundsFor: 0, roundsAgainst: 0, points: 0 });
  for (const f of c.fixtures) {
    if (!f.result) continue;
    const h = table.get(f.home);
    const a = table.get(f.away);
    if (!h || !a) continue;
    h.played++; a.played++;
    h.roundsFor += f.result.homeRounds; h.roundsAgainst += f.result.awayRounds;
    a.roundsFor += f.result.awayRounds; a.roundsAgainst += f.result.homeRounds;
    const win = f.result.winner === f.home ? h : a;
    const loss = win === h ? a : h;
    win.won++; loss.lost++;
    win.points += 3;
  }
  return [...table.values()].sort((x, y) =>
    y.points - x.points || (y.roundsFor - y.roundsAgainst) - (x.roundsFor - x.roundsAgainst) || y.roundsFor - x.roundsFor);
};

export const position = (c: Career): number => standings(c).findIndex((s) => s.team === c.playerTeam) + 1;

// ---------------------------------------------------------------- fixtures --

/** Double round robin via the circle method: everyone plays everyone home and away. */
const schedule = (c: Career, ids: string[]): Fixture[] => {
  const teams = [...ids];
  for (let i = teams.length - 1; i > 0; i--) {
    const j = Math.floor(rand(c) * (i + 1));
    [teams[i], teams[j]] = [teams[j], teams[i]];
  }
  const n = teams.length;
  const rounds: [string, string][][] = [];
  const rot = teams.slice(1);
  for (let r = 0; r < n - 1; r++) {
    const ring = [teams[0], ...rot];
    const pairs: [string, string][] = [];
    for (let k = 0; k < n / 2; k++) {
      const a = ring[k];
      const b = ring[n - 1 - k];
      pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    rot.unshift(rot.pop()!);
  }
  const fixtures: Fixture[] = [];
  rounds.forEach((pairs, r) => pairs.forEach(([home, away]) => fixtures.push({ week: r + 1, home, away })));
  rounds.forEach((pairs, r) => pairs.forEach(([home, away]) => fixtures.push({ week: r + n, home: away, away: home })));
  return fixtures;
};

// --------------------------------------------------------------- results --

export interface MatchReport {
  homeRounds: number;
  awayRounds: number;
  winner: 'home' | 'away';
  mvp?: string;
  box: { bender: string; damage: number; taken?: number; knockouts: number; pushes: number; parries: number; ringOuts?: number; stands?: number; armies?: number }[];
  played: 'live' | 'watched' | 'sim';
  highlights: string[];
}

export interface Reward {
  kind: 'money' | 'fans' | 'xp' | 'level' | 'morale' | 'injury' | 'sponsor' | 'streak' | 'hype' | 'news' | 'trophy' | 'promotion' | 'relegation';
  label: string;
  amount?: number;
  bender?: string;
  good: boolean;
}

/** Fast strength-based result for matches the player is not in. */
const fastResult = (c: Career, f: Fixture): void => {
  const h = teamOvr(c, c.teams[f.home]) + 2 + (rand(c) - 0.5) * 18;
  const a = teamOvr(c, c.teams[f.away]) + (rand(c) - 0.5) * 18;
  const homeWins = h >= a;
  const roll = rand(c);
  const loserRounds = roll < 0.3 ? 2 : roll < 0.65 ? 1 : 0;
  f.result = {
    winner: homeWins ? f.home : f.away,
    homeRounds: homeWins ? 3 : loserRounds,
    awayRounds: homeWins ? loserRounds : 3,
    played: 'sim',
  };
};

const growBender = (c: Career, b: Bender, xp: number, rewards: Reward[]): void => {
  b.xp += Math.round(xp * (1 + 0.15 * tg(b, 'learner')) * (1 + lvl(c, 'dojo') * 0.08));
  while (b.xp >= xpToLevel(b.level)) {
    b.xp -= xpToLevel(b.level);
    b.level += 1;
    const gains: string[] = [];
    for (let n = 0; n < 2; n++) {
      const s = pick(c, STAT_IDS);
      if (raiseStat(b, s, 1 + Math.floor(rand(c) * 2))) gains.push(s);
    }
    rewards.push({ kind: 'level', label: `${display(b)} reached level ${b.level}!`, bender: b.id, good: true });
  }
};

export const xpToLevel = (level: number): number => 60 + level * 25;

/** Raises a stat, slowing hard as the bender nears their potential. Returns false when capped. */
export const raiseStat = (b: Bender, s: StatId, amount: number): boolean => {
  const avg = STAT_IDS.reduce((t, k) => t + b.stats[k], 0) / STAT_IDS.length;
  const room = b.potential - avg;
  const scale = room > 8 ? 1 : room > 0 ? 0.5 : 0.15;
  const gain = amount * scale;
  const whole = Math.floor(gain) + (Math.random() < gain % 1 ? 1 : 0);
  if (whole <= 0 || b.stats[s] >= 99) return false;
  b.stats[s] = Math.min(99, b.stats[s] + whole);
  return true;
};

export const display = (b: Bender): string => (b.nickname ? `"${b.nickname}"` : b.name.split(' ')[0]);

/**
 * Records the player's match and plays out the rest of the week. Returns the
 * rewards for the reveal screen, in the order they should be shown.
 */
/**
 * A 0–10 match rating: damage measured against the average on the deck, plus
 * knockouts, pushes and parries, minus being knocked out; a nudge for the win
 * and the MVP. 6.0 is a solid night.
 */
export const matchRating = (line: MatchReport['box'][number], avgDamage: number, won: boolean, mvp: boolean): number => {
  const r = 3.2 + 2.2 * (line.damage / Math.max(1, avgDamage)) + line.knockouts * 0.9 + line.pushes * 0.15 + line.parries * 0.1
    - (line.ringOuts ?? 0) * 0.6 + (won ? 0.6 : 0) + (mvp ? 0.6 : 0) + (line.stands ?? 0) * 0.8 + (line.armies ?? 0) * 0.5;
  return Math.round(Math.max(0, Math.min(10, r)) * 10) / 10;
};

const logMatchLine = (c: Career, b: Bender, fixture: Fixture, report: MatchReport, line: MatchReport['box'][number], won: boolean, mvp: boolean): void => {
  const home = fixture.home === c.playerTeam;
  const avg = report.box.reduce((s, x) => s + x.damage, 0) / Math.max(1, report.box.length);
  const rating = matchRating(line, avg, won, mvp);
  const k = b.career;
  k.damage = (k.damage ?? 0) + line.damage;
  k.taken = (k.taken ?? 0) + (line.taken ?? 0);
  k.parries = (k.parries ?? 0) + line.parries;
  k.ringOuts = (k.ringOuts ?? 0) + (line.ringOuts ?? 0);
  k.ratingSum = (k.ratingSum ?? 0) + rating;
  k.rated = (k.rated ?? 0) + 1;
  const entry: MatchLine = {
    season: c.season, week: c.week, opponent: c.teams[home ? fixture.away : fixture.home]?.name ?? '?', won,
    score: home ? `${report.homeRounds}–${report.awayRounds}` : `${report.awayRounds}–${report.homeRounds}`,
    damage: line.damage, taken: line.taken ?? 0, knockouts: line.knockouts, pushes: line.pushes, parries: line.parries, ringOuts: line.ringOuts ?? 0,
    rating, mvp, stands: line.stands ?? 0, armies: line.armies ?? 0,
  };
  if (!k.best || rating > k.best.rating) k.best = entry;
  k.log = [entry, ...(k.log ?? [])].slice(0, 20);
};

export const recordPlayerMatch = (c: Career, fixture: Fixture, report: MatchReport): Reward[] => {
  const rewards: Reward[] = [];
  const team = playerTeam(c);
  const home = fixture.home === c.playerTeam;
  const won = (report.winner === 'home') === home;
  const league = LEAGUES[c.tier];
  const playoffs = c.phase === 'playoffs';

  fixture.result = {
    winner: report.winner === 'home' ? fixture.home : fixture.away,
    homeRounds: report.homeRounds,
    awayRounds: report.awayRounds,
    mvp: report.mvp,
    played: report.played,
  };

  c.stats.matches += 1;
  if (won) c.stats.wins += 1;
  grantSkillPoints(c, won ? 2 : 1);
  noteRivalry(c, fixture, won, report);
  boardAfterMatch(c, home ? fixture.away : fixture.home, won, lineupOf(c, team).map((b) => b.age));
  c.streak = won ? Math.max(1, c.streak + 1) : Math.min(-1, c.streak - 1);

  // Money: prize, gate (home games), and a flat appearance fee.
  const prize = Math.round((won ? league.prize : league.prize * 0.3) * (playoffs ? 1.8 : 1));
  const gate = home ? Math.round(league.ticket * (1 + c.fans / 1500) * (1 + [0, 0.25, 0.5, 0.7, 1, 1.25][lvl(c, 'arena')])) : 0;
  rewards.push({ kind: 'money', label: won ? 'Victory purse' : 'Appearance fee', amount: prize, good: true });
  if (gate) rewards.push({ kind: 'money', label: 'Ticket sales', amount: gate, good: true });
  c.money += prize + gate;
  addLedger(c, 'Prize money', prize);
  addLedger(c, 'Ticket sales', gate);
  drillPlaybook(team, hasNode(team, 'm1') ? 30 : 20);

  // Fans and hype.
  const lineup = lineupOf(c, team);
  const darling = lineup.filter((b) => b.quirks.includes('hype')).length;
  const showboats = lineup.filter((b) => b.quirks.includes('showboat')).length;
  const flawless = won && Math.min(report.homeRounds, report.awayRounds) === 0;
  const showman = lineup.reduce((s, b) => s + 0.1 * tg(b, 'showman'), 0);
  const prestigeFans = 1 + prestigeOf(c).level * 0.08;
  const fanGain = won
    ? Math.round((12 + c.tier * 20 + (flawless ? 10 : 0)) * (1 + darling * 0.5) * (1 + c.hype / 200) * Math.max(0.4, 1 + showman) * prestigeFans)
    : -Math.round(3 + c.tier * 4);
  c.fans = Math.max(10, c.fans + fanGain);
  rewards.push({ kind: 'fans', label: won ? 'New fans' : 'Fans lost', amount: fanGain, good: fanGain >= 0 });
  const hypeGain = won ? 6 + showboats * 4 + Math.max(0, c.streak - 1) * 2 + (lvl(c, 'media') >= 4 ? 3 : 0) : -5;
  c.hype = clamp(c.hype + hypeGain, 0, 100);
  if (c.streak >= 3) rewards.push({ kind: 'streak', label: `${c.streak}-match win streak!`, amount: c.streak, good: true });

  // Benders: xp, morale, fatigue, injuries, career lines.
  for (const b of lineup) {
    const line = report.box.find((x) => x.bender === b.id);
    const mvp = report.mvp === b.id;
    b.career.matches += 1;
    if (won) b.career.wins += 1;
    if (line) { b.career.knockouts += line.knockouts; b.career.pushes += line.pushes; }
    if (mvp) b.career.mvps += 1;
    if (line) logMatchLine(c, b, fixture, report, line, won, mvp);
    // Winning a round alone is the stuff of legend: a story, a lift in mood, and a little extra for the Clutch.
    const stands = line?.stands ?? 0;
    const armies = line?.armies ?? 0;
    if (stands) {
      b.career.stands = (b.career.stands ?? 0) + stands;
      b.career.armies = (b.career.armies ?? 0) + armies;
      const opp = c.teams[home ? fixture.away : fixture.home].name;
      if (armies) news(c, `${display(b)} beat all three of ${opp} ALONE to win a round. Nobody in the stands will forget it.`, 'good', 'club', 'ONE-MAN ARMY');
      else news(c, `${display(b)} won a round ALONE against ${opp}. The Gazette is calling it the Last Stand of the season.`, 'good', 'club', 'LAST STAND HERO');
    }
    const xp = Math.round(25 + (won ? 20 : 0) + (mvp ? 25 : 0) + (line ? line.knockouts * 8 + line.pushes * 3 : 0) + stands * 15);
    rewards.push({ kind: 'xp', label: `${display(b)}${mvp ? ' — MVP!' : ''}`, amount: xp, bender: b.id, good: true });
    growBender(c, b, xp, rewards);
    b.morale = clamp(b.morale + moraleSwing(b, (won ? 6 : -5) + (mvp ? 6 : 0) + stands * (b.quirks.includes('clutch') ? 6 : 4)), 5, 100);
    b.fatigue = clamp(b.fatigue + Math.round(18 * (1 - 0.15 * tg(b, 'stamina')) * (1 - [0, 0.06, 0.06, 0.18, 0.18, 0.3][lvl(c, 'canteen')])), 0, 100);
    const risk = (0.02 + Math.max(0, b.fatigue - 55) / 300) * (b.quirks.includes('lucky') ? 0.5 : 1) * (1 - lvl(c, 'medic') * 0.18) * Math.max(0.2, 1 - 0.22 * tg(b, 'durability'));
    if (rand(c) < risk) {
      b.injuredWeeks = 1 + Math.floor(rand(c) * 3);
      rewards.push({ kind: 'injury', label: `${display(b)} ${pick(c, INJURIES)} (${b.injuredWeeks} wk)`, bender: b.id, good: false });
    }
  }
  // The other side's heroes go in their books too, and it stings.
  for (const id of c.teams[home ? fixture.away : fixture.home].roster) {
    const line = report.box.find((x) => x.bender === id);
    const b = c.benders[id];
    if (!b || !line?.stands) continue;
    b.career.stands = (b.career.stands ?? 0) + line.stands;
    b.career.armies = (b.career.armies ?? 0) + (line.armies ?? 0);
    news(c, `${display(b)} won a round alone against us${line.armies ? ', all three of us' : ''}. The dressing room is very quiet.`, 'bad', 'match', line.armies ? 'ONE-MAN ARMY STUNS US' : 'BEATEN BY ONE');
  }
  squadAfterMatch(c, won);
  recordsAfterMatch(c, fixture, report, won);
  // Bench rests.
  for (const id of team.roster) {
    const b = c.benders[id];
    if (!lineup.includes(b)) b.fatigue = clamp(b.fatigue - 25, 0, 100);
  }

  // Sponsors.
  for (const s of c.sponsors) {
    if (s.done) continue;
    const kos = report.box.filter((x) => lineup.some((b) => b.id === x.bender)).reduce((t, x) => t + x.knockouts, 0);
    const pushes = report.box.filter((x) => lineup.some((b) => b.id === x.bender)).reduce((t, x) => t + x.pushes, 0);
    if (s.kind === 'wins' && won) s.progress += 1;
    if (s.kind === 'kos') s.progress += kos;
    if (s.kind === 'pushes') s.progress += pushes;
    if (s.kind === 'flawless' && flawless) s.progress += 1;
    if (s.kind === 'streak') s.progress = Math.max(s.progress, c.streak);
    if (s.kind === 'noElement' && won && !lineup.some((b) => b.element === 'fire')) s.progress += 1;
    if (s.progress >= s.target) {
      s.done = true;
      c.money += s.reward;
      addLedger(c, 'Sponsors', s.reward);
      rewards.push({ kind: 'sponsor', label: `${s.name} paid out!`, amount: s.reward, good: true });
    }
  }
  c.sponsors = c.sponsors.filter((s) => !s.done);

  if (c.phase === 'season') {
    for (const f of c.fixtures) if (f.week === c.week && !f.result) fastResult(c, f);
  }
  const me = home ? report.homeRounds : report.awayRounds;
  const them = home ? report.awayRounds : report.homeRounds;
  const hero = [...report.box].filter((x) => lineup.some((b) => b.id === x.bender) && x.stands)
    .sort((a, b) => (b.armies ?? 0) - (a.armies ?? 0) || (b.stands ?? 0) - (a.stands ?? 0))[0];
  fileMatchStory(c, fixture, won, me, them, report.mvp, hero && { id: hero.bender, army: !!hero.armies });
  return rewards;
};

/** Head-to-head bookkeeping for the pre-match show. */
const noteRivalry = (c: Career, fixture: Fixture, won: boolean, report: MatchReport): void => {
  const home = fixture.home === c.playerTeam;
  const opponent = home ? fixture.away : fixture.home;
  const mine = home ? report.homeRounds : report.awayRounds;
  const theirs = home ? report.awayRounds : report.homeRounds;
  const playoffs = c.phase === 'playoffs';
  const mvp = report.mvp ? c.benders[report.mvp] : undefined;
  const mvpName = mvp ? display(mvp) : undefined;
  c.rivals ??= {};
  const r = (c.rivals[opponent] ??= { won: 0, lost: 0, heat: 0 });
  if (won) r.won += 1; else r.lost += 1;
  // Close games, playoff games and defeats are what make a grudge.
  r.heat = Math.min(10, r.heat + 1 + (Math.abs(mine - theirs) <= 1 ? 1 : 0) + (playoffs ? 2 : 0) + (won ? 0 : 1));
  r.last = { season: c.season, won, mine, theirs, mvp: mvpName, playoffs };
  c.lastMatch = { opponent, won, mine, theirs, mvp: mvpName, season: c.season, week: c.week };
};

/** Morale changes, with bad news softened (or sharpened) by Temperament. */
export const moraleSwing = (b: Bender, delta: number): number => (delta < 0 ? Math.round(delta * Math.max(0.2, 1 - 0.2 * tg(b, 'temper'))) : delta);

const INJURIES = [
  'pulled a chi muscle', 'stubbed a toe on a boulder', 'singed their eyebrows off', 'swallowed a lot of pool water',
  'got a cabbage to the face', 'sprained a wrist mid-pose', 'bent their own spine a bit',
];

// ------------------------------------------------------------- the week --

/**
 * Ends the week after the player's match: pays wages, recovers fatigue and
 * injuries, tops up training points and advances the calendar into playoffs
 * or the off-season when the fixtures run out.
 */
export const advanceWeek = (c: Career): Reward[] => {
  const rewards: Reward[] = [];
  const wages = wageBill(c);
  c.money -= wages;
  addLedger(c, 'Wages', -wages);
  rewards.push({ kind: 'money', label: 'Wages paid', amount: -wages, good: false });
  const running = Math.round(upkeep(c));
  if (running) {
    c.money -= running;
    addLedger(c, 'Facility upkeep', -running);
    rewards.push({ kind: 'money', label: 'Facility upkeep', amount: -running, good: false });
  }
  const merch = merchIncome(c);
  if (merch) {
    c.money += merch;
    addLedger(c, 'Merchandise', merch);
    rewards.push({ kind: 'money', label: 'Merch sales', amount: merch, good: true });
  }
  const roster = playerTeam(c).roster.map((id) => c.benders[id]);
  // Leaders lift everyone else; bad leaders start arguments in the huddle.
  const leadership = roster.reduce((s, b) => s + tg(b, 'leader'), 0);
  const food = [0, 0, 1, 1, 2, 3][lvl(c, 'canteen')];
  for (const b of roster) {
    if (b.injuredWeeks > 0) b.injuredWeeks -= 1;
    b.morale = clamp(b.morale + food + moraleSwing(b, leadership - tg(b, 'leader')), 5, 100);
    b.fatigue = clamp(b.fatigue - (b.quirks.includes('snacker') ? 20 : 10) - lvl(c, 'medic') * 4, 0, 100);
    if (b.quirks.includes('lucky') && rand(c) < 0.15) {
      const coins = 10 + Math.floor(rand(c) * 30);
      c.money += coins;
      addLedger(c, 'Lucky finds', coins);
      rewards.push({ kind: 'money', label: `${display(b)} found coins in the pool`, amount: coins, good: true });
    }
  }
  c.trainingPoints = Math.min(10, c.trainingPoints + 3 + [0, 0, 1, 1, 2, 2][lvl(c, 'gym')] + (hasNode(playerTeam(c), 'b1') ? 1 : 0));
  if (c.money < 0) {
    c.hype = clamp(c.hype - 8, 0, 100);
    for (const id of playerTeam(c).roster) c.benders[id].morale = clamp(c.benders[id].morale - 6, 5, 100);
    news(c, 'Payday bounced. The benders are eating rice for every meal and they are not happy.', 'bad', 'money', 'CLUB IN THE RED');
  }
  if (c.phase === 'season') developRivals(c);
  boardWeek(c);
  squadWeek(c, rewards);
  marketWeek(c, rewards);
  randomEvent(c, rewards);
  fileWeeklyRoundup(c, c.week);
  c.lastLedger = c.weekLedger ?? {};
  c.weekLedger = {};

  if (c.phase === 'season') {
    if (c.week >= seasonWeeks(c)) startPlayoffs(c, rewards);
    else c.week += 1;
  }
  if (c.sponsors.length === 0 && !c.flags.sponsorOffer) c.flags.sponsorOffer = true;
  return rewards;
};

const randomEvent = (c: Career, rewards: Reward[]): void => {
  if (rand(c) > 0.35) return;
  const roster = playerTeam(c).roster.map((id) => c.benders[id]);
  const b = pick(c, roster);
  const events: (() => void)[] = [
    () => { c.fans += 15; news(c, `${display(b)} rescued a cat-owl from a tree. +15 fans.`, 'funny'); },
    () => { b.morale = clamp(b.morale + 10, 5, 100); news(c, `${display(b)} won a dumpling-eating contest. Morale up!`, 'funny'); },
    () => { c.money += 40; addLedger(c, 'Lucky finds', 40); news(c, `A local noodle shop paid 40 coins to name a soup after ${display(b)}.`, 'good'); rewards.push({ kind: 'money', label: 'Soup royalties', amount: 40, good: true }); },
    () => { b.fatigue = clamp(b.fatigue + 15, 0, 100); news(c, `${display(b)} stayed up all night practising poses. Exhausted.`, 'bad'); },
    () => { c.hype = clamp(c.hype + 8, 0, 100); news(c, `A street mural of the ${playerTeam(c).mascot} appeared overnight. Hype rising!`, 'good'); },
    () => { b.morale = clamp(b.morale + moraleSwing(b, -8), 5, 100); news(c, `${display(b)} read the newspaper ratings. Bad idea.`, 'bad'); },
    () => { c.fans += 25; news(c, `${display(b)} signed autographs for three hours at the fish market. +25 fans.`, 'good', 'club'); },
    () => { b.fatigue = clamp(b.fatigue - 20, 0, 100); news(c, `${display(b)} discovered napping. Feels brand new.`, 'funny'); },
    () => { const t = traitsOf(b)[0]; news(c, `Teammates say ${display(b)}'s ${TRAITS[t.id].name} is "${gradeLetter(t.grade)}-grade, honestly". ${t.grade >= 3 ? TRAITS[t.id].high : TRAITS[t.id].low}`, 'funny', 'gossip'); },
  ];
  pick(c, events)();
};

const startPlayoffs = (c: Career, rewards: Reward[]): void => {
  const table = standings(c);
  const top = table.slice(0, 4).map((s) => s.team);
  c.phase = 'playoffs';
  c.playoff = {
    semis: [
      { week: 99, home: top[0], away: top[3] },
      { week: 99, home: top[1], away: top[2] },
    ],
  };
  const pos = table.findIndex((s) => s.team === c.playerTeam) + 1;
  if (pos <= 4) {
    news(c, `PLAYOFFS! ${playerTeam(c).name} finish #${pos} and are into the semi-finals!`, 'good', 'league', 'INTO THE PLAYOFFS!');
    rewards.push({ kind: 'news', label: `Finished #${pos} — PLAYOFFS!`, good: true });
  } else {
    news(c, `${playerTeam(c).name} finish #${pos}. No playoffs this year.`, 'bad', 'league', `SEASON OVER FOR THE ${playerTeam(c).mascot.toUpperCase()}`);
    rewards.push({ kind: 'news', label: `Finished #${pos} — missed the playoffs`, good: false });
    resolvePlayoffsWithoutPlayer(c);
  }
};

/** Sims any playoff matches the player is not in. Call after the player's playoff match. */
export const progressPlayoffs = (c: Career): Reward[] => {
  const rewards: Reward[] = [];
  const p = c.playoff;
  if (!p || c.phase !== 'playoffs') return rewards;
  for (const s of p.semis) if (!s.result) {
    if (s.home === c.playerTeam || s.away === c.playerTeam) return rewards;
    fastResult(c, s);
  }
  if (!p.final) {
    p.final = { week: 100, home: p.semis[0].result!.winner, away: p.semis[1].result!.winner };
    const inFinal = p.final.home === c.playerTeam || p.final.away === c.playerTeam;
    const out = p.semis.some((s) => s.result && (s.home === c.playerTeam || s.away === c.playerTeam) && s.result.winner !== c.playerTeam);
    if (inFinal) rewards.push({ kind: 'news', label: 'Into the FINAL!', good: true });
    else if (out) { fastResult(c, p.final); }
    else return rewards;
  }
  if (p.final.result) {
    p.champion = p.final.result.winner;
    rewards.push(...endSeason(c));
  }
  return rewards;
};

const resolvePlayoffsWithoutPlayer = (c: Career): void => {
  const p = c.playoff!;
  for (const s of p.semis) fastResult(c, s);
  p.final = { week: 100, home: p.semis[0].result!.winner, away: p.semis[1].result!.winner };
  fastResult(c, p.final);
  p.champion = p.final.result!.winner;
};

export const seasonOver = (c: Career): boolean => c.phase === 'offseason';

// ---------------------------------------------------------- off-season --

/** Promotion, relegation, ageing, AI churn. Moves the career into the off-season. */
export const endSeason = (c: Career): Reward[] => {
  const rewards: Reward[] = [];
  const table = standings(c);
  const champion = c.playoff?.champion;
  const pos = table.findIndex((s) => s.team === c.playerTeam) + 1;
  const league = LEAGUES[c.tier];
  const tier0 = c.tier;
  const awards = seasonAwards(c, table);

  if (champion === c.playerTeam) {
    const title = `${league.name} Champions`;
    c.trophies.push({ season: c.season, tier: c.tier, title });
    grantSkillPoints(c, 3);
    c.money += league.prize * 3;
    c.fans += 60 + c.tier * 200;
    rewards.push({ kind: 'trophy', label: `🏆 ${title}!`, amount: league.prize * 3, good: true });
    news(c, `CHAMPIONS! ${playerTeam(c).name} lift the ${league.short} trophy!`, 'good', 'league', 'CHAMPIONS!!!');
  } else if (champion) {
    const t = c.teams[champion];
    t.trophies = (t.trophies ?? 0) + 1;
    news(c, `${t.name} are the ${league.short} champions.`, 'neutral', 'league', `${t.mascot.toUpperCase()} WIN THE ${league.short.toUpperCase()}`);
  }

  // Across every boundary the top two of the lower tier swap with the bottom
  // two of the upper one, so each league always keeps its size.
  const rankings = c.tiers.map((ids, t) =>
    t === c.tier ? orderForTier(c, table.map((s) => s.team), champion) : orderBySimulatedSeason(c, ids));
  const moves: { team: string; from: number; to: number }[] = [];
  for (let t = 0; t < c.tiers.length - 1; t++) {
    rankings[t].slice(0, 2).forEach((team) => moves.push({ team, from: t, to: t + 1 }));
    rankings[t + 1].slice(-2).forEach((team) => moves.push({ team, from: t + 1, to: t }));
  }
  for (const m of moves) {
    c.tiers[m.from] = c.tiers[m.from].filter((id) => id !== m.team);
    c.tiers[m.to].push(m.team);
  }
  const mine = moves.find((m) => m.team === c.playerTeam);
  if (mine) {
    c.tier = mine.to;
    if (mine.to > mine.from) {
      rewards.push({ kind: 'promotion', label: `PROMOTED to the ${LEAGUES[c.tier].name}!`, good: true });
      news(c, `PROMOTION! Welcome to the ${LEAGUES[c.tier].name}.`, 'good', 'league', 'PROMOTED!');
      c.money += 200 * (c.tier + 1);
      grantSkillPoints(c, 3);
      c.hype = clamp(c.hype + 20, 0, 100);
    } else {
      rewards.push({ kind: 'relegation', label: `Relegated to the ${LEAGUES[c.tier].name}`, good: false });
      news(c, `Relegated. The fish market welcomes you back.`, 'bad', 'league', 'RELEGATED');
    }
  } else if (pos > 0) {
    rewards.push({ kind: 'news', label: `Season ${c.season} finished #${pos}`, good: pos <= 3 });
  }
  if (c.tier > c.best.tier) c.best = { tier: c.tier, season: c.season };
  const moved = mine ? (mine.to > mine.from ? 'up' : 'down') : null;
  boardReview(c, tier0, pos, moved, champion === c.playerTeam, rewards);
  fileSeason(c, { season: c.season, tier: tier0, pos, moved, champion: champion ? c.teams[champion].name : undefined, trophy: champion === c.playerTeam, grade: c.board?.verdicts[c.board.verdicts.length - 1]?.grade }, awards, table, rewards);

  // Ageing: young benders grow, old ones fade, and every AI squad is refreshed toward its tier.
  for (const b of Object.values(c.benders)) {
    b.age += 1;
    if (b.age >= 31) for (const s of STAT_IDS) b.stats[s] = Math.max(1, b.stats[s] - Math.floor(rand(c) * 3));
    b.fatigue = 0;
    b.injuredWeeks = 0;
  }
  c.dilemma = undefined;
  aiMarket(c);
  for (const ids of c.tiers) for (const id of ids) if (id !== c.playerTeam) refreshAiTeam(c, c.teams[id]);
  closeContracts(c);
  offseasonBids(c);

  c.phase = 'offseason';
  refreshProspects(c, 8);
  // Youth academy graduates: free, young, raw, with real upside.
  const kids = [0, 1, 1, 2, 2, 3][lvl(c, 'academy')];
  for (let k = 0; k < kids; k++) {
    const b = makeBender(c.rng, nextId(c, 'b'), { base: LEAGUES[c.tier].base - 10 + rand(c) * 8, spread: 6, age: 15 + Math.floor(rand(c) * 3) });
    b.potential = Math.min(97, Math.max(b.potential, benderOvr(b) + 20 + lvl(c, 'academy') * 6 + Math.floor(rand(c) * 10)));
    c.prospects.unshift({ bender: b, scouted: 2, askingFee: 0 });
  }
  if (kids) news(c, `The youth academy has ${kids} graduate${kids > 1 ? 's' : ''} ready to sign for free.`, 'good', 'club', 'ACADEMY GRADUATES');
  return rewards;
};

const orderForTier = (_c: Career, table: string[], champion?: string): string[] =>
  champion ? [champion, ...table.filter((id) => id !== champion)] : table;

const orderBySimulatedSeason = (c: Career, ids: string[]): string[] =>
  [...ids].sort((a, b) => teamOvr(c, c.teams[b]) + (rand(c) - 0.5) * 14 - (teamOvr(c, c.teams[a]) + (rand(c) - 0.5) * 14));

/** Squads change in the market (see market.ts); here the coaching staff reshuffle. */
const refreshAiTeam = (c: Career, team: Team): void => {
  team.tactics.aggression = clamp(team.tactics.aggression + Math.round((rand(c) - 0.5) * 20), 20, 85);
  // A new manager now and then brings a new house style.
  if (rand(c) < 0.3) team.tactics.styleSeed = String(c.season);
};

/** Older saves had six clubs per league; bring every tier up to the current size. */
const topUpTiers = (c: Career): void => {
  const used = new Set(Object.values(c.teams).flatMap((t) => [t.city, t.mascot]));
  c.tiers.forEach((ids, tier) => {
    while (ids.length < TEAMS_PER_LEAGUE) {
      const team = makeTeam(c.rng, nextId(c, 't'), used);
      for (let k = 0; k < 4; k++) {
        const b = makeBender(c.rng, nextId(c, 'b'), { base: aiTarget(c, tier) + (rand(c) - 0.5) * 6, spread: LEAGUES[tier].spread * 0.6 });
        c.benders[b.id] = b;
        team.roster.push(b.id);
      }
      clubIdentity(c, team);
      c.teams[team.id] = team;
      ids.push(team.id);
      if (tier === c.tier) news(c, `${team.name} join the ${LEAGUES[tier].name} as the league expands!`, 'neutral', 'league', 'LEAGUE EXPANDS');
    }
  });
};

/** From the off-season into a new year. */
export const startNewSeason = (c: Career): void => {
  if (c.board?.ultimatum) resolveUltimatum(c, 'cuts');
  c.season += 1;
  c.week = 1;
  c.phase = 'season';
  c.playoff = undefined;
  topUpTiers(c);
  c.fixtures = schedule(c, c.tiers[c.tier]);
  c.bids = [];
  pruneBenders(c);
  c.ledger = {};
  c.streak = 0;
  c.trainingPoints = Math.max(c.trainingPoints, 4);
  openSeasonContracts(c);
  setObjectives(c);
  news(c, `Season ${c.season} of the ${LEAGUES[c.tier].name} begins! ${seasonWeeks(c)} weeks, ${c.tiers[c.tier].length} clubs, one trophy.`, 'neutral', 'league', `SEASON ${c.season} KICKS OFF`);
};

// -------------------------------------------------------------- training --

export type Drill = 'dodge' | 'target' | 'meditate' | 'fire' | 'water' | 'earth' | 'air' | 'rest';
/** Signature drills: only benders of that element can run them, and they train harder. */
export const SIGNATURE_DRILLS: Record<ElementId, Exclude<Drill, 'rest'>> = { fire: 'fire', water: 'water', earth: 'earth', air: 'air' };
const SIGNATURE_BONUS = 1.25;
export const DRILLS: Record<Exclude<Drill, 'rest'>, { name: string; stats: [StatId, StatId]; blurb: string }> = {
  fire: { name: 'Furnace Control', stats: ['power', 'chi'], blurb: 'Hold the flame in the sweet spot. Builds Power & Chi.' },
  water: { name: 'Current Rider', stats: ['accuracy', 'composure'], blurb: 'Ride the winding stream. Builds Accuracy & Composure.' },
  earth: { name: 'Stone Stomp', stats: ['power', 'reflexes'], blurb: 'Stomp the stones on the beat. Builds Power & Reflexes.' },
  air: { name: 'Sky Rings', stats: ['speed', 'reflexes'], blurb: 'Glide through the rings. Builds Speed & Reflexes.' },
  dodge: { name: 'Boulder Dodge', stats: ['reflexes', 'speed'], blurb: 'Dodge falling boulders. Builds Reflexes & Speed.' },
  target: { name: 'Target Smash', stats: ['accuracy', 'power'], blurb: 'Smash the targets. Builds Accuracy & Power.' },
  meditate: { name: 'Breath Rhythm', stats: ['chi', 'composure'], blurb: 'Breathe on the beat. Builds Chi & Composure.' },
};

export interface TrainingResult { gains: Partial<Record<StatId, number>>; fatigue: number; injury?: number; text: string }

/** Applies a drill. `score` is 0..1 from the mini-game. */
export const train = (c: Career, benderId: string, drill: Drill, score: number): TrainingResult => {
  const b = c.benders[benderId];
  if (drill === 'rest') {
    b.fatigue = clamp(b.fatigue - 35, 0, 100);
    b.morale = clamp(b.morale + 8, 5, 100);
    c.trainingPoints -= 1;
    return { gains: {}, fatigue: -35, text: `${display(b)} napped in a hammock. Fatigue down, morale up.` };
  }
  const def = DRILLS[drill];
  const signature = SIGNATURE_DRILLS[b.element] === drill ? SIGNATURE_BONUS : 1;
  const mult = signature * (1 + lvl(c, 'gym') * 0.2) * (b.quirks.includes('gymrat') ? 1.4 : 1) * (b.quirks.includes('lazy') ? 0.65 : 1) * Math.max(0.4, 1 + 0.12 * tg(b, 'work')) * (hasNode(playerTeam(c), 'b3') ? 1.25 : 1);
  const gains: Partial<Record<StatId, number>> = {};
  def.stats.forEach((s, i) => {
    const before = b.stats[s];
    const amount = (i === 0 ? 3.2 : 1.8) * (0.35 + score * 0.9) * mult;
    raiseStat(b, s, amount);
    raiseStat(b, s, 0);
    if (b.stats[s] > before) gains[s] = b.stats[s] - before;
  });
  const tire = Math.round(14 * (b.quirks.includes('gymrat') ? 1.3 : 1) * (1 - 0.15 * tg(b, 'stamina')) * (hasNode(playerTeam(c), 'b2') ? 0.7 : 1));
  b.fatigue = clamp(b.fatigue + tire, 0, 100);
  c.trainingPoints -= 1;
  let injury: number | undefined;
  if (b.fatigue > 70 && rand(c) < (b.fatigue - 70) / 100) {
    injury = 1 + Math.floor(rand(c) * 2);
    b.injuredWeeks = Math.max(b.injuredWeeks, injury);
  }
  const total = Object.values(gains).reduce((s, v) => s + (v ?? 0), 0);
  const text = total === 0
    ? `${display(b)} trained hard but hit a wall. Maybe they've peaked?`
    : score > 0.8 ? `Outstanding session from ${display(b)}!` : score > 0.45 ? `Solid work from ${display(b)}.` : `${display(b)} mostly fell over. Still learned something.`;
  return { gains, fatigue: tire, injury, text };
};

/** Auto sessions skip the mini-game and train at a steady C grade. */
export const AUTO_SCORE = 0.5;

/** Auto-Pilot on the Body branch lifts auto sessions to a B grade. */
export const autoScore = (c: Career): number => hasNode(playerTeam(c), 'b4') ? 0.7 : AUTO_SCORE;

export interface AutoSession { benderId: string; drill: Drill; result: TrainingResult }

/**
 * Spends every training point without injury risk: spreads sessions evenly
 * across the healthy squad, rests anyone near the fatigue danger line, and
 * picks each bender's most useful drill (weakest stats, signature bonus).
 */
export const autoTrain = (c: Career, ids: string[]): AutoSession[] => {
  const sessions: AutoSession[] = [];
  const count: Record<string, number> = {};
  while (c.trainingPoints > 0) {
    const pool = ids.map((id) => c.benders[id]).filter((b) => b && b.injuredWeeks <= 0);
    if (!pool.length) break;
    const fresh = pool.filter((b) => b.fatigue + 14 <= 70);
    let b: Bender, drill: Drill;
    if (fresh.length) {
      b = fresh.sort((x, y) => (count[x.id] ?? 0) - (count[y.id] ?? 0) || x.fatigue - y.fatigue)[0];
      const value = (d: Exclude<Drill, 'rest'>) =>
        DRILLS[d].stats.reduce((s, st, i) => s + (100 - b.stats[st]) * (i === 0 ? 1.6 : 1), 0) * (SIGNATURE_DRILLS[b.element] === d ? SIGNATURE_BONUS : 1);
      const options: Exclude<Drill, 'rest'>[] = [SIGNATURE_DRILLS[b.element], 'dodge', 'target', 'meditate'];
      drill = options.sort((x, y) => value(y) - value(x))[0];
    } else {
      b = pool.sort((x, y) => y.fatigue - x.fatigue)[0];
      drill = 'rest';
    }
    count[b.id] = (count[b.id] ?? 0) + 1;
    sessions.push({ benderId: b.id, drill, result: train(c, b.id, drill, drill === 'rest' ? 0 : autoScore(c)) });
  }
  return sessions;
};

// --------------------------------------------------------- recruitment --

export const refreshProspects = (c: Career, count = 5): void => {
  const base = LEAGUES[c.tier].base;
  const prestige = prestigeOf(c).level;
  const gems = 0.12 + prestige * 0.03 + (lvl(c, 'scouting') >= 4 ? 0.08 : 0);
  count += lvl(c, 'scouting') >= 3 ? 1 : 0;
  c.prospects = Array.from({ length: count }, () => {
    const young = rand(c) < 0.65;
    const bender = makeBender(c.rng, nextId(c, 'b'), {
      base: base - 10 + rand(c) * 14 + (rand(c) < gems ? 6 : 0) + prestige * 0.5,
      spread: 8,
      age: young ? 16 + Math.floor(rand(c) * 4) : 20 + Math.floor(rand(c) * 10),
    });
    return { bender, scouted: 0, askingFee: Math.round(40 + Math.pow(benderOvr(bender) / 10, 2.3) * 9 + (bender.potential - benderOvr(bender)) * 3) };
  });
};

export const scoutCost = (c: Career): number => Math.round(30 * (1 + c.tier * 0.8) * (1 - Math.min(4, lvl(c, 'scouting')) * 0.15));

export const scout = (c: Career, index: number): boolean => {
  const p = c.prospects[index];
  const cost = scoutCost(c);
  if (!p || p.scouted >= 3 || c.money < cost) return false;
  c.money -= cost;
  p.scouted += 1 + (lvl(c, 'scouting') >= 2 ? 1 : 0);
  p.scouted = Math.min(3, p.scouted);
  return true;
};

/** What the player can see of a prospect's stat: a range that narrows with scouting. */
export const fogged = (p: { bender: Bender; scouted: number }, s: StatId): [number, number] => {
  const width = [18, 10, 5, 0][p.scouted];
  const v = p.bender.stats[s];
  const hash = (p.bender.look.face * 31 + STAT_IDS.indexOf(s) * 17) % (width + 1);
  const off = hash - width / 2;
  return [clamp(Math.round(v + off - width / 2), 1, 99), clamp(Math.round(v + off + width / 2), 1, 99)];
};

export const sign = (c: Career, index: number): string | null => {
  const p = c.prospects[index];
  const team = playerTeam(c);
  if (!p) return 'Gone';
  if (team.roster.length >= ROSTER_MAX) return 'Roster full (6). Release someone first.';
  if (c.money < p.askingFee) return 'Not enough coins.';
  c.money -= p.askingFee;
  c.benders[p.bender.id] = p.bender;
  team.roster.push(p.bender.id);
  signContract(c, p.bender);
  c.prospects.splice(index, 1);
  if (p.askingFee) addLedger(c, 'Transfers', -p.askingFee);
  news(c, `${team.name} sign ${p.bender.name}${p.bender.nickname ? ` "${p.bender.nickname}"` : ''}!`, 'good', 'transfer', `${p.bender.name.toUpperCase()} SIGNS`);
  return null;
};

export const release = (c: Career, benderId: string): string | null => {
  const team = playerTeam(c);
  if (team.roster.length <= LINEUP) return 'You need at least three benders.';
  const b = c.benders[benderId];
  depart(c, b, 'released');
  news(c, `${b.name} has left the team. They took the good towels.`, 'funny', 'transfer');
  return null;
};

/** Swap two roster slots — slots 0..2 are the starting lineup. */
export const swapRoster = (c: Career, a: number, b: number): void => {
  const r = playerTeam(c).roster;
  if (a < 0 || b < 0 || a >= r.length || b >= r.length) return;
  [r[a], r[b]] = [r[b], r[a]];
};

// -------------------------------------------------------------- upgrades --

export const UPGRADES = FACILITIES;
export type UpgradeId = FacilityId;
export const upgradeCost = facilityCost;
export const UPGRADE_MAX = FACILITY_MAX;
export const buyUpgrade = buildFacility;

/** The Mentor coaches one trait up a grade, as far as the hall's level allows. */
export const mentorTrait = (c: Career, benderId: string, trait: TraitId): string | null => {
  const b = c.benders[benderId];
  const t = b && traitsOf(b).find((x) => x.id === trait);
  if (!t) return 'No such trait.';
  const cap = mentorCap(c);
  if (cap < 0) return 'Build the Mentor Hall first.';
  if (t.grade >= cap) return `The mentor can only coach up to ${gradeLetter(cap)}. Upgrade the hall.`;
  const cost = mentorCost(c, t.grade);
  if (c.money < cost.money) return `Needs ${cost.money}.`;
  if (c.trainingPoints < cost.points) return `Needs ${cost.points} training points.`;
  c.money -= cost.money;
  c.trainingPoints -= cost.points;
  addLedger(c, 'Mentor lessons', -cost.money);
  t.grade += 1;
  news(c, `${display(b)} spent the week with the old master. ${TRAITS[t.id].name} is now ${gradeLetter(t.grade)}.`, 'good', 'club');
  return null;
};

// -------------------------------------------------------------- sponsors --

const SPONSORS = [
  { name: 'Cabbage Corp', kind: 'wins', target: 2, goal: 'Win 2 matches' },
  { name: 'Uncle Pu\'s Tea Emporium', kind: 'kos', target: 6, goal: 'Knock out 6 benders' },
  { name: 'Moo-Shu Noodle Bar', kind: 'pushes', target: 15, goal: 'Push opponents back 15 zones' },
  { name: 'Flawless Fan Co.', kind: 'flawless', target: 1, goal: 'Win a match 2–0' },
  { name: 'Hot Streak Hot Sauce', kind: 'streak', target: 3, goal: 'Win 3 in a row' },
  { name: 'Fireproof Insurance', kind: 'noElement', target: 1, goal: 'Win without a firebender' },
  { name: 'Lucky Koi Lottery', kind: 'wins', target: 4, goal: 'Win 4 matches' },
  { name: 'Splash Zone Swimwear', kind: 'kos', target: 10, goal: 'Knock out 10 benders' },
] as const;

export const sponsorOffers = (c: Career): SponsorDeal[] => {
  const pool = [...SPONSORS];
  const offers: SponsorDeal[] = [];
  const seed = c.season * 31 + c.week * 7 + c.tier;
  for (let i = 0; i < 3 && pool.length; i++) {
    const s = pool.splice((seed * (i + 3)) % pool.length, 1)[0];
    const scale = (1 + c.tier * 1.4) * sponsorMult(c);
    offers.push({ id: `${s.name}-${c.season}-${c.week}`, name: s.name, goal: s.goal, kind: s.kind, target: s.target, progress: 0, reward: Math.round((60 + s.target * 30) * scale), done: false });
  }
  return offers;
};

export const takeSponsor = (c: Career, deal: SponsorDeal): void => {
  if (c.sponsors.length >= sponsorSlots(c)) return;
  c.sponsors.push(deal);
  c.flags.sponsorOffer = false;
  news(c, `${deal.name} sign on as sponsor: "${deal.goal}" for ${deal.reward} coins.`, 'good', 'money');
};

// ------------------------------------------------------------------ news --

export const news = (c: Career, text: string, tone: NewsItem['tone'], kind: NewsItem['kind'] = 'club', headline?: string): void => {
  c.news.unshift({ week: c.week, season: c.season, text, tone, kind, ...(headline ? { headline } : {}) });
  c.news = c.news.slice(0, 80);
};

export const elementsOf = (c: Career, team: Team): ElementId[] => lineupOf(c, team).map((b) => b.element);
export { PLAYABLE_ELEMENTS, QUIRKS, ovr };

/** What a technique costs to learn on the Moves screen. Ultimates are the big-ticket items. */
export const moveCost = (slot: AbilitySlot, c?: Career): { points: number; money: number } => {
  const team = c ? playerTeam(c) : undefined;
  const ult = slot === 'ultimate';
  const master = ult && hasNode(team, 's4');
  const points = ult ? (master ? 1 : 2) : hasNode(team, 's2') ? 0 : 1;
  const money = (ult ? 240 : 80) * (hasNode(team, 's1') ? 0.5 : 1) * (master ? 0.5 : 1) * (c ? 1 - lvl(c, 'dojo') * 0.15 : 1);
  return { points, money: Math.round(money) };
};

/** Spends points and money to teach a bender a move from their element's book, and equips it. */
export const learnMove = (c: Career, benderId: string, slot: AbilitySlot, moveId: string): string | null => {
  const b = c.benders[benderId];
  if (!b || !MOVE_BOOK[b.element][slot].includes(moveId)) return 'That move is not in their element.';
  if (knownMoves(b).has(moveId)) return 'They already know it.';
  if (b.injuredWeeks > 0) return 'Injured benders cannot learn new moves.';
  const cost = moveCost(slot, c);
  if (c.trainingPoints < cost.points) return `Needs ${cost.points} training point${cost.points > 1 ? 's' : ''}.`;
  if (c.money < cost.money) return `Needs $${cost.money}.`;
  c.trainingPoints -= cost.points;
  c.money -= cost.money;
  addLedger(c, 'Move lessons', -cost.money);
  b.learned = [...(b.learned ?? []), moveId];
  equipMove(c, benderId, slot, moveId);
  return null;
};

export const equipMove = (c: Career, benderId: string, slot: AbilitySlot, moveId: string): void => {
  const b = c.benders[benderId];
  if (!b || !knownMoves(b).has(moveId) || !MOVE_BOOK[b.element][slot].includes(moveId)) return;
  b.moves = { ...b.moves, [slot]: moveId };
};
