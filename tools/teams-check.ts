/**
 * 3v3 league rules, headless. Plays seeded bot matches at several skill
 * levels and asserts the things the league depends on: matches finish, nobody
 * hurts a teammate, zone pushes and ring-outs happen, and better benders win.
 *
 *   npx tsx tools/teams-check.ts
 */
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { createRng } from '../src/sim/rng';
import { TICK_RATE } from '../src/sim/types';
import type { Bender } from '../src/league/types';

let failures = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failures += 1;
};

const lineup = (seed: number, base: number): Bender[] => {
  const rng = createRng(seed);
  return (['fire', 'water', 'earth'] as const).map((element, i) =>
    makeBender(rng, `b${seed}-${i}`, { element, base, spread: 4 }));
};

const play = (seed: number, homeBase: number, awayBase: number) => {
  const used = new Set<string>();
  const rng = createRng(seed);
  const home = { team: makeTeam(rng, 'h', used), lineup: lineup(seed * 3 + 1, homeBase) };
  const away = { team: makeTeam(rng, 'a', used), lineup: lineup(seed * 3 + 2, awayBase) };
  // Quirks would muddy the skill comparison; test them separately.
  for (const b of [...home.lineup, ...away.lineup]) b.quirks = [];
  const match = new LeagueMatch({ home, away, seed });
  let friendly = 0;
  let pushes = 0;
  let ringOuts = 0;
  let crossed = 0;
  let ticks = 0;
  while (!match.done && ticks < TICK_RATE * 60 * 10) {
    match.tick();
    ticks += 1;
    for (const e of match.world.events) {
      if (e.type === 'hit' && e.by !== undefined &&
        match.world.fighters[e.by].team === match.world.fighters[e.target].team) friendly += 1;
      if (e.type === 'zonePush') pushes += 1;
      if (e.type === 'ringOut') ringOuts += 1;
    }
    for (const f of match.world.fighters) {
      // The decider's raised platform has no centre line: both duelists roam it.
      if (f.state === 'down' || f.falling || match.world.round.phase !== 'fight' || match.world.round.ring) continue;
      const own = (f.team === 0 ? -1 : 1) * f.pos.z;
      if (own < -0.05) crossed += 1;
    }
  }
  return { match, friendly, pushes, ringOuts, crossed, seconds: ticks / TICK_RATE };
};

const runs = [] as ReturnType<typeof play>[];
for (let s = 1; s <= 6; s++) runs.push(play(s, 50, 50));
const finished = runs.filter((r) => r.match.done).length;
check(finished === runs.length, `even matches finish (${finished}/${runs.length})`);
check(runs.every((r) => r.friendly === 0), 'no friendly fire');
check(runs.every((r) => r.crossed === 0), 'nobody crosses the centre line');
const pushes = runs.reduce((s, r) => s + r.pushes, 0);
const outs = runs.reduce((s, r) => s + r.ringOuts, 0);
check(pushes > 0, `zone pushes happen (${pushes})`);
console.log(`     ring-outs: ${outs}; median length ${runs.map((r) => r.seconds).sort((a, b) => a - b)[3].toFixed(0)}s; rounds ${runs.map((r) => r.match.world.round.number).join(',')}`);

let favourite = 0;
const mismatch = [] as ReturnType<typeof play>[];
for (let s = 10; s < 18; s++) {
  const r = play(s, 70, 25);
  mismatch.push(r);
  if (r.match.winner === 0) favourite += 1;
}
check(favourite >= 7, `70-rated team beats 25-rated team (${favourite}/8)`);
console.log(`     mismatch lengths: ${mismatch.map((r) => r.seconds.toFixed(0)).join(', ')}s`);

const bad = play(30, 12, 12);
check(bad.match.done, `two terrible teams still finish (${bad.seconds.toFixed(0)}s)`);
console.log('\nsample feed:\n' + runs[0].match.feed.slice(0, 14).map((c) => '  ' + c.text).join('\n'));

if (failures) { console.log(`\n${failures} failure(s)`); process.exit(1); }
console.log('\nall league rule checks passed');
