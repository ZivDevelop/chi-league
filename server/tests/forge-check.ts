/**
 * Forged input against the match host. The same match is played twice on a
 * fake clock: once clean, once with one player also sending garbage (NaN,
 * far-future and past ticks, rewrites of ticks already sent, illegal calls,
 * unknown messages, bogus hashes). Every forged message must be refused and the
 * match must come out identical. Then: a speed-hack stick is clamped, and a
 * flood is rate-limited and kicked.
 */
import type { ServerMsg } from '@/net/protocol';
import { createRng, random } from '@/sim/rng';
import { GameHost, TICK_MS, type Link, type MatchSummary } from '../src/game';
import { done, ok } from './check';

const SEATS = [
  { element: 'fire', name: 'Ann', peer: 'u1', team: 0 }, { element: 'water', name: null, peer: null, team: 0 }, { element: 'earth', name: 'Bo', peer: 'u2', team: 0 },
  { element: 'air', name: 'Cy', peer: 'u3', team: 1 }, { element: 'fire', name: null, peer: null, team: 1 }, { element: 'water', name: 'Di', peer: 'u4', team: 1 },
] as const;
const USERS = [1, null, 2, 3, null, 4];
const FORGER = 3; // user id; seat 3 (team 1)

class FakeLink implements Link {
  kicked = '';
  frames = 0;
  constructor(readonly userId: number) {}
  send(m: ServerMsg): void { if (m.type === 'frame') this.frames += 1; }
  kick(reason: string): void { this.kicked = reason; }
}

const play = (forge: boolean): { summary: MatchSummary; host: GameHost; refused: number; forged: number } => {
  let now = 0;
  let summary: MatchSummary | null = null;
  const host = new GameHost({
    start: { seed: 4242, delay: 6, seats: SEATS.map((s) => ({ ...s })) as never },
    mode: 'ranked', users: USERS, lobby: () => ({ code: '', hostId: '', players: [], customMoves: true }),
    onDone: (_h, s) => { summary = s; }, now: () => now, afkSeconds: 9999, manual: true,
  });
  const links = new Map<number, FakeLink>();
  for (const u of [1, 2, 3, 4]) { const l = new FakeLink(u); links.set(u, l); host.attach(l); host.receive(l, { type: 'introDone' }); }
  const rng = createRng(77);
  const junk = createRng(5);
  let refused = 0;
  let forged = 0;
  const forger = links.get(FORGER)!;
  const evil = (msg: { type: string; [k: string]: unknown }) => { forged += 1; if (!host.receive(forger, msg)) refused += 1; };
  for (let step = 0; step < 60 * 60 * 15 && !summary; step++) {
    now = (step + 1) * TICK_MS + 0.01;
    const t = host.clock() + 4;
    for (const [u, l] of links) {
      const cmd = { moveX: random(rng) * 2 - 1, moveZ: random(rng) * 2 - 1, aimYaw: random(rng) * 6, buttons: t % 50 < 2 ? 1 << (u % 4) : 0 };
      host.receive(l, { type: 'in', t, cmd });
    }
    // Every 8th tick (inside the rate limit), the forger tries something.
    if (forge && step % 8 === 0) {
      const k = Math.floor(random(junk) * 10);
      const good = { moveX: 0, moveZ: 0, aimYaw: 0, buttons: 0 };
      if (k === 0) evil({ type: 'in', t: t + 1, cmd: { ...good, moveX: NaN } });
      else if (k === 1) evil({ type: 'in', t: t + 1, cmd: { ...good, aimYaw: Infinity } });
      else if (k === 2) evil({ type: 'in', t: 10 ** 9, cmd: good });
      else if (k === 3) evil({ type: 'in', t, cmd: { ...good, buttons: 0xffff, moveX: 1 } }); // rewrite of a tick already sent
      else if (k === 4) evil({ type: 'in', t: 'soon', cmd: good });
      else if (k === 5) evil({ type: 'in', t: t + 1, cmd: good, call: { kind: 'focus', target: 5 } }); // focus a teammate
      else if (k === 6) evil({ type: 'in', t: t + 1, cmd: good, call: { kind: 'win' } });
      else if (k === 7) evil({ type: 'in', t: t + 1, cmd: 'jump' });
      else if (k === 8) evil({ type: 'result', winner: 1 });
      else evil({ type: 'hash', t: 'x', h: 1 });
    }
    host.pump();
  }
  return { summary: summary!, host, refused, forged };
};

const clean = play(false);
const dirty = play(true);
ok(!!clean.summary && !!dirty.summary, 'both matches finished');
console.log(`  clean: winner ${clean.summary.winner}, score ${clean.summary.score}, ${clean.summary.ticks} ticks, hash ${clean.summary.hash}`);
console.log(`  forged: ${dirty.forged} forged messages, ${dirty.refused} refused`);
ok(dirty.forged > 100, 'forger sent plenty');
ok(dirty.refused === dirty.forged, 'every forged message was refused');
ok(dirty.summary.hash === clean.summary.hash && dirty.summary.ticks === clean.summary.ticks, 'forged input did not change the match');
ok(dirty.summary.winner === clean.summary.winner && String(dirty.summary.score) === String(clean.summary.score), 'same result');
ok(dirty.summary.seats[3].rejected >= dirty.refused && clean.summary.seats[3].rejected === 0, 'refusals counted against the forger only');
ok(dirty.host.history.every((f) => !f || f.inputs.every((c) => !c || (Number.isFinite(c.moveX) && Math.hypot(c.moveX, c.moveZ) <= 1 + 1e-9))), 'no illegal command reached a frame');

// A speed-hack stick is clamped before it reaches the frame.
{
  let now = 0;
  const host = new GameHost({
    start: { seed: 1, delay: 6, seats: SEATS.map((s) => ({ ...s })) as never }, mode: 'custom', users: USERS,
    lobby: () => ({ code: '', hostId: '', players: [], customMoves: true }), onDone: () => undefined, now: () => now, afkSeconds: 9999, manual: true,
  });
  const ls = [1, 2, 3, 4].map((u) => new FakeLink(u));
  for (const l of ls) { host.attach(l); host.receive(l, { type: 'introDone' }); }
  now = TICK_MS * 3 + 0.01;
  const t = host.clock();
  for (let k = host.tick; k <= t; k++) for (const l of ls) host.receive(l, { type: 'in', t: k, cmd: { moveX: l.userId === 1 ? 40 : 0, moveZ: l.userId === 1 ? 30 : 0, aimYaw: 0, buttons: 0 } });
  host.pump();
  const f = host.history[t];
  ok(!!f && Math.abs(f.inputs[0]!.moveX - 0.8) < 1e-9 && Math.abs(f.inputs[0]!.moveZ - 0.6) < 1e-9, 'speed hack clamped to a unit stick');

  // A flood: thousands of messages in one instant are dropped past the burst, and the sender is kicked.
  let dropped = 0;
  for (let i = 0; i < 2000; i++) if (!host.receive(ls[0], { type: 'in', t: t + 2, cmd: { moveX: 0, moveZ: 0, aimYaw: 0, buttons: 0 } })) dropped += 1;
  ok(host.seats[0].rateDropped > 1500, `flood rate-limited (${host.seats[0].rateDropped} dropped)`);
  ok(ls[0].kicked !== '', 'flooder kicked');
  void dropped;
  host.stop();
}

done('forge-check');
