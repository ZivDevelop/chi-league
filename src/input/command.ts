/**
 * The single input contract. Humans and bots both produce these, which is what
 * makes them interchangeable — and it is exactly the packet netplay would send.
 */

export const BUTTON = {
  primary: 1 << 0,
  secondary: 1 << 1,
  utility: 1 << 2,
  ultimate: 1 << 3,
  dodge: 1 << 4,
  block: 1 << 5,
  jump: 1 << 6,
  crouch: 1 << 7,
  interact: 1 << 8,
  sprint: 1 << 9,
  technique: 1 << 10,
  speak: 1 << 11,
  /** Team combo: ping the foe you marked so a teammate can cash it in. */
  call: 1 << 12,
} as const;

export type ButtonName = keyof typeof BUTTON;

export interface InputCommand {
  /** Device lost focus or pointer lock; discard queued actions. */
  clearActions?: boolean;
  /** Strafe, -1 (left) .. 1 (right). */
  moveX: number;
  /** Forward, -1 (back) .. 1 (forward). */
  moveZ: number;
  /** Absolute aim yaw in radians; see vec.yawToDir. */
  aimYaw: number;
  /** Optional vertical aim used by multi-level invasion encounters. */
  aimPitch?: number;
  aimTarget?: {x:number;y:number;z:number};
  moveYaw?: number;
  /** Dialogue wheel selection: index of the option the mouse points at, -1 for none. */
  dialogueIndex?: number;
  /** Bitfield of BUTTON values held this tick. */
  buttons: number;
}

export const emptyCommand = (): InputCommand => ({
  moveX: 0,
  moveZ: 0,
  aimYaw: 0,
  buttons: 0,
});

export const held = (cmd: InputCommand, button: number): boolean =>
  (cmd.buttons & button) !== 0;

/** True only on the tick the button goes down. */
export const pressed = (cmd: InputCommand, prevButtons: number, button: number): boolean =>
  (cmd.buttons & button) !== 0 && (prevButtons & button) === 0;
