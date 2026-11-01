import { MATCH } from '@/data/arena';
import { resetForRound } from './fighter';
import type { FighterId, WorldState } from './types';
import { ticks } from './types';

/** True only while fighters may act. */
export const isLive = (world: WorldState): boolean => world.round.phase === 'fight';

/**
 * Round and match flow: intro -> fight -> roundOver -> (intro | matchOver).
 *
 * Called once per tick after combat has resolved, so a knockout registers on
 * the same tick the damage landed.
 */
export const updateRound = (world: WorldState): void => {
  const r = world.round;

  switch (r.phase) {
    case 'intro':
      if (world.tick >= r.phaseUntil) {
        r.phase = 'fight';
        world.events.push({ type: 'roundStart', number: r.number });
      }
      return;

    case 'fight': {
      const [a, b] = world.fighters;
      const aDown = a.state === 'down';
      const bDown = b.state === 'down';

      if (aDown || bDown) {
        // A genuine double-KO scores for nobody rather than for both.
        endRound(world, aDown && bDown ? null : aDown ? 1 : 0);
        return;
      }

      r.clock -= 1;
      if (r.clock <= 0) {
        const winner = a.hp === b.hp ? null : a.hp > b.hp ? 0 : 1;
        endRound(world, winner);
      }
      return;
    }

    case 'roundOver':
      if (world.tick >= r.phaseUntil) {
        if (r.matchWinner !== null) {
          r.phase = 'matchOver';
          world.events.push({ type: 'matchEnd', winner: r.matchWinner });
        } else {
          startNextRound(world);
        }
      }
      return;

    case 'matchOver':
      return;
  }
};

const endRound = (world: WorldState, winner: FighterId | null): void => {
  const r = world.round;
  r.phase = 'roundOver';
  r.lastWinner = winner;
  r.phaseUntil = world.tick + ticks(MATCH.roundOverSeconds);

  if (winner !== null) {
    const f = world.fighters[winner];
    f.roundWins += 1;
    if (f.roundWins >= MATCH.roundsToWin) r.matchWinner = winner;
  }

  world.events.push({ type: 'roundEnd', winner });
};

const startNextRound = (world: WorldState): void => {
  const r = world.round;
  r.number += 1;
  r.phase = 'intro';
  r.phaseUntil = world.tick + ticks(MATCH.introSeconds);
  r.clock = ticks(MATCH.roundSeconds);
  r.lastWinner = null;

  world.projectiles.length = 0;
  world.obstacles.length = 0;
  world.hitstop = 0;
  world.fighters.forEach((f) => resetForRound(f, world.tick));
  world.events.push({ type: 'respawn' });
};

/** Ring-out: leaving the disc is an instant loss, whatever your health is. */
export const ringOut = (world: WorldState, id: FighterId): void => {
  const f = world.fighters[id];
  if (f.state === 'down') return;
  f.hp = 0;
  f.state = 'down';
  f.activeAbility = null;
  f.blocking = false;
  f.vel.x = 0;
  f.vel.z = 0;
  world.events.push({ type: 'ringOut', fighter: id });
};
