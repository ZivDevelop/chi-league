/**
 * Online lockstep sanity: two machines building the same MatchStart and fed the
 * same commands (through a JSON round trip, like the wire) must stay identical,
 * through a drop to AI and a rejoin, in both the AI-filled 3v3 and a no-AI 1v2.
 * A third copy predicts ahead on wrong inputs and rolls back, like a client
 * running ahead of the host: it must land on exactly the same match.
 * Humans tap V now and then, so the Avatar State has to go off in lockstep too.
 */
import { buildOnlineMatch, worldHash } from '../src/net/online-match';
import type { MatchStart } from '../src/net/room';
import { BUTTON, emptyCommand } from '../src/input/command';
import { createRng, random } from '../src/sim/rng';
import { capture, restore } from '../src/net/snapshot';
import { dirToYaw } from '../src/sim/vec';

const run = (label: string, start: MatchStart, dropSeat: number): void => {
  const a = buildOnlineMatch(start).match;
  const b = buildOnlineMatch(start).match;
  const c = buildOnlineMatch(start).match;
  const noise = createRng(3);
  const n = start.seats.length;
  if (a.world.fighters.length !== n) { console.error(`${label}: ${a.world.fighters.length} fighters for ${n} seats`); process.exit(1); }
  const humans = start.seats.flatMap((s, i) => (s.peer ? [i] : []));
  const rng = createRng(7);
  let t = 0;
  let avatars = 0;
  for (; t < 60 * 60 * 6 && !a.done; t++) {
    const inputs = Array.from({ length: n }, (_, i) => {
      if (!humans.includes(i)) return null;
      const c = emptyCommand();
      c.moveX = random(rng) * 2 - 1; c.moveZ = random(rng) * 2 - 1;
      // Humans brawl (aim at a foe and swing) so Spirit actually fills.
      const me = a.world.fighters[i];
      const foe = a.world.fighters.find((o) => o.team !== me.team && o.state !== 'down');
      c.aimYaw = foe ? dirToYaw({ x: foe.pos.x - me.pos.x, z: foe.pos.z - me.pos.z }) : random(rng) * Math.PI * 2;
      if (foe) { c.moveX = Math.sign(foe.pos.x - me.pos.x) * 0.6; c.moveZ = Math.sign(foe.pos.z - me.pos.z) * 0.6; if (random(rng) < 0.3) c.buttons |= BUTTON.primary; }
      if (random(rng) < 0.05) c.buttons |= BUTTON.avatar;
      return c;
    });
    const wire = JSON.parse(JSON.stringify(inputs));
    if (t % 7 === 0) {
      // Run ahead on made-up inputs, then rewind: none of it may leak into the agreed match.
      const snap = capture(c);
      const ahead = 1 + Math.floor(random(noise) * 12);
      for (let k = 0; k < ahead && !c.done; k++) c.tickWith(inputs.map((x) => (x ? { ...x, moveX: random(noise) * 2 - 1, buttons: Math.floor(random(noise) * 16) | (random(noise) < 0.2 ? BUTTON.avatar : 0) } : null)));
      restore(c, snap);
    }
    // Test matches are short, so top every meter up on all copies alike: the state itself is what is under test.
    if (t === 600) for (const m of [a, b, c]) for (const f of m.world.fighters) f.spirit = 100;
    if (t === 900) { a.dropToBot(dropSeat); b.dropToBot(dropSeat); c.dropToBot(dropSeat); }
    if (t === 1800) { a.restoreHuman(dropSeat); b.restoreHuman(dropSeat); c.restoreHuman(dropSeat); }
    a.tickWith(inputs);
    b.tickWith(wire);
    c.tickWith(inputs);
    avatars += a.world.events.filter((e) => e.type === 'avatar' && e.phase === 'start').length;
    if (worldHash(a.world) !== worldHash(b.world)) { console.error(`${label}: DESYNC at tick ${t}`); process.exit(1); }
    if (worldHash(a.world) !== worldHash(c.world) || a.feed.length !== c.feed.length) { console.error(`${label}: ROLLBACK DESYNC at tick ${t}`); process.exit(1); }
  }
  if (avatars === 0) { console.error(`${label}: nobody went Avatar`); process.exit(1); }
  console.log(`${label} ok: ${t} ticks in sync, ${avatars} Avatar States, done=${a.done}, winner=${a.winner}, hash=${worldHash(a.world)}`);
};

run('3v3+AI', {
  seed: 12345, delay: 6,
  seats: [
    { element: 'fire', name: 'Ann', peer: 'a' }, { element: 'water', name: null, peer: null }, { element: 'earth', name: 'Bo', peer: 'b' },
    { element: 'air', name: 'Cy', peer: 'c' }, { element: 'fire', name: null, peer: null }, { element: 'water', name: 'Di', peer: 'd' },
  ],
}, 2);

run('1v2 no AI', {
  seed: 999, delay: 6,
  seats: [
    { element: 'fire', name: 'Ann', peer: 'a', team: 0 },
    { element: 'water', name: 'Bo', peer: 'b', team: 1 }, { element: 'earth', name: 'Cy', peer: 'c', team: 1 },
  ],
}, 1);
