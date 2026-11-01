/**
 * The board, headless: eight seasons of simmed results. Checks that every
 * season gets a finish objective plus extras, confidence stays 0–100, every
 * season files exactly one verdict, and that a forced vote of no confidence
 * comes up and each way out of it leaves a sane career.
 *
 *   npx tsx tools/board-check.ts
 */
import {
  advanceWeek, endSeason, newCareer, nextFixture, playerTeam, progressPlayoffs,
  recordPlayerMatch, seasonOver, startNewSeason,
} from '../src/league/career';
import { boardReview, ensureBoard, progressOf, resolveUltimatum, ultimatumOptions, type UltimatumChoice } from '../src/league/board';
import { openRenewals, offerContract } from '../src/league/contracts';
import { simFixture } from '../src/league/play';
import type { Career } from '../src/league/types';

let failures = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failures += 1;
};

const playSeason = (c: Career): void => {
  let guard = 0;
  while (!seasonOver(c) && guard++ < 200) {
    const f = nextFixture(c);
    if (f) recordPlayerMatch(c, f, simFixture(c, f).report);
    if (c.phase === 'season') advanceWeek(c);
    else progressPlayoffs(c);
    if (c.phase === 'playoffs' && !nextFixture(c) && !seasonOver(c)) progressPlayoffs(c);
  }
  if (c.phase !== 'offseason') endSeason(c);
};

const c = newCareer(4242);
const b0 = ensureBoard(c);
check(b0.objectives[0]?.id === 'finish' && b0.objectives.length >= 2, `season 1 objectives: ${b0.objectives.map((o) => o.id).join(', ')}`);

for (let season = 1; season <= 8; season++) {
  playSeason(c);
  const b = ensureBoard(c);
  check(b.verdicts.filter((v) => v.season === c.season).length === 1, `season ${c.season}: one verdict (${b.verdicts.at(-1)?.grade}, ${b.verdicts.at(-1)?.met}/${b.verdicts.at(-1)?.of}, conf ${b.confidence})`);
  check(b.confidence >= 0 && b.confidence <= 100, `season ${c.season}: confidence in bounds`);
  check(b.objectives.every((o) => typeof o.done === 'boolean'), `season ${c.season}: every objective scored`);
  if (b.ultimatum) resolveUltimatum(c, 'cuts');
  for (const r of openRenewals(c)) offerContract(c, r, r.ask);
  startNewSeason(c);
  const nb = ensureBoard(c);
  check(nb.season === c.season && nb.objectives[0].id === 'finish' && nb.youth === 0, `season ${c.season}: fresh objectives`);
  check(nb.objectives.every((o) => !!progressOf(c, o).text), `season ${c.season}: progress renders`);
}

// Force a vote of no confidence and try every way out.
playSeason(c);
const b = ensureBoard(c);
b.verdicts.pop();
b.ultimatum = false;
b.failures = 1;
b.confidence = 0;
for (const o of b.objectives) o.target = o.id === 'finish' ? 0 : 1e9;
boardReview(c, c.tier, 8, null, false, []);
check(!!b.ultimatum, 'two failed seasons call a vote of no confidence');
if (c.tier === 0) { c.tiers[0] = c.tiers[0].filter((id) => id !== c.playerTeam); const up = c.tiers[1].pop()!; c.tiers[0].push(up); c.tiers[1].push(c.playerTeam); c.tier = 1; }
while (playerTeam(c).roster.length < 5) { const fa = c.freeAgents!.shift()!; playerTeam(c).roster.push(fa); }
check(c.tiers.every((t) => t.length === 8), 'leagues full before the vote');
const snapshot = JSON.stringify(c);
for (const opt of ultimatumOptions(c)) {
  const k: Career = JSON.parse(snapshot);
  const roster = playerTeam(k).roster.length;
  const tier = k.tier;
  const text = resolveUltimatum(k, opt.id as UltimatumChoice);
  check(!!text && !k.board!.ultimatum, `${opt.id}: resolves (${text})`);
  if (opt.id === 'sell') check(playerTeam(k).roster.length === roster - 1, 'sell: best bender gone');
  if (opt.id === 'demote') check(k.tier === tier - 1 && k.tiers[k.tier].includes(k.playerTeam) && k.tiers.every((t) => t.length === 8), 'demote: one league down, leagues still full');
  startNewSeason(k);
  check(k.fixtures.length > 0, `${opt.id}: next season schedules`);
}

if (failures) { console.log(`\n${failures} failure(s)`); process.exit(1); }
console.log('\nboard checks passed');
