/**
 * Career loop, headless: plays three full seasons by quick-sim with a little
 * training and recruiting, and checks the calendar, tables, playoffs and
 * promotion all hold together.
 *
 *   npx tsx tools/season-check.ts
 */
import {
  advanceWeek, endSeason, lineupOf, newCareer, nextFixture, playerTeam, position, progressPlayoffs,
  recordPlayerMatch, seasonOver, sign, standings, startNewSeason, teamOvr, train,
} from '../src/league/career';
import { LEAGUES } from '../src/league/generate';
import { simFixture } from '../src/league/play';

let failures = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failures += 1;
};

const c = newCareer(1234);
check(playerTeam(c).roster.length === 3, 'start with three benders');
check(c.tiers.every((t) => t.length === 8), 'four tiers of eight teams');
check(c.fixtures.length === 56, `56 fixtures in an 8-team double round robin (${c.fixtures.length})`);
const start = teamOvr(c, playerTeam(c));
const rivals = c.tiers[0].filter((id) => id !== 'player').map((id) => teamOvr(c, c.teams[id]));
check(start < Math.min(...rivals), `Underdogs are the worst team (${start} vs ${Math.min(...rivals)}+)`);

let guard = 0;
let table = standings(c);
for (let season = 1; season <= 3; season++) {
  while (!seasonOver(c) && guard++ < 200) {
    // A light-touch manager: train once a week, sign the best affordable prospect.
    while (c.trainingPoints > 0) {
      const b = lineupOf(c, playerTeam(c)).sort((x, y) => y.fatigue - x.fatigue)[0];
      train(c, b.id, b.fatigue > 60 ? 'rest' : (['dodge', 'target', 'meditate'] as const)[c.week % 3], 0.7);
    }
    if (c.money > 400 && playerTeam(c).roster.length < 6 && c.prospects.length) sign(c, 0);

    const f = nextFixture(c);
    if (f) {
      const { report } = simFixture(c, f);
      recordPlayerMatch(c, f, report);
    }
    if (c.phase === 'season') { advanceWeek(c); if (c.phase !== 'season') table = standings(c); }
    else progressPlayoffs(c);
    if (c.phase === 'playoffs' && !nextFixture(c) && !seasonOver(c)) progressPlayoffs(c);
  }
  check(table.every((s) => s.played === 14), `season ${season}: everyone played 14 (${table.map((s) => s.played).join(',')})`);
  const tierBefore = c.tier;
  console.log(`     season ${season}: finished #${position(c)} in ${LEAGUES[tierBefore].short}, ovr ${teamOvr(c, playerTeam(c))}, money ${c.money}, fans ${c.fans}, champion ${c.playoff?.champion === 'player' ? 'US!' : c.playoff?.champion}`);
  check(c.phase === 'offseason' || seasonOver(c), `season ${season} reaches its end`);
  if (c.phase !== 'offseason') endSeason(c);
  check(c.tiers.every((t) => t.length === 8), `tiers stay at eight after promotion (${c.tiers.map((t) => t.length).join(',')})`);
  console.log(`     now in ${LEAGUES[c.tier].short}; trophies ${c.trophies.length}`);
  startNewSeason(c);
}
check(guard < 200, 'no runaway loop');
console.log('\nnews:\n' + c.news.slice(0, 8).map((n) => '  ' + n.text).join('\n'));
if (failures) { console.log(`\n${failures} failure(s)`); process.exit(1); }
console.log('\ncareer loop checks passed');
