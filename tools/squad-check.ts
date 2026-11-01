/**
 * Squad dynamics, headless: six seasons with a deliberately stubborn lineup
 * (the same three always start, a strong bender rots on the bench), every
 * dilemma answered and a team talk before every match. Checks that bonds
 * grow and stay bounded, the benched star sulks into a transfer request,
 * persuasion can withdraw it, dilemmas resolve cleanly, and the captain's
 * id never dangles.
 *
 *   npx tsx tools/squad-check.ts
 */
import {
  advanceWeek, endSeason, lineupOf, newCareer, nextFixture, playerTeam, progressPlayoffs,
  recordPlayerMatch, seasonOver, startNewSeason,
} from '../src/league/career';
import { openRenewals, offerContract } from '../src/league/contracts';
import { makeBender } from '../src/league/generate';
import { signContract } from '../src/league/contracts';
import { simFixture } from '../src/league/play';
import { benderOvr } from '../src/league/ratings';
import {
  bond, bondEdge, captainOf, dilemmaView, ensureSquad, expectedRole, lineupBond, persuade, resolveDilemma, setCaptain, talkGiven, teamTalk,
} from '../src/league/squad';

let failures = 0;
const check = (ok: boolean, label: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failures += 1;
};

const c = newCareer(9001);
const team = playerTeam(c);
// A strong bender who will never start: put them fourth and keep them there.
const star = makeBender(c.rng, `b${c.nextId++}`, { base: 30, spread: 4, age: 25 });
star.salary = 10;
c.benders[star.id] = star;
signContract(c, star, 3);
// Proud: a humble bender would sit quietly on the bench.
star.traits = star.traits?.filter((t) => t.id !== 'humble');
team.roster.push(star.id);
const starters = team.roster.slice(0, 3);
check(expectedRole(c, star) === 'starter', `the benched star expects to start (OVR ${benderOvr(star)})`);
setCaptain(c, starters[0]);
check(captainOf(c)?.id === starters[0], 'captain set');
const bond0 = lineupBond(c);

let dilemmas = 0, talks = 0, requested = false, persuaded = false;
const keepLineup = () => {
  const rest = team.roster.filter((id) => !starters.includes(id));
  const live = starters.filter((id) => team.roster.includes(id));
  team.roster = [...live, ...rest];
};

for (let season = 1; season <= 6; season++) {
  let guard = 0;
  while (!seasonOver(c) && guard++ < 200) {
    keepLineup();
    if (c.dilemma) {
      const v = dilemmaView(c, c.dilemma);
      check(v.options.length >= 2 && !!v.text, `dilemma ${c.dilemma.kind} renders`);
      resolveDilemma(c, dilemmas % v.options.length);
      check(!c.dilemma, 'dilemma cleared');
      dilemmas += 1;
    }
    const f = nextFixture(c);
    if (f) {
      if (!talkGiven(c)) { teamTalk(c, (['calm', 'fire', 'demand'] as const)[talks % 3]); talks += 1; }
      check(teamTalk(c, 'fire').length === 0, 'one talk per match');
      recordPlayerMatch(c, f, simFixture(c, f).report);
    }
    if (c.phase === 'season') advanceWeek(c);
    else progressPlayoffs(c);
    if (c.phase === 'playoffs' && !nextFixture(c) && !seasonOver(c)) progressPlayoffs(c);
    if (star.request && !requested) { requested = true; console.log(`     transfer request in S${c.season} W${c.week}`); }
    if (star.request && team.roster.includes(star.id)) for (let k = 0; k < 6 && star.request; k++) { star.talked = undefined; if (persuade(c, star.id).ok) persuaded = true; }
  }
  if (c.phase !== 'offseason') endSeason(c);
  for (const r of openRenewals(c)) offerContract(c, r, r.ask);
  startNewSeason(c);
  ensureSquad(c);
  const roster = team.roster.map((id) => c.benders[id]);
  check(roster.every((b) => b.morale >= 5 && b.morale <= 100), `season ${season}: morale in bounds`);
  check(Object.values(c.bonds ?? {}).every((v) => v <= 50), `season ${season}: stored bonds capped`);
  const l = lineupOf(c, team);
  check(l.every((a) => l.every((b) => a === b || (bond(c, a, b) >= 0 && bond(c, a, b) <= 100))), `season ${season}: bonds 0–100`);
  check(!team.captain || team.roster.includes(team.captain), `season ${season}: captain is on the roster`);
}
check(lineupBond(c) > bond0 || !starters.every((id) => team.roster.includes(id)), `starting together builds a bond (${bond0} → ${lineupBond(c)})`);
check(Math.abs(bondEdge(100)) === 1 && bondEdge(40) === 0, 'bond edge is centred and capped');
check(requested, 'a benched star asks for a transfer');
check(persuaded || !team.roster.includes(star.id), 'persuasion can withdraw a request (or they were sold)');
check(dilemmas > 0, `dilemmas came up (${dilemmas})`);
check(talks > 0, `team talks given (${talks})`);

if (failures) { console.log(`\n${failures} failure(s)`); process.exit(1); }
console.log('\nsquad checks passed');
