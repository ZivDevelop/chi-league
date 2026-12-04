/** Input validation fuzz: whatever arrives, what reaches the sim is finite, in range and shaped right. */
import { createRng, random } from '@/sim/rng';
import { BUTTON_MASK, isElement, sanitizeCall, sanitizeCommand, sanitizeLoadout, tickVerdict, TICK_WINDOW, yawDelta } from '../src/validate';
import { done, ok } from './check';

const rng = createRng(2024);
const r = () => random(rng);
const weird = (): unknown => {
  const pool: unknown[] = [NaN, Infinity, -Infinity, 1e308, -1e308, 0, -0, 1, -1, 0.5, 1e6, 'x', '1', null, undefined, true, [], {}, [1, 2], { valueOf: 1 }, 2 ** 53, -(2 ** 31), 2 ** 31, 3.7];
  return r() < 0.4 ? (r() * 4 - 2) * (r() < 0.1 ? 1e4 : 1) : pool[Math.floor(r() * pool.length)];
};

let accepted = 0;
for (let i = 0; i < 200_000; i++) {
  const raw: Record<string, unknown> = { moveX: weird(), moveZ: weird(), aimYaw: weird(), buttons: r() < 0.5 ? Math.floor(r() * 0xffff) : weird() };
  if (r() < 0.2) raw.aimPitch = weird();
  if (r() < 0.1) raw.aimTarget = { x: 1e9, y: NaN, z: 0 };
  if (r() < 0.1) raw.clearActions = weird();
  const c = sanitizeCommand(r() < 0.02 ? weird() : raw);
  if (!c.ok) continue;
  accepted += 1;
  const v = c.value;
  const fine = [v.moveX, v.moveZ, v.aimYaw, v.aimPitch ?? 0].every(Number.isFinite)
    && Math.hypot(v.moveX, v.moveZ) <= 1 + 1e-9
    && Number.isInteger(v.buttons) && (v.buttons & ~BUTTON_MASK) === 0
    && Math.abs(v.aimPitch ?? 0) <= Math.PI / 2
    && !('aimTarget' in v) && (v.clearActions === undefined || v.clearActions === true);
  if (!fine) { ok(false, `bad command passed: ${JSON.stringify(raw)} -> ${JSON.stringify(v)}`); break; }
}
ok(accepted > 10_000, `fuzz exercised the accept path (${accepted} accepted)`);

ok(!sanitizeCommand({ moveX: NaN, moveZ: 0, aimYaw: 0, buttons: 0 }).ok, 'NaN refused');
ok(!sanitizeCommand({ moveX: 0, moveZ: Infinity, aimYaw: 0, buttons: 0 }).ok, 'Infinity refused');
ok(!sanitizeCommand({ moveX: 0, moveZ: 0, aimYaw: 1e9, buttons: 0 }).ok, 'absurd aim refused');
ok(!sanitizeCommand({ moveX: '1', moveZ: 0, aimYaw: 0, buttons: 0 }).ok, 'string refused');
ok(!sanitizeCommand({ moveX: 0, moveZ: 0, aimYaw: 0, buttons: 1.5 }).ok, 'fractional buttons refused');
const fast = sanitizeCommand({ moveX: 50, moveZ: 50, aimYaw: 0, buttons: 0 });
ok(fast.ok && Math.abs(Math.hypot(fast.value.moveX, fast.value.moveZ) - 1) < 1e-9, 'speed hack clamped to a full stick');
const bits = sanitizeCommand({ moveX: 0, moveZ: 0, aimYaw: 0, buttons: 0x7fffffff });
ok(bits.ok && bits.value.buttons === BUTTON_MASK, 'unknown button bits masked');

// Ticks.
ok(tickVerdict(100, 100, 100) === 'ok', 'current tick ok');
ok(tickVerdict(99, 100, 100) === 'late', 'past tick late');
ok(tickVerdict(100 + TICK_WINDOW.ahead, 100, 100) === 'ok', 'edge of the window ok');
ok(tickVerdict(101 + TICK_WINDOW.ahead, 100, 100) === 'future', 'beyond the window refused');
ok(tickVerdict(1e12, 100, 100) === 'future', 'far future refused');
for (const t of [NaN, 1.5, '5', null, undefined, Infinity]) ok(tickVerdict(t, 0, 0) === 'bad', `tick ${String(t)} is bad`);

// Calls.
const team = (s: number) => (s >= 0 && s < 6 ? (s < 3 ? 0 : 1) : undefined);
ok(sanitizeCall({ kind: 'focus', target: 4 }, 0, team).ok, 'focus on a rival ok');
ok(!sanitizeCall({ kind: 'focus', target: 1 }, 0, team).ok, 'focus on a teammate refused');
ok(!sanitizeCall({ kind: 'focus', target: 9 }, 0, team).ok, 'focus on no seat refused');
ok(!sanitizeCall({ kind: 'focus', target: 3.5 }, 0, team).ok, 'fractional focus refused');
ok(!sanitizeCall({ kind: 'nuke' }, 0, team).ok, 'unknown call refused');
ok(sanitizeCall({ kind: 'group', extra: 1 }, 0, team).ok, 'group ok');

// Misc.
ok(Math.abs(yawDelta(0.1, Math.PI * 2 - 0.1) - 0.2) < 1e-9, 'yaw delta wraps');
ok(isElement('water') && !isElement('lightning') && !isElement(3), 'elements');
const lo = sanitizeLoadout('fire', { primary: 'hax', secondary: 1, utility: null, ultimate: '__proto__' });
ok(!!lo && typeof lo.primary === 'string' && lo.primary !== 'hax', 'bogus loadout falls back to real moves');

done('validate-check');
