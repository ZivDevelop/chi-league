/**
 * Whole-match snapshots for rollback: the online client runs ahead on its own
 * input, and when the host's agreed frames disagree it rewinds to the last
 * agreed state and replays. Restoring keeps the match, its world and each
 * fighter as the same objects, since the screen holds on to them.
 */
import type { LeagueMatch } from '@/league/match';

type Memo = Map<object, unknown>;

const clone = (v: unknown, memo: Memo): unknown => {
  // Functions (scenery probes and the like) are fixed for the match: shared, not copied.
  if (typeof v !== 'object' || v === null) return v;
  const hit = memo.get(v);
  if (hit !== undefined) return hit;
  if (Array.isArray(v)) {
    const a: unknown[] = new Array(v.length);
    memo.set(v, a);
    for (let i = 0; i < v.length; i++) a[i] = clone(v[i], memo);
    return a;
  }
  if (v instanceof Map) {
    const m = new Map();
    memo.set(v, m);
    for (const [k, x] of v) m.set(k, clone(x, memo));
    return m;
  }
  if (v instanceof Set) {
    const s = new Set();
    memo.set(v, s);
    for (const x of v) s.add(clone(x, memo));
    return s;
  }
  if (ArrayBuffer.isView(v)) { const c = (v as unknown as Float64Array).slice(); memo.set(v, c); return c; }
  const o = Object.create(Object.getPrototypeOf(v)) as Record<string, unknown>;
  memo.set(v, o);
  for (const k of Object.keys(v)) o[k] = clone((v as Record<string, unknown>)[k], memo);
  return o;
};

/** Fixed for the whole match: shared between snapshots, never copied (the screen keys on them too). */
const fixed = (match: LeagueMatch): Memo => {
  const memo: Memo = new Map<object, unknown>([[match.options, match.options], [match.benders, match.benders]]);
  for (const b of match.benders) memo.set(b, b);
  return memo;
};

export interface MatchSnapshot { readonly data: Record<string, unknown> }

/** A deep copy of everything the match owns. */
export const capture = (match: LeagueMatch): MatchSnapshot =>
  ({ data: clone({ ...(match as unknown as Record<string, unknown>) }, fixed(match)) as Record<string, unknown> });

/** Put the match back exactly as captured. The snapshot stays reusable. */
export const restore = (match: LeagueMatch, snap: MatchSnapshot): void => {
  const live = match as unknown as Record<string, unknown>;
  const world = live.world as Record<string, unknown>;
  const fighters = world.fighters as Record<string, unknown>[];
  const sWorld = snap.data.world as Record<string, unknown>;
  const sFighters = sWorld.fighters as Record<string, unknown>[];
  // Anything in the snapshot that points at the world or a fighter lands on the live one.
  const memo = fixed(match);
  memo.set(sWorld, world);
  memo.set(sFighters, fighters);
  sFighters.forEach((f, i) => memo.set(f, fighters[i]));
  const fill = (target: Record<string, unknown>, from: Record<string, unknown>) => {
    for (const k of Object.keys(target)) if (!(k in from)) delete target[k];
    for (const k of Object.keys(from)) target[k] = clone(from[k], memo);
  };
  sFighters.forEach((f, i) => fill(fighters[i], f));
  for (const k of Object.keys(sWorld)) if (k !== 'fighters') world[k] = clone(sWorld[k], memo);
  for (const k of Object.keys(snap.data)) if (k !== 'world') live[k] = clone(snap.data[k], memo);
};
