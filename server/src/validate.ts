/**
 * Everything a client sends is untrusted. These checks turn raw JSON into
 * commands the sim can take, or say why the message is thrown away.
 *
 * Rejected outright: anything not shaped like a command, NaN or Infinity,
 * absurd magnitudes. Clamped: stick length (a forged 50x move would be a speed
 * hack), pitch. Masked: button bits no key produces.
 */
import { BUTTON, type InputCommand } from '@/input/command';
import { PLAYABLE_ELEMENTS, normalizeLoadout, type ElementId, type Loadout } from '@/data/elements';
import type { TeamCall } from '@/league/match';

/** Every button the game knows. New bits (Session A's Call Combo) are picked up from BUTTON automatically. */
export const BUTTON_MASK = Object.values(BUTTON).reduce((m, b) => m | b, 0);
/** Aim yaw is absolute and may wind past 2π as the camera turns; anything past this is not a real camera. */
const MAX_YAW = 1e5;
const MAX_PITCH = Math.PI / 2;
/** An aim change per tick past this (radians) is faster than a flick of the wrist; flagged, not refused. */
export const SNAP_RAD = 2.6;

export type Checked<T> = { ok: true; value: T } | { ok: false; why: string };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const sanitizeCommand = (raw: unknown): Checked<InputCommand> => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, why: 'not an object' };
  const r = raw as Record<string, unknown>;
  if (!isNum(r.moveX) || !isNum(r.moveZ) || !isNum(r.aimYaw)) return { ok: false, why: 'non-finite move or aim' };
  if (!Number.isInteger(r.buttons) || (r.buttons as number) < 0 || (r.buttons as number) > 0x7fffffff) return { ok: false, why: 'bad buttons' };
  if (Math.abs(r.aimYaw) > MAX_YAW) return { ok: false, why: 'aim out of range' };
  if (Math.abs(r.moveX) > 1e3 || Math.abs(r.moveZ) > 1e3) return { ok: false, why: 'move out of range' };
  // Scale an oversized stick back to full length, keeping its direction.
  let moveX = r.moveX;
  let moveZ = r.moveZ;
  const len = Math.hypot(moveX, moveZ);
  if (len > 1) { moveX /= len; moveZ /= len; }
  const cmd: InputCommand = { moveX, moveZ, aimYaw: r.aimYaw, buttons: (r.buttons as number) & BUTTON_MASK };
  if (r.clearActions === true) cmd.clearActions = true;
  if (r.aimPitch !== undefined) {
    if (!isNum(r.aimPitch)) return { ok: false, why: 'non-finite pitch' };
    cmd.aimPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, r.aimPitch));
  }
  // aimTarget, moveYaw and dialogueIndex belong to the story mode; an arena match never reads them.
  return { ok: true, value: cmd };
};

/** A team call is valid when it names a call that exists, and a focus target that is a seat on the other side. */
export const sanitizeCall = (raw: unknown, seat: number, teamOf: (seat: number) => number | undefined): Checked<TeamCall> => {
  if (typeof raw !== 'object' || raw === null) return { ok: false, why: 'not an object' };
  const r = raw as Record<string, unknown>;
  if (r.kind === 'group' || r.kind === 'spread' || r.kind === 'free') return { ok: true, value: { kind: r.kind } };
  if (r.kind === 'focus') {
    const target = r.target;
    if (!Number.isInteger(target)) return { ok: false, why: 'focus without a seat' };
    const theirs = teamOf(target as number);
    if (theirs === undefined) return { ok: false, why: 'no such seat' };
    if (theirs === teamOf(seat)) return { ok: false, why: 'focus on a teammate' };
    return { ok: true, value: { kind: 'focus', target: target as number } };
  }
  return { ok: false, why: 'unknown call' };
};

/** How far ahead of the server's clock a command may be scheduled, and how stale it may be. */
export const TICK_WINDOW = { ahead: 90, behind: 0 } as const;

/** 'ok', 'late' (already played: dropped quietly) or 'future' (too far ahead: dropped and counted). */
export const tickVerdict = (t: unknown, nextFinal: number, clock: number): 'ok' | 'late' | 'future' | 'bad' => {
  if (!Number.isInteger(t)) return 'bad';
  const n = t as number;
  if (n < nextFinal - TICK_WINDOW.behind) return 'late';
  if (n > Math.max(clock, nextFinal) + TICK_WINDOW.ahead) return 'future';
  return 'ok';
};

/** Angle between two yaws, folded into 0..π. */
export const yawDelta = (a: number, b: number): number => {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
};

export const isElement = (e: unknown): e is ElementId => typeof e === 'string' && (PLAYABLE_ELEMENTS as readonly string[]).includes(e);

/** A loadout the element really has; unknown moves fall back to the element's staples. */
export const sanitizeLoadout = (element: ElementId, raw: unknown): Loadout | undefined => {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const draft = { primary: String(r.primary ?? ''), secondary: String(r.secondary ?? ''), utility: String(r.utility ?? ''), ultimate: String(r.ultimate ?? '') };
  try { return normalizeLoadout(element, draft); } catch { return undefined; }
};

export const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
