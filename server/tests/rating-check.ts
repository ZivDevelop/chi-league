/** Glicko-2 against the paper's worked example, the RR rules, placements, seasons and team splits. */
import { applyRr, levelMmr, MAX_LEVEL, PLACEMENT_CAP, placementFrom, rankLabel, rrChange, rrScale, RR } from '@/net/ranks';
import { expected, update } from '../src/glicko';
import { Store } from '../src/db';
import { split, type Ticket } from '../src/hub';
import { done, near, ok } from './check';

// Glickman (2012), section 4: 1500/200 beats 1400/30, loses to 1550/100 and 1700/300.
const r = update({ mmr: 1500, rd: 200, vol: 0.06 }, [
  { mmr: 1400, rd: 30, score: 1 }, { mmr: 1550, rd: 100, score: 0 }, { mmr: 1700, rd: 300, score: 0 },
]);
near(r.mmr, 1464.06, 0.05, 'paper example rating');
near(r.rd, 151.52, 0.05, 'paper example RD');
near(r.vol, 0.05999, 0.00001, 'paper example volatility');
near(expected({ mmr: 1500, rd: 50, vol: 0.06 }, { mmr: 1500, rd: 50 }), 0.5, 1e-9, 'even match is 50%');
ok(expected({ mmr: 1800, rd: 50, vol: 0.06 }, { mmr: 1500, rd: 50 }) > 0.8, 'stronger side expected to win');
const win = update({ mmr: 1500, rd: 350, vol: 0.06 }, [{ mmr: 1500, rd: 60, score: 1 }]);
ok(win.mmr > 1500 && win.rd < 350, 'a win raises rating and certainty');
ok(update({ mmr: 1500, rd: 100, vol: 0.06 }, []).rd > 100, 'no games: RD grows');

// RR.
ok(rrScale(6) === 1 && rrScale(1) === RR.minScale && rrScale(3) > rrScale(2), 'RR scales with humans');
const base = { mmr: levelMmr(6, 50), level: 6, rr: 50, humans: 6, topDamage: false, clutchWins: 0, left: false };
ok(rrChange({ ...base, score: 1 }) === RR.base, 'even win = base RR');
ok(rrChange({ ...base, score: 0 }) === -RR.base, 'even loss = -base RR');
ok(rrChange({ ...base, score: 1, mmr: base.mmr + 1000 }) === RR.base + RR.convergeMax, 'underranked: bigger gains, capped');
ok(rrChange({ ...base, score: 1, topDamage: true, clutchWins: 5 }) === RR.base + RR.performance + RR.clutchMax, 'performance + clutch bonus, clutch capped');
ok(rrChange({ ...base, score: 1, humans: 1 }) === Math.round(RR.base * RR.minScale), 'bot match is worth less');
ok(rrChange({ ...base, score: 0, humans: 1 }) === Math.round(-RR.base * RR.minScale), 'bot match costs less');
ok(rrChange({ ...base, score: 1, left: true }) === -RR.leaver, 'leaver never gains and pays extra');
ok(rrChange({ ...base, score: 0, left: true, humans: 1 }) === Math.round(-RR.base * RR.minScale) - RR.leaver, 'leaver penalty is not scaled');
ok(rrChange({ ...base, score: 1, mmr: base.mmr - 5000, humans: 1 }) >= 1, 'a win always gains something');

let s = applyRr(3, 90, 25);
ok(s.level === 4 && s.rr === 15, 'promotion carries RR over');
s = applyRr(4, 10, -25);
ok(s.level === 3 && s.rr === 85, 'demotion');
s = applyRr(0, 5, -40);
ok(s.level === 0 && s.rr === 0, 'floor at Tier 1 I, 0 RR');
s = applyRr(MAX_LEVEL, 95, 300);
ok(s.level === MAX_LEVEL && s.rr === 395, 'RR uncapped at the top');
ok(rankLabel({ level: 7, rr: 0, placementsLeft: 0, name: '' }) === 'Tier 3 II', 'label');
ok(rankLabel({ level: MAX_LEVEL, rr: 0, placementsLeft: 0, name: '', top500: 3 }) === 'Top 500 #3', 'top 500 label');
ok(rankLabel({ level: 7, rr: 0, placementsLeft: 2, name: '' }) === 'Unranked', 'unplaced label');
ok(placementFrom(1500).level === 10, 'placement from rating');
ok(placementFrom(5000).level === PLACEMENT_CAP, 'placements are capped');
ok(placementFrom(0).level === 0, 'placement floor');

// Top 500 and season reset.
const store = new Store(':memory:');
const a = store.createUser('Topper', 'x');
const b = store.createUser('Mid', 'x');
store.saveStanding({ ...a, level: MAX_LEVEL, rr: 250, placements: 5 });
store.saveStanding({ ...b, level: 9, rr: 40, placements: 5, mmr: 1900 });
ok(store.rankOf(store.user(a.id)!).top500 === 1, 'top level player is Top 500 #1');
ok(store.rankOf(store.user(b.id)!).top500 === undefined, 'others are not');
ok(store.leaderboard()[0].name === 'Topper' && store.leaderboard().length === 2, 'leaderboard order');
const season = store.newSeason();
const after = store.user(b.id)!;
ok(season === 2 && store.season === 2, 'new season');
ok(after.level === 0 && after.placements === 0 && near2(after.mmr, 1700) && after.rd >= 200, 'reset: placements again, rating pulled to the middle');
ok((store.history(b.id) as { level: number }[])[0].level === 9, 'last season archived');

// Team split: parties stay together, three a side.
const t = (n: number, mmr: number): Ticket => ({ mode: 'ranked', since: 0, mmr, entries: Array.from({ length: n }, (_, i) => ({ userId: i, name: '', element: 'fire', mmr })) });
const sp = split([t(2, 1500), t(2, 1500), t(2, 1500)]);
ok(sp === null, '2+2+2 cannot make two sides of three');
const sp2 = split([t(3, 2000), t(1, 1000), t(1, 1000), t(1, 2000)]);
ok(!!sp2 && sp2.every((side) => side.reduce((n, x) => n + x.entries.length, 0) === 3), '3+1+1+1 splits 3/3');
const sp3 = split([t(1, 2000), t(1, 2000), t(1, 1000), t(1, 1000)]);
ok(!!sp3 && sp3.every((side) => side.reduce((n, x) => n + x.mmr, 0) === 3000), 'split balances rating');

function near2(x: number, y: number): boolean { return Math.abs(x - y) < 1e-6; }
done('rating-check');
