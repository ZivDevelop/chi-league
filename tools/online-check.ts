/**
 * Online lockstep sanity: two machines building the same MatchStart and fed the
 * same commands (through a JSON round trip, like the wire) must stay identical,
 * through a drop to AI and a rejoin, in both the AI-filled 3v3 and a no-AI 1v2.
 */
import { buildOnlineMatch, worldHash } from '../src/net/online-match';
import type { MatchStart } from '../src/net/room';
import { emptyCommand } from '../src/input/command';
import { createRng, random } from '../src/sim/rng';

const run = (label: string, start: MatchStart, dropSeat: number): void => {
  const a = buildOnlineMatch(start).match;
  const b = buildOnlineMatch(start).match;
  const n = start.seats.length;
  if (a.world.fighters.length !== n) { console.error(`${label}: ${a.world.fighters.length} fighters for ${n} seats`); process.exit(1); }
  const humans = start.seats.flatMap((s, i) => (s.peer ? [i] : []));
  const rng = createRng(7);
  let t = 0;
  for (; t < 60 * 60 * 6 && !a.done; t++) {
    const inputs = Array.from({ length: n }, (_, i) => {
      if (!humans.includes(i)) return null;
      const c = emptyCommand();
      c.moveX = random(rng) * 2 - 1; c.moveZ = random(rng) * 2 - 1;
      c.aimYaw = random(rng) * Math.PI * 2;
      return c;
    });
    const wire = JSON.parse(JSON.stringify(inputs));
    if (t === 900) { a.dropToBot(dropSeat); b.dropToBot(dropSeat); }
    if (t === 1800) { a.restoreHuman(dropSeat); b.restoreHuman(dropSeat); }
    a.tickWith(inputs);
    b.tickWith(wire);
    if (worldHash(a.world) !== worldHash(b.world)) { console.error(`${label}: DESYNC at tick ${t}`); process.exit(1); }
  }
  console.log(`${label} ok: ${t} ticks in sync, done=${a.done}, winner=${a.winner}, hash=${worldHash(a.world)}`);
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
