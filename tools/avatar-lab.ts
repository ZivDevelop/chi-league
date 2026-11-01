// Combo lab: hand a seat a ready Four Nations, fire it at the nearest foe, and count each stage's hits.
import { makeBender, makeTeam } from '../src/league/generate';
import { LeagueMatch } from '../src/league/match';
import { BUTTON } from '../src/input/command';
import { createRng } from '../src/sim/rng';
import { TICK_RATE } from '../src/sim/types';
import { nearestEnemy } from '../src/sim/world';
const hits = [0, 0, 0, 0]; let casts = 0; let any = 0; const off: number[][] = [[], [], [], []];
for (let m = 0; m < 60; m++) {
  const seed = 5100 + m; const rng = createRng(seed); const used = new Set<string>();
  const mk = (s: number) => { const g = createRng(s); return [0, 1, 2].map((i) => makeBender(g, `v${s}-${i}`, { base: 60, spread: 8 })); };
  const match = new LeagueMatch({ home: { team: makeTeam(rng, 'h', used), lineup: mk(seed * 3) }, away: { team: makeTeam(rng, 'a', used), lineup: mk(seed * 3 + 1) }, seed, avatar: true });
  const w = match.world; const seat = m % 6; let t = 0; let armed = false; let tracking: { hit: Set<number>[]; target: number; until: number } | null = null;
  while (!match.done && t < TICK_RATE * 300 && casts < 400) {
    const f = w.fighters[seat];
    if (w.round.phase === 'fight' && !armed && f.state === 'idle' && !tracking) {
      const foe = nearestEnemy(w, f);
      if (foe && Math.hypot(foe.pos.x - f.pos.x, foe.pos.z - f.pos.z) < 12) {
        f.stance = f.element; f.harmony = 15; f.avatarUntil = w.tick + 600; f.avatarUsed = true; f.ult = 100;
        match.forced.set(seat, BUTTON.ultimate); armed = true;
      }
    } else if (armed) match.forced.set(seat, BUTTON.ultimate);
    match.tick(); t++;
    for (const e of w.events) {
      if (e.type === 'cast' && e.fighter === seat && e.ability === 'four_nations') { casts++; armed = false; tracking = { hit: [new Set(), new Set(), new Set(), new Set()], target: -1, until: w.tick + 170 }; }
      if (e.type === 'cast' && e.fighter === seat && e.ability !== 'four_nations' && armed) armed = false;
      if (e.type === 'hit' && e.by === seat && tracking) { const c = f.avatarCombo; if (c && c.stage > 0) tracking.hit[c.stage - 1].add(e.target); }
      if (e.type === 'comboStage' && e.fighter === seat && tracking) {
        const foe = nearestEnemy(w, f);
        if (foe) { const dx = foe.pos.x - f.pos.x, dz = foe.pos.z - f.pos.z; const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw); off[e.stage].push(Math.abs(dx * fz - dz * fx)); }
      }
    }
    if (tracking && w.tick > tracking.until) { tracking.hit.forEach((s, i) => { if (s.size) hits[i]++; }); if (tracking.hit.some((s) => s.size)) any++; tracking = null; }
    if (w.round.phase !== 'fight') armed = false;
  }
}
const med = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]?.toFixed(2);
console.log({ casts, any, perStage: hits, lateralOffMedian: off.map(med) });
