import { BUTTON, pressed, type InputCommand } from '@/input/command';
import type { Fighter } from './types';

const ACTIONS = [BUTTON.primary, BUTTON.secondary, BUTTON.utility, BUTTON.ultimate, BUTTON.jump, BUTTON.dodge];
/** Nine input samples at 60 Hz, including samples taken during hitstop. */
export const BUFFER_TICKS = 9;

export function clearActions(f: Fighter): void {
  f.bufferedActions = {};
  f.inputPrevButtons = 0;
}

export function captureActions(f: Fighter, cmd: InputCommand, live: boolean): void {
  if (!live || f.state === 'down' || cmd.clearActions) {
    clearActions(f);
    f.inputPrevButtons = cmd.buttons;
    return;
  }
  for (const button of ACTIONS) {
    if (f.bufferedActions[button] > 0) f.bufferedActions[button]--;
    if (pressed(cmd, f.inputPrevButtons, button)) f.bufferedActions[button] = BUFFER_TICKS;
  }
  f.inputPrevButtons = cmd.buttons;
}

export const requested = (f: Fighter, cmd: InputCommand, button: number): boolean =>
  (f.bufferedActions[button] ?? 0) > 0 || pressed(cmd, f.prevButtons, button);

export function consume(f: Fighter, button: number): void {
  delete f.bufferedActions[button];
}
