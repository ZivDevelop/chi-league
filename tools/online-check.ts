/**
 * Online lockstep sanity: two machines building the same MatchStart and fed the
 * same commands (through a JSON round trip, like the wire) must stay identical.
 */
import { buildOnlineMatch, worldHash } from '../src/net/online-match';
import type { MatchStart } from '../src/net/room';
import { emptyCommand } from '../src/input/command';
import { createRng, random } from '../src/sim/rng';

const start: MatchStart = {
  seed: 12345, delay: 6,
  seats: [
    { element: 'fire', name: 'Ann', peer: 'a' }, { element: 'water', name: null, peer: null }, { element: 'earth', name: 'Bo', peer: 'b' },
    { element: 'air', name: 'Cy', peer: 'c' }, { element: 'fire', name: null, peer: null }, { element: 'water', name: 'Di', peer: 'd' },
  ],
};
const a = buildOnlineMatch(start).match;
const b = buildOnlineMatch(start).match;
const humans = start.seats.flatMap((s, i) => (s.peer ? [i] : []));
const rng = createRng(7);
let t = 0;
for (; t < 60 * 60 * 6 && !a.done; t++) {
  const inputs = Array.from({ length: 6 }, (_, i) => {
    if (!humans.includes(i)) return null;
    const c = emptyCommand();
    c.moveX = random(rng) * 2 - 1; c.moveZ = random(rng) * 2 - 1;
    c.aimYaw = random(rng) * Math.PI * 2;
    return c;
  });
  const wire = JSON.parse(JSON.stringify(inputs));
  if (t === 900) { a.dropToBot(2); b.dropToBot(2); }
  a.tickWith(inputs);
  b.tickWith(wire);
  if (worldHash(a.world) !== worldHash(b.world)) { console.error(`DESYNC at tick ${t}`); process.exit(1); }
}
console.log(`ok: ${t} ticks in sync, done=${a.done}, winner=${a.winner}, hash=${worldHash(a.world)}`);
