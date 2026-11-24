/**
 * The Gazette: turns results into stories. After the player's match it files
 * a match report with a headline and a quote from the MVP; at the end of each
 * week it writes the round-up for the rest of the league — upsets, sweeps,
 * streaks, the leader and a bit of gossip. Everything goes through `news`, so
 * the newspaper screen only has to lay it out.
 */
import { display, leagueTeams, lineupOf, news, standings, teamOvr } from './career';
import { benderOvr } from './ratings';
import { traitsOf, TRAITS } from './traits';
import type { Bender, Career, Fixture, Team } from './types';

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const choose = <T,>(key: string, list: readonly T[]): T => list[hash(key) % list.length];

export const paperName = (c: Career): string => `The ${c.teams[c.playerTeam].city} Gazette`;

const WIN_HEADS = [
  '{me} STUN {them}', '{me} SINK {them}', '{them} FLATTENED BY {me}', 'NO MERCY: {me} BEAT {them}',
  '{me} MAKE IT LOOK EASY', 'GLORY FOR {me}', '{them} SENT PACKING', '{me} SNATCH IT',
];
const SWEEP_HEADS = ['WHITEWASH! {me} 3–0 {them}', '{them} DIDN\'T WIN A ROUND', 'TOTAL DOMINATION'];
const CLOSE_WIN_HEADS = ['HEART ATTACK FINISH: {me} EDGE IT', 'BY A WHISKER!', 'DOWN TO THE WIRE — {me} HOLD ON'];
const CLUTCH_HEADS = ['{hero} ALONE!', 'ONE AGAINST THE WORLD: {hero}', 'LAST ONE STANDING: {hero}', '{hero} REFUSES TO FALL'];
const ARMY_HEADS = ['ONE-MAN ARMY! {hero} BEATS ALL THREE', '{hero} 1, {them} 3, {hero} WINS', 'THREE CAME, ONE STOOD: {hero}'];
const CLUTCH_QUOTES = [
  'I looked round and everyone was in the water. So I just kept going.', 'I didn\'t know I was alone until the crowd told me.',
  'You don\'t think in that moment. You just bend.', 'My hands are still shaking. Write that down.',
];
const LOSS_HEADS = [
  '{me} FALL TO {them}', 'MISERY FOR {me}', '{them} TOO GOOD', 'BACK TO THE DRAWING BOARD',
  'FANS DEMAND ANSWERS', '{me} BLOWN AWAY',
];
const MVP_QUOTES = [
  'I just pictured the bucket and threw.', 'My mum is going to frame this.', 'Honestly? I closed my eyes for most of it.',
  'We trained for exactly this. Mostly.', 'Somebody owes me a dumpling.', 'The cabbages were for me, right?',
  'I don\'t remember round two at all.', 'The coach said "be brave" so I was brave.', 'I can do that every week. Probably.',
];
const LOSS_QUOTES = [
  'We go again next week.', 'The referee had a strong opinion on that one.', 'My chi was on holiday.',
  'We\'ll be back. Stronger. Wetter.', 'No excuses. Well, one or two.', 'I blame the floor.',
];

/** The match report for the player's game, with a headline and a quote. */
export const fileMatchStory = (c: Career, fixture: Fixture, won: boolean, mine: number, theirs: number, mvpId?: string, hero?: { id: string; army: boolean }): void => {
  const me = c.teams[c.playerTeam];
  const opp = c.teams[fixture.home === c.playerTeam ? fixture.away : fixture.home];
  const key = `${c.season}:${c.week}:${fixture.home}`;
  const heads = won ? (theirs === 0 ? SWEEP_HEADS : mine - theirs === 1 ? CLOSE_WIN_HEADS : WIN_HEADS) : LOSS_HEADS;
  // A round won alone is the story, whatever the score was.
  const star = hero ? c.benders[hero.id] : undefined;
  const pool = star ? (hero!.army ? ARMY_HEADS : CLUTCH_HEADS) : heads;
  const headline = choose(key, pool).replaceAll('{hero}', star ? star.name.split(' ')[0].toUpperCase() : '')
    .replace('{me}', me.mascot.toUpperCase()).replace('{them}', opp.mascot.toUpperCase());
  const mvp = mvpId ? c.benders[mvpId] : undefined;
  const mvpMine = mvp && me.roster.includes(mvp.id);
  const quote = star ? `"${choose(key + 'q', CLUTCH_QUOTES)}" — ${display(star)}`
    : mvp ? `"${choose(key + 'q', mvpMine && won ? MVP_QUOTES : won ? LOSS_QUOTES : mvpMine ? LOSS_QUOTES : MVP_QUOTES)}" — ${display(mvp)}` : '';
  const stage = c.phase === 'playoffs' ? 'in the playoffs' : `in week ${c.week}`;
  const text = `${me.name} ${won ? 'beat' : 'lost to'} ${opp.name} ${mine}–${theirs} ${stage}.${mvp ? ` MVP: ${mvp.name}.` : ''} ${quote}`.trim();
  news(c, text, won ? 'good' : 'bad', 'match', headline);
};

