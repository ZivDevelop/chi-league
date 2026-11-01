/**
 * The Board. At the start of every season it sets two or three objectives
 * scaled to the league and to last season's finish, and it keeps a
 * confidence score that moves with results, money and those objectives.
 * Hitting objectives pays a bonus; a board that loses faith for two seasons
 * running calls a vote of no confidence — never a game over, but a hard
 * choice: sell the best bender, take a step down a league, or swallow cuts.
 */
import { display, news, playerTeam, position, ROSTER_MAX, type Reward } from './career';
import { addLedger } from './club';
import { depart } from './contracts';
import { LEAGUES } from './generate';
import { valuation } from './market';
import { benderOvr } from './ratings';
import { noise } from './history';
import { grantSkillPoints } from './tree';
import type { Board, Career, Objective } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Starts under this at the end of a season count as a failed season. */
const FAIL_LINE = 25;
export const WARN_LINE = 20;

const fresh = (c: Career): Board => ({ confidence: 60, season: c.season, objectives: [], failures: 0, verdicts: [], youth: 0, beat: [] });

export const ensureBoard = (c: Career): Board => {
  c.board ??= fresh(c);
  c.board.youth ??= 0;
  c.board.beat ??= [];
  c.board.verdicts ??= [];
  if (c.board.season !== c.season || !c.board.objectives.length) setObjectives(c);
  return c.board;
};

// ------------------------------------------------------------- objectives --

/**
 * Picks this season's objectives. The finish target depends on how last
 * season went: bounce straight back after relegation, push on after a good
 * year, and just survive the first year after promotion.
 */
export const setObjectives = (c: Career): void => {
  const board = (c.board ??= fresh(c));
  const last = board.verdicts[board.verdicts.length - 1];
  const n = c.tiers[c.tier].length;
  let finish: number;
  if (!last) finish = c.season === 1 ? n - 2 : Math.ceil(n / 2);
  else if (last.moved === 'down') finish = 3;
  else if (last.moved === 'up') finish = n - 2;
  else if (last.pos <= 2) finish = 2;
  else if (last.pos <= 4) finish = 4;
  else finish = Math.ceil(n / 2);
  const objectives: Objective[] = [{
    id: 'finish', target: finish,
    label: finish <= 2 ? `Finish in the top ${finish} — promotion form` : finish <= 4 ? `Finish in the top ${finish} — make the playoffs` : finish >= n - 2 ? `Avoid the bottom two — finish ${ordinal(finish)} or better` : `Finish ${ordinal(finish)} or better`,
  }];
  const extras: Objective[] = [];
  const money = Math.max(0, Math.round(c.money * 0.7 / 50) * 50);
  extras.push({ id: 'budget', target: money, label: money ? `Keep at least ${money} coins in the bank` : 'Finish the season out of debt' });
  extras.push({ id: 'youth', target: 8, label: 'Give 8 starts to benders aged 21 or under' });
  const rival = topRival(c);
  if (rival) extras.push({ id: 'rival', target: 1, team: rival, label: `Beat ${c.teams[rival].name} at least once` });
  extras.push({ id: 'fans', target: Math.round((c.fans * 1.25 + 40 * (c.tier + 1)) / 10) * 10, label: '' });
  const fans = extras[extras.length - 1];
  fans.label = `Grow the fanbase to ${fans.target}`;
  const count = c.season === 1 ? 1 : 2;
  for (let k = 0; k < count && extras.length; k++) objectives.push(extras.splice(Math.floor(noise(c, 'board', k) * extras.length), 1)[0]);
  if (board.season !== c.season) board.confidence = Math.round(board.confidence + (50 - board.confidence) * 0.35);
  board.objectives = objectives;
  board.season = c.season;
  board.youth = 0;
  board.beat = [];
};

const ordinal = (n: number): string => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

const topRival = (c: Career): string | undefined => {
  const ids = c.tiers[c.tier].filter((id) => id !== c.playerTeam);
  const heat = (id: string) => c.rivals?.[id]?.heat ?? 0;
  return [...ids].sort((a, b) => heat(b) - heat(a) || (c.teams[b].trophies ?? 0) - (c.teams[a].trophies ?? 0))[0];
};

