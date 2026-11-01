/**
 * Avatar State: how often it fires and when, whether it swings rounds, and how
 * the Four Nations combo lands. Bot league matches with the feature on.
 *
 *   npx tsx tools/avatar-check.ts [matches]
 *
 * Targets (see data/avatar): the side that goes Avatar wins that round 50-60%
 * of the time, the combo connects about as often as a league ultimate, and
 * its damage and finisher stay under the ceilings checked at the bottom.
 */
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { FOUR_NATIONS, FOUR_NATIONS_STAGES, LEAGUE_ULTIMATES } from '../src/data/elements';
import { createRng } from '../src/sim/rng';
import { TICK_RATE } from '../src/sim/types';
import { AVATAR } from '../src/data/avatar';

const MATCHES = Number(process.argv[2] ?? 80);
// Tuning experiments: AVATAR_TUNE='{"power":1.2}' deep-merges over data/avatar.
if (process.env.AVATAR_TUNE) { const merge = (a: any, b: any) => { for (const k of Object.keys(b)) typeof b[k] === 'object' ? merge(a[k], b[k]) : (a[k] = b[k]); }; merge(AVATAR, JSON.parse(process.env.AVATAR_TUNE)); }
let triggers = 0; let matchesWith = 0; let won = 0; let decided = 0; let broken = 0; let behindAtStart = 0;
const byRound = new Map<number, number>();
let behindWon = 0; let behindDecided = 0; let baseWon = 0; let baseDecided = 0;
let combos = 0; let comboConnect = 0; let comboDamage = 0; let comboFinisher = 0;
let ults = 0; let ultConnect = 0;
for (let m = 0; m < MATCHES; m++) {
  const seed = 4100 + m;
  const rng = createRng(seed);
  const used = new Set<string>();
  const mk = (s: number) => { const g = createRng(s); return [0, 1, 2].map((i) => makeBender(g, `v${s}-${i}`, { base: 60, spread: 8 })); };
  const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: mk(seed * 3) }, away: { team: makeTeam(rng, 'a', used), lineup: mk(seed * 3 + 1) }, seed, avatar: true });
  const w = match.world;
  let open: { seat: number; team: number; behind: boolean }[] = [];
  let any = false;
  let prevWins = [0, 0];
  // Per seat: the ultimate (or combo) in flight and what it has hit so far.
  const flight = new Map<number, { combo: boolean; damage: number; finisher: boolean; until: number }>();
  let t = 0;
  while (!match.done && t < TICK_RATE * 900) {
    match.tick(); t++;
    for (const e of w.events) {
      if (e.type === 'avatar' && e.phase === 'start') {
        triggers++; any = true;
        const team = w.fighters[e.fighter].team ?? 0;
        const wins = w.round.teamWins ?? [0, 0];
        const behind = wins[team] < wins[1 - team];
        open.push({ seat: e.fighter, team, behind });
        byRound.set(w.round.number, (byRound.get(w.round.number) ?? 0) + 1);
        if (behind) behindAtStart++;
      }
      if (e.type === 'avatarBroken') broken++;
      if (e.type === 'cast') {
        const f = w.fighters[e.fighter];
        if (e.ability === FOUR_NATIONS.id) { combos++; flight.set(e.fighter, { combo: true, damage: 0, finisher: false, until: w.tick + TICK_RATE * 3 }); }
        else if (LEAGUE_ULTIMATES.some(([, u]) => u.id === e.ability) && f.stance === undefined) { ults++; flight.set(e.fighter, { combo: false, damage: 0, finisher: false, until: w.tick + TICK_RATE * 3 }); }
      }
      if (e.type === 'hit' && e.by !== undefined) {
        const fl = flight.get(e.by);
        if (fl && w.tick <= fl.until) { fl.damage += e.damage; if (e.weight > 0 && fl.combo && w.fighters[e.by].avatarCombo?.stage === 3) fl.finisher = true; }
      }
      if (e.type === 'roundEnd') {
        for (const o of open) { if (e.winner !== null) { decided++; if (e.winner === o.team) won++; if (o.behind) { behindDecided++; if (e.winner === o.team) behindWon++; } } }
        // Baseline: how often a side behind on rounds takes the next one, Avatar or not.
        const wins = w.round.teamWins ?? [0, 0];
        if (e.winner !== null && prevWins[0] !== prevWins[1]) { baseDecided++; const trailing = prevWins[0] < prevWins[1] ? 0 : 1; if (e.winner === trailing) baseWon++; }
        prevWins = [...wins];
        open = [];
      }
    }
    for (const [seat, fl] of flight) if (w.tick > fl.until) {
      if (fl.combo) { if (fl.damage > 0) comboConnect++; comboDamage += fl.damage; if (fl.finisher) comboFinisher++; }
      else if (fl.damage > 0) ultConnect++;
      flight.delete(seat);
    }
  }
  if (any) matchesWith++;
}
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '–');
console.log(`matches ${MATCHES}: Avatar in ${pct(matchesWith, MATCHES)} of them, ${(triggers / MATCHES).toFixed(2)} a match`);
console.log(`by round: ${[...byRound.entries()].sort((a, b) => a[0] - b[0]).map(([r, n]) => `R${r} ${pct(n, triggers)}`).join('  ')}`);
console.log(`went Avatar while behind on rounds: ${pct(behindAtStart, triggers)}`);
console.log(`round won by the side that went Avatar: ${pct(won, decided)} (${won}/${decided})   target 50-60%`);
console.log(`  ...when behind on rounds: ${pct(behindWon, behindDecided)}   vs any trailing side taking the next round: ${pct(baseWon, baseDecided)}`);
console.log(`cycle broken by a ring-out: ${pct(broken, triggers)}`);
console.log(`Four Nations: ${combos} cast, connects ${pct(comboConnect, combos)}, avg dmg when cast ${(comboDamage / Math.max(1, combos)).toFixed(1)}, finisher landed ${pct(comboFinisher, combos)}`);
console.log(`league ultimates (outside the state): ${ults} cast, connect ${pct(ultConnect, ults)}`);

// Ceilings: the combo against the strongest league ultimate.
const total = FOUR_NATIONS_STAGES.reduce((s, d) => s + d.damage, 0);
const strongest = Math.max(...LEAGUE_ULTIMATES.map(([, u]) => u.damage));
const finisherKb = FOUR_NATIONS_STAGES[FOUR_NATIONS_STAGES.length - 1].knockback;
const ok = (c: boolean, s: string) => console.log(`${c ? 'PASS' : 'FAIL'}  ${s}`);
ok(total <= strongest * 1.25, `combo damage ${total} <= 1.25x strongest league ult (${strongest})`);
ok(finisherKb <= 22, `finisher knockback ${finisherKb} <= 22`);
// Bot rounds are near coin flips, so the band allows for sampling noise.
const rate = won / Math.max(1, decided);
ok(rate >= 0.46 && rate <= 0.62, `going Avatar wins ${pct(won, decided)} of rounds (a comeback edge, not an auto-win)`);
const gap = comboConnect / Math.max(1, combos) - ultConnect / Math.max(1, ults);
ok(combos < 10 || Math.abs(gap) <= 0.1, `Four Nations connects within 10 points of a league ultimate (${Math.round(gap * 100)})`);