const teamStreak = (c: Career, id: string): number => {
  let s = 0;
  const played = c.fixtures.filter((f) => f.result && (f.home === id || f.away === id)).sort((a, b) => b.week - a.week);
  for (const f of played) {
    const w = f.result!.winner === id;
    if (s === 0) s = w ? 1 : -1;
    else if (w && s > 0) s++;
    else if (!w && s < 0) s--;
    else break;
  }
  return s;
};

const GOSSIP = [
  (t: Team) => `Sources say ${t.name} held a 4-hour meeting about the team bus. Nobody knows why.`,
  (t: Team, b?: Bender) => b ? `${b.name} of ${t.name} was spotted buying 40 cabbages. "For a friend," they said.` : '',
  (t: Team, b?: Bender) => b ? `Rumour: ${b.name} wants out of ${t.name}. Their agent denies it while wearing a rival scarf.` : '',
  (t: Team) => `The ${t.mascot} mascot costume has been stolen again. Police have no leads, only feathers.`,
  (t: Team, b?: Bender) => b ? `${b.name} (${t.name}) has started a poetry podcast. Teammates "very supportive".` : '',
  (t: Team) => `${t.name} fans have written a new chant. It is 11 minutes long.`,
  (t: Team, b?: Bender) => b ? `Scouts from bigger leagues were seen watching ${b.name} of ${t.name}.` : '',
  (t: Team) => `${t.name} have hired a new chef. Training ground smells "suspiciously good".`,
];

/**
 * The week's round-up: everything else that happened in the player's league.
 * Call after the week's fixtures all have results.
 */
export const fileWeeklyRoundup = (c: Career, week: number): void => {
  if (c.phase !== 'season') return;
  const key = `${c.season}:${week}`;
  const games = c.fixtures.filter((f) => f.week === week && f.result && f.home !== c.playerTeam && f.away !== c.playerTeam);
  // Upsets: a weaker side beating a clearly stronger one.
  let upset: { f: Fixture; gap: number } | undefined;
  for (const f of games) {
    const w = f.result!.winner;
    const l = w === f.home ? f.away : f.home;
    const gap = teamOvr(c, c.teams[l]) - teamOvr(c, c.teams[w]);
    if (gap >= 4 && (!upset || gap > upset.gap)) upset = { f, gap };
  }
  if (upset) {
    const w = c.teams[upset.f.result!.winner];
    const l = c.teams[upset.f.result!.winner === upset.f.home ? upset.f.away : upset.f.home];
    news(c, `${w.name} shocked ${l.name}, a side rated ${upset.gap} points better. Bookmakers are weeping.`, 'neutral', 'league', `UPSET! ${w.mascot.toUpperCase()} TOPPLE ${l.mascot.toUpperCase()}`);
  }
  const sweeps = games.filter((f) => Math.min(f.result!.homeRounds, f.result!.awayRounds) === 0 && f !== upset?.f);
  if (sweeps.length) {
    const f = sweeps[hash(key) % sweeps.length];
    const w = c.teams[f.result!.winner];
    const l = c.teams[f.result!.winner === f.home ? f.away : f.home];
    news(c, `${w.name} swept ${l.name} 3–0. ${choose(key + 's', ['It was not close.', 'Mercy was not on the menu.', 'The away fans left at half time.'])}`, 'neutral', 'league');
  }
  // Streaks across the league.
  for (const id of leagueTeams(c)) {
    if (id === c.playerTeam) continue;
    const s = teamStreak(c, id);
    const t = c.teams[id];
    if (s === 4 || s === 6) news(c, `${t.name} have won ${s} in a row. Somebody stop them.`, 'neutral', 'league', `${t.mascot.toUpperCase()} ON FIRE`);
    if (s === -4 || s === -6) news(c, `${t.name} have now lost ${-s} straight. The manager has been seen crying into a noodle bowl.`, 'funny', 'league');
  }
  // The leader, every few weeks.
  if (week % 3 === 0) {
    const top = standings(c)[0];
    const t = c.teams[top.team];
    news(c, `${t.name} lead the table on ${top.points} points after week ${week}.`, top.team === c.playerTeam ? 'good' : 'neutral', 'league');
  }
  // A bit of gossip about a random club.
  const others = leagueTeams(c).filter((id) => id !== c.playerTeam);
  if (others.length && hash(key + 'g') % 3 !== 0) {
    const t = c.teams[others[hash(key + 't') % others.length]];
    const roster = t.roster.map((id) => c.benders[id]).filter(Boolean);
    const b = roster[hash(key + 'b') % Math.max(1, roster.length)];
    const text = GOSSIP[hash(key + 'x') % GOSSIP.length](t, b);
    if (text) news(c, text, 'funny', 'gossip');
  }
};