/** Where an objective stands right now: the value, and whether it is met (or still on course). */
export const progressOf = (c: Career, o: Objective): { value: number; met: boolean; text: string } => {
  const b = ensureBoard(c);
  switch (o.id) {
    case 'finish': {
      const filed = b.verdicts.find((v) => v.season === c.season);
      const pos = filed ? filed.pos : position(c);
      return { value: pos, met: pos > 0 && pos <= o.target, text: `Currently ${ordinal(pos)}` };
    }
    case 'budget': return { value: c.money, met: c.money >= o.target, text: `${c.money} in the bank` };
    case 'youth': return { value: b.youth, met: b.youth >= o.target, text: `${b.youth}/${o.target} starts` };
    case 'rival': return { value: b.beat.includes(o.team!) ? 1 : 0, met: b.beat.includes(o.team!), text: b.beat.includes(o.team!) ? 'Done' : 'Not yet' };
    case 'fans': return { value: c.fans, met: c.fans >= o.target, text: `${c.fans}/${o.target}` };
  }
};

export const confidenceLabel = (v: number): string => (v >= 80 ? 'Delighted' : v >= 60 ? 'Pleased' : v >= 40 ? 'Patient' : v >= WARN_LINE ? 'Worried' : 'Losing faith');

// -------------------------------------------------------------- the season --

/** After every match: results move confidence, and the youth and rival goals tick. */
export const boardAfterMatch = (c: Career, opponent: string, won: boolean, lineupAges: number[]): void => {
  const b = ensureBoard(c);
  b.youth += lineupAges.filter((a) => a <= 21).length;
  if (won && !b.beat.includes(opponent)) b.beat.push(opponent);
  b.confidence = clamp(b.confidence + (won ? 1.5 : -1), 0, 100);
};

/** Weekly: debt worries the board. */
export const boardWeek = (c: Career): void => {
  const b = ensureBoard(c);
  if (c.money < 0) b.confidence = clamp(b.confidence - 3, 0, 100);
};

/**
 * The end-of-season review, called from endSeason once the table and moves
 * are settled: objectives are scored, bonuses paid, and the verdict filed.
 */
export const boardReview = (c: Career, tier: number, pos: number, moved: 'up' | 'down' | null, champion: boolean, rewards: Reward[]): void => {
  const b = ensureBoard(c);
  b.verdicts.push({ season: c.season, tier, pos, moved, grade: '', met: 0, of: b.objectives.length, confidence: 0 });
  const verdict = b.verdicts[b.verdicts.length - 1];
  let met = 0;
  for (const o of b.objectives) {
    const ok = progressOf(c, o).met;
    o.done = ok;
    if (ok) met += 1;
    b.confidence = clamp(b.confidence + (ok ? 12 : -10), 0, 100);
  }
  if (moved === 'up') b.confidence += 15;
  if (moved === 'down') b.confidence -= 20;
  if (champion) b.confidence += 20;
  b.confidence = Math.round(clamp(b.confidence, 0, 100));
  const bonus = met * 100 * (verdict.tier + 1);
  if (bonus) {
    c.money += bonus;
    addLedger(c, 'Board bonus', bonus);
    rewards.push({ kind: 'money', label: `Board bonus: ${met}/${b.objectives.length} objectives`, amount: bonus, good: true });
  }
  if (met === b.objectives.length) grantSkillPoints(c, 2);
  const grade = met === b.objectives.length ? (champion || moved === 'up' ? 'A+' : 'A') : met > 0 ? (b.confidence >= 50 ? 'B' : 'C') : b.confidence >= 40 ? 'D' : 'F';
  verdict.grade = grade;
  verdict.met = met;
  verdict.confidence = b.confidence;
  const lines: Record<string, string> = {
    'A+': 'The board are dancing on the boardroom table.',
    A: 'Every objective met. The chairman sent a fruit basket.',
    B: 'A decent year. The board want more.',
    C: 'The board are unconvinced. Improvement is expected.',
    D: 'A poor season. Questions are being asked.',
    F: 'A disaster. The board are discussing your future.',
  };
  news(c, `${lines[grade]} (${met}/${b.objectives.length} objectives, confidence ${b.confidence}.)`, grade.startsWith('A') || grade === 'B' ? 'good' : grade === 'C' ? 'neutral' : 'bad', 'club', `BOARD VERDICT: ${grade}`);
  rewards.push({ kind: 'news', label: `Board verdict: ${grade}`, good: grade.startsWith('A') || grade === 'B' });

  b.failures = b.confidence < FAIL_LINE ? b.failures + 1 : 0;
  if (b.failures >= 2) {
    b.ultimatum = true;
    news(c, 'The board have called a vote of no confidence. Something has to give.', 'bad', 'club', 'VOTE OF NO CONFIDENCE');
  } else if (b.confidence < WARN_LINE) {
    news(c, 'The board have issued a formal warning. Another season like that and changes will be made.', 'bad', 'club', 'BOARD WARNING');
  }
};

