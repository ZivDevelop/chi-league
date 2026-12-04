/**
 * How dramatic are matches? Score lines, how rounds end, and how many rounds
 * reach a genuine clutch moment: a 1v1 finish, a late swing, a comeback,
 * sudden death, or a bender coming Back In It.
 *
 *   npx tsx tools/drama-check.ts [matches]
 */
import { makeBender, makeTeam } from '../src/league/generate';
import { COMEBACK, LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { TICK_RATE } from '../src/sim/types';
import { OVERTIME, teamOf, territory } from '../src/sim/zones';

const MATCHES = Number(process.argv[2] ?? 40);
// --baseline: the clutch rules off, to compare against.
if (process.argv.includes('--baseline')) { OVERTIME.enabled = false; COMEBACK.wallUlt = 0; COMEBACK.rally = { power: 1, resist: 1, stability: 1 }; }
// --venue=N: play every match at league tier N's venue (props, deck).
const venueArg = process.argv.find((a) => a.startsWith('--venue='));
const venue = venueArg ? Number(venueArg.split('=')[1]) : undefined;
const scores: Record<string, number> = {};
let rounds = 0, wipes = 0, onTime = 0, draws = 0, oneVone = 0, late = 0, comeback = 0, stands = 0, decider = 0, matchComebacks = 0;
let overtimes = 0, otDecided = 0, clutchRounds = 0, backIns = 0, backInWins = 0;
let backThisRound = -1;
let marginSum = 0, lenSum = 0;
// Round conditions: how often each comes up, and how it bends round length and wipes.
const mods: Record<string, { n: number; len: number; wipes: number }> = {};
for (let m = 0; m < MATCHES; m++) {
  const seed = 700 + m;
  const rng = createRng(seed);
  const used = new Set<string>();
  const mk = (s: number) => { const g = createRng(s); return [0, 1, 2].map((i) => makeBender(g, `x${s}-${i}`, { base: 60, spread: 8 })); };
  const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: mk(seed * 3) }, away: { team: makeTeam(rng, 'a', used), lineup: mk(seed * 3 + 1) }, seed, venue });
  const w = match.world;
  let t = 0, start = 0, wasOneVOne = false, trailed: [boolean, boolean] = [false, false], lastSwing = 0, prevLead = 0, ot = false;
  const behind2: [boolean, boolean] = [false, false];
  while (!match.done && t < TICK_RATE * 900) {
    match.tick(); t++;
    const r = w.round;
    if (r.phase === 'fight') {
      const up = [0, 1].map((tm) => teamOf(w, tm).filter((f) => !f.benched && f.state !== 'down').length);
      if (up[0] === 1 && up[1] === 1) wasOneVOne = true;
      if (up[0] < up[1]) trailed[0] = true; if (up[1] < up[0]) trailed[1] = true;
      const lead = Math.sign((up[0] - up[1]) || (territory(w, 0) - territory(w, 1)));
      if (lead !== 0 && lead !== prevLead) { lastSwing = r.overtime ? 1 : r.clock; prevLead = lead; }
    }
    for (const e of w.events) {
      if (e.type === 'roundStart') { start = w.tick; wasOneVOne = false; trailed = [false, false]; lastSwing = 0; prevLead = 0; ot = false; }
      if (e.type === 'clutchStart') decider++;
      if (e.type === 'overtime') { overtimes++; ot = true; }
      if (e.type === 'backInIt') { backIns++; backThisRound = w.fighters[e.fighter].team ?? 0; }
      if (e.type === 'roundEnd') {
        rounds++;
        if (backThisRound >= 0 && e.winner === backThisRound) backInWins++;
        backThisRound = -1;
        lenSum += (w.tick - start) / TICK_RATE;
        const up = [0, 1].map((tm) => teamOf(w, tm).filter((f) => !f.benched && f.state !== 'down').length);
        if (e.winner === null) draws++;
        else { marginSum += up[e.winner] - up[1 - e.winner]; if (trailed[e.winner]) comeback++; }
        if (up[0] === 0 || up[1] === 0) wipes++; else onTime++;
        const mk = w.round.clutchRing ? '(clutch)' : w.round.modifier ?? '(none)';
        const mo = (mods[mk] ??= { n: 0, len: 0, wipes: 0 });
        mo.n++; mo.len += (w.tick - start) / TICK_RATE; if (up[0] === 0 || up[1] === 0) mo.wipes++;
        if (ot && w.round.clock > 0) otDecided++;
        if (wasOneVOne) oneVone++;
        const isLate = lastSwing > 0 && lastSwing < 10 * TICK_RATE;
        if (isLate) late++;
        if (wasOneVOne || isLate || ot || (e.winner !== null && trailed[e.winner])) clutchRounds++;
        const tw = w.round.teamWins!;
        for (const s of [0, 1]) if (tw[1 - s] - tw[s] >= 2) behind2[s] = true;
      }
    }
  }
  const tw = w.round.teamWins!;
  const key = `${Math.max(...tw)}-${Math.min(...tw)}`;
  scores[key] = (scores[key] ?? 0) + 1;
  if (behind2[tw[0] > tw[1] ? 0 : 1]) matchComebacks++;
  stands += match.box.reduce((s, b) => s + b.stands, 0);
}
const pct = (n: number, d = rounds) => `${n} (${(100 * n / d).toFixed(0)}%)`;
console.log(`${MATCHES} matches, ${rounds} rounds, avg round ${(lenSum / rounds).toFixed(1)}s`);
console.log('score lines', scores, `clutches ${decider}`, `comebacks from 2 down ${matchComebacks}`);
console.log(`wipes ${pct(wipes)}  on time ${pct(onTime)}  draws ${pct(draws)}  avg survivor margin ${(marginSum / Math.max(1, rounds - draws)).toFixed(2)}`);
console.log(`1v1 ${pct(oneVone)}  swing in last 10s/OT ${pct(late)}  won from behind ${pct(comeback)}  last-stand wins ${stands}`);
console.log(`overtimes ${pct(overtimes)} (settled by a push/KO ${otDecided})`);
console.log(`CLUTCH ROUNDS ${pct(clutchRounds)}`);
console.log(`back in it ${pct(backIns)}  rounds then won by that side ${backInWins}`);
console.log('round conditions:');
for (const [k, v] of Object.entries(mods).sort((a, b) => b[1].n - a[1].n)) console.log(`  ${k.padEnd(11)} ${pct(v.n)}  avg ${(v.len / v.n).toFixed(1)}s  wipes ${(100 * v.wipes / v.n).toFixed(0)}%`);