// --------------------------------------------------------- front-page data --

export interface Ranked { team: Team; ovr: number; form: string; move: number; blurb: string }

/** Power rankings: table points, form and squad strength, not just the table. */
export const powerRankings = (c: Career): Ranked[] => {
  const table = standings(c);
  const score = (id: string) => {
    const s = table.find((x) => x.team === id)!;
    const form = formOf(c, id);
    const wins = [...form].filter((ch) => ch === 'W').length;
    return s.points * 1.2 + wins * 3 + teamOvr(c, c.teams[id]) * 0.6;
  };
  const ids = [...leagueTeams(c)].sort((a, b) => score(b) - score(a));
  return ids.map((id, i) => {
    const tablePos = table.findIndex((s) => s.team === id);
    const form = formOf(c, id);
    const team = c.teams[id];
    const blurb = i === 0 ? 'The team to beat.' : form.startsWith('WWW') ? 'Red hot.' : form.startsWith('LLL') ? 'In freefall.'
      : i === ids.length - 1 ? 'Thoughts and prayers.' : tablePos > i + 1 ? 'Better than the table says.' : tablePos < i - 1 ? 'Riding their luck.' : 'Steady.';
    return { team, ovr: teamOvr(c, team), form, move: tablePos - i, blurb };
  });
};

/** The last five results, newest first, as W/L letters. */
export const formOf = (c: Career, id: string): string =>
  c.fixtures.filter((f) => f.result && (f.home === id || f.away === id)).sort((a, b) => b.week - a.week).slice(0, 5)
    .map((f) => (f.result!.winner === id ? 'W' : 'L')).join('');

/** The player's best performer by recent MVPs and form. */
export const playerOfTheWeek = (c: Career): Bender | undefined => {
  const me = c.teams[c.playerTeam];
  const last = c.lastMatch?.mvp;
  const roster = me.roster.map((id) => c.benders[id]).filter(Boolean);
  return roster.find((b) => display(b) === last) ?? [...lineupOf(c, me)].sort((a, b) => benderOvr(b) - benderOvr(a))[0];
};

/** A line about a bender's most striking trait, for profiles and classifieds. */
export const traitLine = (b: Bender): string => {
  const t = [...traitsOf(b)].sort((x, y) => Math.abs(y.grade - 3) - Math.abs(x.grade - 3))[0];
  const def = TRAITS[t.id];
  return t.grade > 3 ? def.high : t.grade < 3 ? def.low : 'Steady as a teapot.';
};

export const CLASSIFIEDS = [
  'FOR SALE: one slightly scorched training dummy. Still has its dignity.',
  'LOST: left sandal, last seen flying into the crowd at the Fishmarket Pit.',
  'WANTED: brave plumber for arena pool. No questions asked. Several answers withheld.',
  'Uncle Pu\'s Tea Emporium — now with 30% less sand in every cup!',
  'Learn to bend in 3 easy lessons! (Results not guaranteed. Lessons not guaranteed.)',
  'Cabbage Corp: the official vegetable of being thrown at people.',
  'ROOM TO LET above the noodle bar. Smells of broth. Broth included.',
  'Missing: one pet turtle-duck answering to "Captain". Reward: gratitude.',
  'Moo-Shu Noodle Bar: if our noodles were any longer they\'d be a rope.',
  'Retired champion seeks quiet life. Please stop knocking.',
];
