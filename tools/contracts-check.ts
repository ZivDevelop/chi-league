/**
 * Contracts, headless: plays eight seasons by quick-sim, settling contract
 * talks a different way each off-season (pay, haggle, lowball, let go,
 * ignore), and checks that deals tick down, wages follow contracts, the
 * squad never drops below three, veterans retire and legends are kept.
 *
 *   npx tsx tools/contracts-check.ts
 */
import {
  advanceWeek, endSeason, LINEUP, newCareer, nextFixture, playerTeam, progressPlayoffs,
  recordPlayerMatch, ROSTER_MAX, seasonOver, sign, startNewSeason,
} from '../src/league/career';
import { changeYears, letGo, offerContract, openRenewals, wageDemand } from '../src/league/contracts';
import { simFixture } from '../src/league/play';

let failures = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failures += 1;
};

const c = newCareer(777);
const roster = () => playerTeam(c).roster.map((id) => c.benders[id]);
check(roster().every((b) => b.contract?.years === 2 && b.contract.wage === b.salary), 'starters sign two-year deals at their salary');

const playSeason = (): void => {
  let guard = 0;
  while (!seasonOver(c) && guard++ < 200) {
    if (c.money > 300 && playerTeam(c).roster.length < ROSTER_MAX && c.prospects.length) sign(c, 0);
    const f = nextFixture(c);
    if (f) recordPlayerMatch(c, f, simFixture(c, f).report);
    if (c.phase === 'season') advanceWeek(c);
    else progressPlayoffs(c);
    if (c.phase === 'playoffs' && !nextFixture(c) && !seasonOver(c)) progressPlayoffs(c);
  }
  if (c.phase !== 'offseason') endSeason(c);
};

let retired = 0;
let walked = 0;
for (let season = 1; season <= 8; season++) {
  // Age the squad fast so retirement actually comes up inside the check.
  if (season === 3) for (const b of roster()) b.age = Math.max(b.age, 33);
  const before = new Map(roster().map((b) => [b.id, b.contract!.years]));
  const retiring = roster().filter((b) => b.retiring).map((b) => b.id);
  playSeason();
  const ids = new Set(playerTeam(c).roster);
  check(retiring.every((id) => !ids.has(id)), `season ${season}: ${retiring.length} retiree(s) left`);
  retired += retiring.length;
  check(roster().filter((b) => before.has(b.id)).every((b) => b.contract!.years === before.get(b.id)! - 1), `season ${season}: contracts tick down a year`);
  const talks = openRenewals(c);
  check(talks.every((r) => c.benders[r.bender].contract!.years <= 0), `season ${season}: only expired deals are in talks (${talks.length})`);
  check(talks.every((r) => r.ask >= 4 && r.ask === wageDemand(c, c.benders[r.bender], r.years)), `season ${season}: asks match the demand formula`);

  // A different negotiating style every off-season.
  talks.forEach((r, i) => {
    const style = (season + i) % 5;
    if (style === 0) offerContract(c, r, r.ask);
    else if (style === 1) { changeYears(c, r, 1); let g = 0; while (r.status === 'open' && g++ < 10) offerContract(c, r, Math.round(r.ask * 0.9)); }
    else if (style === 2) { let g = 0; while (r.status === 'open' && g++ < 10) offerContract(c, r, 1); }
    else if (style === 3) letGo(c, r);
    // style 4: ignore them until the season starts
    if (r.status === 'walked') walked += 1;
  });
  check(playerTeam(c).roster.length >= LINEUP, `season ${season}: squad still has ${playerTeam(c).roster.length} ≥ ${LINEUP}`);
  startNewSeason(c);
  check(!openRenewals(c).length && c.renewals === undefined, `season ${season + 1}: talks are closed`);
  check(roster().every((b) => b.contract && b.contract.years >= 1 && b.salary === b.contract.wage), `season ${season + 1}: everyone is under contract at their wage`);
  check(playerTeam(c).roster.length >= LINEUP && playerTeam(c).roster.length <= ROSTER_MAX, `season ${season + 1}: roster size ${playerTeam(c).roster.length}`);
  check(playerTeam(c).roster.every((id) => c.benders[id]), `season ${season + 1}: no orphaned bender ids`);
}
check(retired > 0, `veterans retired (${retired})`);
check(walked > 0, `lowballed benders walked out (${walked})`);
const legends = c.legends ?? [];
check(legends.length > 0, `Hall of Fame has ${legends.length} legend(s)`);
check(legends.every((l) => c.benders[l.id] && !playerTeam(c).roster.includes(l.id)), 'legends are real and off the roster');
check(new Set(legends.map((l) => l.id)).size === legends.length, 'no legend listed twice');

// Old saves: strip contracts and make sure the loader's migration fills them back in.
const { ensureContracts } = await import('../src/league/contracts');
for (const b of roster()) delete b.contract;
ensureContracts(c);
check(roster().every((b) => b.contract && b.contract.years >= 1 && b.contract.years <= 3 && b.contract.wage === b.salary), 'old saves get 1–3 year contracts at their salary');

console.log('\nnews:\n' + c.news.filter((n) => n.kind === 'transfer' || /RETIRE|FAREWELL/.test(n.headline ?? '')).slice(0, 10).map((n) => '  ' + (n.headline ? `[${n.headline}] ` : '') + n.text).join('\n'));
if (failures) { console.log(`\n${failures} failure(s)`); process.exit(1); }
console.log('\ncontract checks passed');
