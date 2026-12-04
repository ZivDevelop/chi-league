/**
 * The clutch: when both sides are down to one standing bender, the round turns
 * into a one-on-one inside a ring that closes on the middle of the deck. Both
 * survivors are patched up to at least half health and keep their whole kit;
 * the first knockout or ring-out wins, and the winner's box score counts it.
 * Also checks the format around it: first to 4, 60 s rounds, no decider.
 *
 *   npx tsx tools/clutch-check.ts [matches]
 */
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { ARENA, FIGHTER } from '../src/data/arena';
import { TICK_RATE, ticks } from '../src/sim/types';
import { CLUTCH, LEAGUE_MATCH, clutchRadius } from '../src/sim/zones';

const MATCHES = Number(process.argv[2] ?? 24);
const durations: number[] = [];
let bad = 0, clutches = 0, forced = 0, koWins = 0, ringOutWins = 0, timeWins = 0, credited = 0, matches = 0;
const fail = (msg: string) => { bad += 1; console.log('FAIL', msg); };

if (LEAGUE_MATCH.roundsToWin !== 4 || LEAGUE_MATCH.roundSeconds !== 60) fail(`format is first to ${LEAGUE_MATCH.roundsToWin}, ${LEAGUE_MATCH.roundSeconds} s rounds`);

for (let m = 0; m < MATCHES; m++) {
  const seed = 1300 + m;
  const rng = createRng(seed);
  const used = new Set<string>();
  const mk = (s: number) => { const g = createRng(s); return [0, 1, 2].map((i) => makeBender(g, `k${s}-${i}`, { base: 60, spread: 8 })); };
  const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: mk(seed * 3) }, away: { team: makeTeam(rng, 'a', used), lineup: mk(seed * 3 + 1) }, seed });
  const w = match.world;
  const r = w.round;
  // Half the matches force a clutch early in round one by downing two a side,
  // so every run exercises it even when the bots never get there on their own.
  const force = m % 2 === 0;
  let inClutch = false, lastRadius = Infinity, fellInClutch = false, roundStartTick = 0;
  let pair: number[] = [];
  let clutchAt = 0;
  let boxBefore = 0;
  for (let t = 0; t < TICK_RATE * 60 * 14 && !match.done; t++) {
    if (force && r.number === 1 && r.phase === 'fight' && w.tick - roundStartTick === ticks(3) && !r.clutchRing) {
      for (const f of w.fighters) if (f.id % 3 !== 0) { f.hp = 0; f.state = 'down'; f.stateUntil = w.tick + ticks(9999); }
      forced += 1;
    }
    match.tick();
    for (const e of w.events) {
      if (e.type === 'roundStart') { roundStartTick = w.tick; if (r.clutchRing) fail(`clutch ring carried into round ${e.number}`); }
      if (e.type === 'clutchStart') {
        clutches += 1; inClutch = true; clutchAt = w.tick; lastRadius = Infinity; fellInClutch = false; pair = [...e.fighters];
        boxBefore = pair.reduce((s, i) => s + match.box[i].clutchWins, 0);
        for (const id of pair) {
          const f = w.fighters[id];
          if (f.hp < FIGHTER.maxHp * CLUTCH.healTo - 1e-6) fail(`clutch survivor ${id} at ${f.hp.toFixed(1)} hp`);
          if (f.state === 'down') fail(`clutch survivor ${id} is down`);
        }
        if ((w.fighters[pair[0]].team ?? 0) === (w.fighters[pair[1]].team ?? 0)) fail('both clutch survivors on one team');
        if (r.clock < ticks(CLUTCH.minClockSeconds) - 2) fail('clutch clock not topped up');
      }
      if (e.type === 'fall' && inClutch) fellInClutch = true;
      if (e.type === 'roundEnd' && inClutch) {
        inClutch = false;
        durations.push((w.tick - clutchAt) / TICK_RATE);
        if (e.winner === null) { fail('a clutch ended in a draw'); continue; }
        if (r.clock <= 0) timeWins += 1; else if (fellInClutch) ringOutWins += 1; else koWins += 1;
        const winnerId = pair.find((id) => (w.fighters[id].team ?? 0) === e.winner)!;
        // The box score is updated in the same tick's event pass.
        const after = pair.reduce((s, i) => s + match.box[i].clutchWins, 0);
        if (after !== boxBefore + 1 || w.fighters[winnerId].clutchWins < 1) fail('clutch win not credited');
        else credited += 1;
      }
    }
    if (inClutch && r.phase === 'fight') {
      const rad = clutchRadius(w);
      if (rad > lastRadius + 1e-9) fail('the clutch ring grew');
      // Bounds were enforced against last tick's ring, so measure against that.
      const edge = Math.min(lastRadius, rad + 0.5);
      if (rad < CLUTCH.endRadius - 1e-9 || rad > Math.hypot(ARENA.halfWidth, ARENA.halfLength) + 1e-9) fail(`ring radius ${rad}`);
      lastRadius = rad;
      // Nobody stands outside the ring.
      for (const id of pair) {
        const f = w.fighters[id];
        if (!f.falling && f.state !== 'down' && Math.hypot(f.pos.x, f.pos.z) > edge + 1e-6) fail(`${id} standing outside the ring`);
      }
    }
    if (r.ring) fail('the old decider ring came up');
    if (w.fighters.some((f) => f.benched)) fail('someone was benched');
    if (r.phase === 'fight' && !r.overtime && !r.clutchRing && r.clock > ticks(LEAGUE_MATCH.roundSeconds)) fail('round clock above 60 s');
  }
  if (!match.done) { fail(`match ${m} never ended`); continue; }
  matches += 1;
  const wins = r.teamWins ?? [0, 0];
  if (Math.max(...wins) !== LEAGUE_MATCH.roundsToWin && r.number < LEAGUE_MATCH.roundsToWin * 2 + 1) fail(`match ${m} ended ${wins.join('-')} after ${r.number} rounds`);
}

durations.sort((a, b) => a - b);
console.log(`clutch length: median ${durations[durations.length >> 1]?.toFixed(1)} s, min ${durations[0]?.toFixed(1)}, max ${durations[durations.length - 1]?.toFixed(1)}`);
console.log(`${matches} matches · ${clutches} clutches (${forced} forced) · won by KO ${koWins} · ring-out ${ringOutWins} · on time ${timeWins} · credited ${credited}`);
if (!clutches || clutches - (timeWins) < 1) fail('no clutch was settled by a knockout or ring-out');
if (bad) { console.log(`FAIL (${bad})`); process.exit(1); }
console.log('OK');