// ---------------------------------------------------------- the ultimatum --

export type UltimatumChoice = 'sell' | 'demote' | 'cuts';

export const ultimatumOptions = (c: Career): { id: UltimatumChoice; label: string; text: string }[] => {
  const star = bestBender(c);
  const out: { id: UltimatumChoice; label: string; text: string }[] = [];
  if (star && playerTeam(c).roster.length > 3) out.push({ id: 'sell', label: `Sell ${display(star)}`, text: `The board sells your best bender to balance the books (about ${valuation(c, star)} coins). Confidence resets to 45.` });
  if (c.tier > 0) out.push({ id: 'demote', label: `Drop to the ${LEAGUES[c.tier - 1].short}`, text: 'Start again a league lower with your squad, trophies and legends. Confidence resets to 55.' });
  out.push({ id: 'cuts', label: 'Accept budget cuts', text: 'Half the club\'s money goes back to the owners and everyone takes a mood hit. Confidence resets to 35.' });
  return out;
};

const bestBender = (c: Career) => playerTeam(c).roster.map((id) => c.benders[id]).sort((a, b) => benderOvr(b) - benderOvr(a))[0];

/** Resolves a vote of no confidence. Only valid in the off-season. */
export const resolveUltimatum = (c: Career, choice: UltimatumChoice): string => {
  const b = ensureBoard(c);
  if (!b.ultimatum) return '';
  b.ultimatum = false;
  b.failures = 0;
  if (choice === 'sell') {
    const star = bestBender(c);
    const buyer = c.tiers[Math.min(3, c.tier + 1)].find((id) => id !== c.playerTeam && c.teams[id].roster.length < ROSTER_MAX)!;
    const fee = valuation(c, star);
    depart(c, star, 'sold');
    c.teams[buyer].roster.push(star.id);
    c.money += fee;
    addLedger(c, 'Transfers', fee);
    b.confidence = 45;
    news(c, `The board sold ${star.name} to ${c.teams[buyer].name} for ${fee} coins over the manager's head.`, 'bad', 'transfer', `${display(star).toUpperCase()} SOLD BY THE BOARD`);
    return `${display(star)} was sold for ${fee}.`;
  }
  if (choice === 'demote' && c.tier > 0) {
    // Swap places with the strongest club of the league below.
    const down = c.tier - 1;
    const swap = [...c.tiers[down]].sort((x, y) => benderOvr(c.benders[c.teams[y].roster[0]]) - benderOvr(c.benders[c.teams[x].roster[0]]))[0];
    c.tiers[c.tier] = c.tiers[c.tier].filter((id) => id !== c.playerTeam).concat(swap);
    c.tiers[down] = c.tiers[down].filter((id) => id !== swap).concat(c.playerTeam);
    c.tier = down;
    b.confidence = 55;
    setObjectives(c);
    news(c, `${playerTeam(c).name} start again in the ${LEAGUES[down].name}. A fresh start, says the board. A step back, say the papers.`, 'bad', 'league', 'CLUB STEPS DOWN');
    return `You will play in the ${LEAGUES[down].name}.`;
  }
  const cut = Math.max(0, Math.round(c.money / 2));
  c.money -= cut;
  addLedger(c, 'Budget cuts', -cut);
  for (const id of playerTeam(c).roster) c.benders[id].morale = clamp(c.benders[id].morale - 10, 5, 100);
  b.confidence = 35;
  news(c, `The owners clawed back ${cut} coins. The canteen now serves only rice.`, 'bad', 'money', 'BUDGET CUTS');
  return `${cut} coins went back to the owners.`;
};

