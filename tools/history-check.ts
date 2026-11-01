/**
 * Legacy, headless: six seasons of simmed results. Checks one history entry
 * per season, a full set of awards each year with sane winners, records that
 * only ever go up, and award lines on the winners' records.
 *
 *   npx tsx tools/history-check.ts
 */
import {
  advanceWeek, endSeason, newCareer, nextFixture, progressPlayoffs, recordPlayerMatch, seasonOver, startNewSeason,
} from '../src/league/career';
import { openRenewals, offerContract } from '../src/league/contracts';
import { AWARD_IDS, RECORD_IDS } from '../src/league/history';
import { simFixture } from '../src/league/play';

let failures = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failures += 1;
};

const c = newCareer(777);
let prev: Record<string, number> = {};
let mineAwards = 0;
for (let season = 1; season <= 6; season++) {
  let guard = 0;
  while (!seasonOver(c) && guard++ < 200) {
    const f = nextFixture(c);
    if (f) recordPlayerMatch(c, f, simFixture(c, f).report);
    if (c.phase === 'season') advanceWeek(c);
    else progressPlayoffs(c);
    if (c.phase === 'playoffs' && !nextFixture(c) && !seasonOver(c)) progressPlayoffs(c);
  }
  if (c.phase !== 'offseason') endSeason(c);
  const h = c.history ?? [];
  const e = h[h.length - 1];
  check(h.length === season && e.season === c.season, `season ${c.season}: filed (#${e.pos}, ${e.moved ?? 'stayed'}, champion ${e.champion})`);
  check(e.awards.length >= 3 && e.awards.every((a) => AWARD_IDS.includes(a.id) && !!c.benders[a.bender]), `season ${c.season}: awards ${e.awards.map((a) => `${a.id}=${a.name}${a.mine ? '*' : ''} (${a.value})`).join(', ')}`);
  mineAwards += e.awards.filter((a) => a.mine).length;
  for (const a of e.awards.filter((x) => x.mine)) check(!!c.benders[a.bender].awards?.some((s) => s.startsWith(`S${c.season} `)), `season ${c.season}: ${a.name}'s record lists the award`);
  const recs = c.records ?? {};
  check(RECORD_IDS.every((id) => (recs[id]?.value ?? 0) >= (prev[id] ?? 0)), `season ${c.season}: records never go down`);
  prev = Object.fromEntries(RECORD_IDS.map((id) => [id, recs[id]?.value ?? 0]));
  for (const r of openRenewals(c)) offerContract(c, r, r.ask);
  startNewSeason(c);
}
check(Object.keys(c.records ?? {}).length >= 4, `records book filled: ${RECORD_IDS.map((id) => `${id}=${c.records?.[id]?.value ?? '-'}`).join(' ')}`);
console.log(`     player club won ${mineAwards} award(s) in 6 seasons`);

if (failures) { console.log(`\n${failures} failure(s)`); process.exit(1); }
console.log('\nhistory checks passed');
