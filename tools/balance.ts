/**
 * THE BALANCE HARNESS.
 *
 * Plays bot-vs-bot matches headlessly and reports win rates, time-to-kill and
 * round length. Because the simulation is pure and seeded, every number here is
 * reproducible — so a tuning edit in src/data/elements.ts can be measured
 * instead of guessed at.
 *
 *   npm run balance
 *   npm run balance -- --matches 400 --tier master
 *
 * Health targets:
 *   - mirror win rate  45-55%   (no seat advantage)
 *   - TTK              30-45s   (long enough to read, short enough to stay tense)
 */
import { Bot } from '../src/ai/bot';
import { TIERS, type Difficulty } from '../src/ai/tiers';
import { FIGHTER, MATCH } from '../src/data/arena';
import { PLAYABLE_ELEMENTS, randomLoadout, type ElementId } from '../src/data/elements';
import { createRng, random } from '../src/sim/rng';
import { TICK_RATE } from '../src/sim/types';
import { createWorld, step } from '../src/sim/world';

interface Args {
  matches: number;
  tier: Difficulty;
  /**
   * `default` plays the stock kit on both sides — the historical behaviour, and
   * the only mode whose numbers are comparable to previous runs. `random` rolls
   * a loadout per fighter per match, which is what the player actually faces
   * now that every slot has alternatives; expect wider bands from it.
   */
  loadouts: 'default' | 'random';
}

const parseArgs = (): Args => {
  const argv = process.argv.slice(2);
  const read = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const tier = read('--tier');
  return {
    matches: Number(read('--matches') ?? 200),
    tier: tier === 'novice' || tier === 'master' ? tier : 'adept',
    loadouts: read('--loadouts') === 'random' ? 'random' : 'default',
  };
};

interface MatchResult {
  winner: number | null;
  /** Seconds of live fighting across the whole match. */
  fightSeconds: number;
  rounds: number;
  roundSeconds: number[];
  damage: [number, number];
  timedOut: boolean;
  ringOuts: number;
}

const playMatch = (
  a: ElementId,
  b: ElementId,
  tier: Difficulty,
  seed: number,
  mode: Args['loadouts'],
): MatchResult => {
  // Loadouts are rolled from the match seed, so a random-kit run is every bit
  // as reproducible as a stock one.
  const pick = createRng(seed ^ 0xc2b2ae35);
  const world = createWorld({
    elements: [a, b],
    loadouts:
      mode === 'random'
        ? [randomLoadout(a, () => random(pick)), randomLoadout(b, () => random(pick))]
        : undefined,
    seed,
  });
  const bots = [new Bot(0, tier), new Bot(1, tier)];
  // One RNG stream PER BOT. Sharing a single stream made the two seats
  // genuinely unfair — whichever bot drew first consumed different values —
  // and that showed up as mirror matches sitting at 60/40 instead of 50/50.
  const rngs = [createRng(seed ^ 0x9e3779b9), createRng(seed ^ 0x85ebca6b)];

  const roundSeconds: number[] = [];
  let liveTicks = 0;
  let roundTicks = 0;
  let lastRound = 1;

  // Hard ceiling: 3 rounds at the clock limit, plus intros, plus slack.
  const maxTicks = TICK_RATE * (MATCH.roundSeconds * 3 + 40);
  let ticks = 0;
  let ringOuts = 0;

  while (world.round.phase !== 'matchOver' && ticks < maxTicks) {
    const inputs: [ReturnType<Bot['think']>, ReturnType<Bot['think']>] = [
      bots[0].think(world, rngs[0]),
      bots[1].think(world, rngs[1]),
    ];

    const wasLive = world.round.phase === 'fight';
    step(world, inputs);
    ringOuts += world.events.filter(event => event.type === 'ringOut').length;
    ticks++;

    if (wasLive) {
      liveTicks++;
      roundTicks++;
    }
    if (world.round.number !== lastRound || world.round.matchWinner !== null) {
      if (roundTicks > 0) roundSeconds.push(roundTicks / TICK_RATE);
      roundTicks = 0;
      lastRound = world.round.number;
    }
  }

  if (roundTicks > 0) roundSeconds.push(roundTicks / TICK_RATE);

  return {
    winner: world.round.matchWinner,
    fightSeconds: liveTicks / TICK_RATE,
    rounds: world.round.number,
    roundSeconds,
    damage: [world.fighters[0].damageDealt, world.fighters[1].damageDealt],
    timedOut: ticks >= maxTicks,
    ringOuts,
  };
};

const mean = (xs: number[]): number => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((p, q) => p - q);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const pad = (s: string, n: number): string => s.padEnd(n);
const padLeft = (s: string, n: number): string => s.padStart(n);

const main = (): void => {
  const { matches, tier, loadouts } = parseArgs();

  console.log(`\nChi Arena — balance harness`);
  console.log(
    `tier: ${TIERS[tier].label}   matches per matchup: ${matches}   loadouts: ${loadouts}\n`,
  );

  const header = [
    pad('matchup', 16),
    padLeft('P1 win%', 9),
    padLeft('avg TTK', 9),
    padLeft('med round', 11),
    padLeft('rounds', 8),
    padLeft('timeouts', 10),
    padLeft('ringouts%', 11),
  ].join('');
  console.log(header);
  console.log('-'.repeat(header.length));

  let anyOutOfBand = false;

  for (const a of PLAYABLE_ELEMENTS) {
    for (const b of PLAYABLE_ELEMENTS) {
      const results: MatchResult[] = [];
      for (let i = 0; i < matches; i++) {
        results.push(playMatch(a, b, tier, 1000 + i * 7919, loadouts));
      }

      const decided = results.filter((r) => r.winner !== null);
      const p1Wins = decided.filter((r) => r.winner === 0).length;
      const winRate = decided.length ? (p1Wins / decided.length) * 100 : 0;

      // TTK = live seconds per knockout, i.e. how long 100 HP actually lasts.
      const allRounds = results.flatMap((r) => r.roundSeconds);
      const ttk = mean(allRounds);
      const timeouts = results.filter((r) => r.timedOut).length;

      const mirror = a === b;
      const winOk = !mirror || (winRate >= 45 && winRate <= 55);
      // The TTK band describes competent play. Novices miss constantly, so
      // their fights run long by design — don't tune the game around them.
      const ttkOk = tier === 'novice' ? ttk >= 30 : ttk >= 30 && ttk <= 45;
      if (!winOk || !ttkOk) anyOutOfBand = true;

      console.log(
        [
          pad(`${a} vs ${b}`, 16),
          padLeft(`${winRate.toFixed(1)}${winOk ? ' ' : '!'}`, 9),
          padLeft(`${ttk.toFixed(1)}s${ttkOk ? ' ' : '!'}`, 9),
          padLeft(`${median(allRounds).toFixed(1)}s`, 11),
          padLeft(mean(results.map((r) => r.rounds)).toFixed(1), 8),
          padLeft(String(timeouts), 10),
          padLeft((100 * results.reduce((sum, result) => sum + result.ringOuts, 0) / Math.max(1, allRounds.length)).toFixed(1), 11),
        ].join(''),
      );
    }
  }

  console.log(`\ntargets: mirror win% 45-55, TTK 30-45s at ${FIGHTER.maxHp} HP`);
  console.log(anyOutOfBand ? '! marks a value outside its target band.\n' : 'All values in band.\n');
};

main();
