/**
 * Flair: how many benders per league get a look, and how often two flaired
 * benders in the same career end up looking exactly alike. Fails at 10%.
 */
import { newCareer } from '@/league/career';
import { flairKey, flairOf, refreshFlair } from '@/league/flair';
import { portrait } from '@/ui/portrait';

const SEEDS = 40;
const spread: Record<string, number> = { dud: 0, shaky: 0, none: 0, star: 0, legend: 0 };
let flaired = 0; let dupes = 0; let mine = 0; let bad = 0;
for (let s = 1; s <= SEEDS; s++) {
  const c = newCareer(s * 7919);
  refreshFlair(c);
  const seen = new Map<string, number>();
  for (const [id, b] of Object.entries(c.benders)) {
    const f = flairOf(b);
    spread[f?.tier ?? 'none']++;
    if (c.teams[c.playerTeam].roster.includes(id) && f) mine++;
    const svg = portrait(b, c.teams[c.playerTeam].colors);
    if (/NaN|undefined/.test(svg)) bad++;
    if (!f) continue;
    flaired++;
    const k = flairKey(f);
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const n of seen.values()) if (n > 1) dupes += n - 1;
}
const total = Object.values(spread).reduce((a, b) => a + b, 0);
for (const [k, v] of Object.entries(spread)) console.log(`${k.padEnd(7)} ${(100 * v / total).toFixed(1)}%`);
const rate = dupes / Math.max(1, flaired);
console.log(`flaired per career ${(flaired / SEEDS).toFixed(1)} · your starters flaired ${(mine / SEEDS).toFixed(1)} · duplicate looks ${(100 * rate).toFixed(1)}% · broken svg ${bad}`);
if (rate >= 0.1 || bad) { console.error('FAIL'); process.exit(1); }
console.log('ok');
