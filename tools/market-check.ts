/**
 * The transfer market, headless: ten seasons by quick-sim, handling every bid
 * a different way (accept, refuse, haggle) and signing free agents now and
 * then. Checks that AI squads stay full and near their tier's strength, the
 * free-agent pool stays bounded and clean, bids come in the window, sales pay
 * out, and the bender table does not grow without limit.
 *
 *   npx tsx tools/market-check.ts
 */
import {
  advanceWeek, aiTarget, endSeason, LINEUP, newCareer, nextFixture, playerTeam, progressPlayoffs,
  recordPlayerMatch, ROSTER_MAX, seasonOver, startNewSeason, teamOvr,
} from '../src/league/career';
import { letGo, openRenewals, offerContract } from '../src/league/contracts';
import { acceptBid, ensureMarket, freeAgents, haggleBid, openBids, rejectBid, signBlock, signFreeAgent, WINDOW } from '../src/league/market';
import { simFixture } from '../src/league/play';

let failures = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failures += 1;
};

const c = newCareer(4242);
let bids = 0, sold = 0, refused = 0, haggled = 0, faSigned = 0;
const bidWeeks = new Set<number>();
let handled = 0;

const handleBids = (): void => {
  for (const bid of openBids(c)) {
    bids += 1;
    if (c.phase === 'season') bidWeeks.add(bid.week);
    const style = handled++ % 3;
    if (style === 0 && playerTeam(c).roster.length > LINEUP) {
      const money = c.money;
      if (!acceptBid(c, bid.id)) { sold += 1; check(c.money === money + bid.fee, `sale of ${bid.bender} paid ${bid.fee}`); }
    } else if (style === 1) { rejectBid(c, bid.id); refused += 1; }
    else { haggleBid(c, bid.id); haggled += 1; }
  }
};

const playSeason = (): void => {
  let guard = 0;
  while (!seasonOver(c) && guard++ < 200) {
    if (c.money > 200 && playerTeam(c).roster.length < ROSTER_MAX) {
      // The best one the club can actually land: stars won't drop to a low league.
      const fa = freeAgents(c).find((b) => !signBlock(c, b));
      if (fa && !signFreeAgent(c, fa.id)) faSigned += 1;
    }
    const f = nextFixture(c);
    if (f) recordPlayerMatch(c, f, simFixture(c, f).report);
    if (c.phase === 'season') advanceWeek(c);
    else progressPlayoffs(c);
    if (c.phase === 'playoffs' && !nextFixture(c) && !seasonOver(c)) progressPlayoffs(c);
    handleBids();
  }
  if (c.phase !== 'offseason') endSeason(c);
};

let sizes: number[] = [];
const drifts: number[] = [];
for (let season = 1; season <= 10; season++) {
  playSeason();
  handleBids();
  for (const r of openRenewals(c)) offerContract(c, r, r.ask);
  for (const r of openRenewals(c)) letGo(c, r);

  const ai = c.tiers.flatMap((ids, tier) => ids.filter((id) => id !== c.playerTeam).map((id) => ({ t: c.teams[id], tier })));
  check(ai.every(({ t }) => t.roster.length >= 4 && t.roster.length <= ROSTER_MAX), `season ${season}: AI squads are 4–${ROSTER_MAX}`);
  const drift = c.tiers.map((ids, tier) => {
    const clubs = ids.filter((id) => id !== c.playerTeam);
    return Math.abs(clubs.reduce((s, id) => s + teamOvr(c, c.teams[id]), 0) / clubs.length - aiTarget(c, tier));
  });
  drifts.push(...drift);
  // raiseStat rolls Math.random, so single seasons wobble; the average must hold.
  check(drift.every((d) => d <= 9), `season ${season}: tier strength near target (off by ${drift.map((d) => d.toFixed(1)).join(', ')})`);
  const pool = c.freeAgents ?? [];
  check(pool.length <= 30, `season ${season}: free-agent pool is ${pool.length}`);
  const onRoster = new Set(Object.values(c.teams).flatMap((t) => t.roster));
  check(pool.every((id) => c.benders[id] && !onRoster.has(id)), `season ${season}: free agents are real and unattached`);
  const all = Object.values(c.teams).flatMap((t) => t.roster);
  check(new Set(all).size === all.length, `season ${season}: nobody is on two rosters`);

  startNewSeason(c);
  check(!c.bids?.length, `season ${season + 1}: off-season bids lapse`);
  check(playerTeam(c).roster.length >= LINEUP && playerTeam(c).roster.every((id) => c.benders[id]), `season ${season + 1}: squad intact (${playerTeam(c).roster.length})`);
  check(Object.values(c.teams).every((t) => t.roster.every((id) => c.benders[id])), `season ${season + 1}: no orphaned ids after pruning`);
  sizes.push(Object.keys(c.benders).length);
}
check(bids > 0, `rival clubs bid (${bids}: ${sold} sold, ${refused} refused, ${haggled} haggled)`);
check([...bidWeeks].every((w) => w >= WINDOW.from && w <= WINDOW.to), `in-season bids only in weeks ${WINDOW.from}–${WINDOW.to} (${[...bidWeeks].join(', ')})`);
check(faSigned > 0, `free agents signed (${faSigned})`);
check(sizes[sizes.length - 1] < sizes[0] * 1.6, `bender table stays bounded (${sizes.join(' → ')})`);
check((c.legends ?? []).every((l) => c.benders[l.id]), 'legends survive pruning');

// Old saves: no market fields at all.
delete c.freeAgents; delete c.bids;
ensureMarket(c);
check(Array.isArray(c.freeAgents) && Array.isArray(c.bids), 'old saves get an empty market');

console.log('\nnews:\n' + c.news.filter((n) => n.kind === 'transfer').slice(0, 8).map((n) => '  ' + (n.headline ? `[${n.headline}] ` : '') + n.text).join('\n'));
check(drifts.reduce((a, b) => a + b, 0) / drifts.length <= 6, `average tier drift ${(drifts.reduce((a, b) => a + b, 0) / drifts.length).toFixed(1)} within 6`);

if (failures) { console.log(`\n${failures} failure(s)`); process.exit(1); }
console.log('\nmarket checks passed');
