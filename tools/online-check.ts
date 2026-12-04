/**
 * Online lockstep sanity: two machines building the same MatchStart and fed the
 * same commands (through a JSON round trip, like the wire) must stay identical,
 * through a drop to AI and a rejoin, in both the AI-filled 3v3 and a no-AI 1v2.
 * A third copy predicts ahead on wrong inputs and rolls back, like a client
 * running ahead of the host: it must land on exactly the same match.
 */
import { buildOnlineMatch, worldHash } from '../src/net/online-match';
import type { MatchStart } from '../src/net/protocol';
import { ABILITY_SLOTS } from '../src/data/elements';
import { BUTTON, emptyCommand } from '../src/input/command';
import { createRng, random } from '../src/sim/rng';
import { capture, restore } from '../src/net/snapshot';

const run = (label: string, start: MatchStart, dropSeat: number): void => {
  const a = buildOnlineMatch(start).match;
  const b = buildOnlineMatch(JSON.parse(JSON.stringify(start)) as MatchStart).match;
  const c = buildOnlineMatch(start).match;
  const noise = createRng(3);
  const n = start.seats.length;
  if (a.world.fighters.length !== n) { console.error(`${label}: ${a.world.fighters.length} fighters for ${n} seats`); process.exit(1); }
  const humans = start.seats.flatMap((s, i) => (s.peer ? [i] : []));
  start.seats.forEach((seat, i) => {
    if (!seat.loadout) return;
    for (const match of [a, b, c]) {
      if (ABILITY_SLOTS.some((slot) => match.world.fighters[i].loadout[slot] !== seat.loadout![slot])) {
        console.error(`${label}: loadout was not applied to seat ${i}`);
        process.exit(1);
      }
    }
  });
  const rng = createRng(7);
  let t = 0;
  for (; t < 60 * 60 * 6 && !a.done; t++) {
    const inputs = Array.from({ length: n }, (_, i) => {
      if (!humans.includes(i)) return null;
      const c = emptyCommand();
      c.moveX = random(rng) * 2 - 1; c.moveZ = random(rng) * 2 - 1;
      c.aimYaw = random(rng) * Math.PI * 2;
      if (start.seats[i].loadout && t % 67 < 2) c.buttons = BUTTON[ABILITY_SLOTS[Math.floor(t / 67) % ABILITY_SLOTS.length]];
      return c;
    });
    const wire = JSON.parse(JSON.stringify(inputs));
    if (t % 7 === 0) {
      // Run ahead on made-up inputs, then rewind: none of it may leak into the agreed match.
      const snap = capture(c);
      const ahead = 1 + Math.floor(random(noise) * 12);
      for (let k = 0; k < ahead && !c.done; k++) c.tickWith(inputs.map((x) => (x ? { ...x, moveX: random(noise) * 2 - 1, buttons: Math.floor(random(noise) * 16) } : null)));
      restore(c, snap);
    }
    if (t === 900) { a.dropToBot(dropSeat); b.dropToBot(dropSeat); c.dropToBot(dropSeat); }
    if (t === 1800) { a.restoreHuman(dropSeat); b.restoreHuman(dropSeat); c.restoreHuman(dropSeat); }
    a.tickWith(inputs);
    b.tickWith(wire);
    c.tickWith(inputs);
    if (worldHash(a.world) !== worldHash(b.world)) { console.error(`${label}: DESYNC at tick ${t}`); process.exit(1); }
    if (worldHash(a.world) !== worldHash(c.world) || a.feed.length !== c.feed.length) { console.error(`${label}: ROLLBACK DESYNC at tick ${t}`); process.exit(1); }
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

run('1v2 no AI with custom moves', {
  seed: 999, delay: 6,
  seats: [
    { element: 'fire', name: 'Ann', peer: 'a', team: 0, loadout: {
      primary: 'fire_lance', secondary: 'comet_kick', utility: 'backdraft', ultimate: 'dragon_breath',
    } },
    { element: 'water', name: 'Bo', peer: 'b', team: 1 }, { element: 'earth', name: 'Cy', peer: 'c', team: 1 },
  ],
}, 1);
