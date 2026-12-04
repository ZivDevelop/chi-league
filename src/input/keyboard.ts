import { BUTTON, emptyCommand, type InputCommand } from './command';

export interface InputOptions {
  /** Radians of yaw per pixel of mouse movement. */
  sensitivity?: number;
}

/** Radians of yaw per pixel at the default sensitivity setting. */
const BASE_SENSITIVITY = 0.0022;

/** Pixels of travel before the dialogue wheel counts as pointing anywhere. */
const WHEEL_DEADZONE = 42;
/** Travel past this adds nothing, so the wheel cannot be flung past its options. */
const WHEEL_REACH = 130;

/**
 * Translates keyboard + mouse into the same InputCommand a bot emits.
 *
 * Aim is accumulated here (not in the sim) because it is a device concern; the
 * sim only ever sees an absolute yaw.
 */
export class PlayerInput {
  softLock = false;
  private mouseOverrideUntil = 0;
  private clearPending = false;
  private pressLatch = 0;

  resetLock(): void { this.softLock = false; }

  trackOpponent(dx: number, dz: number, dt: number): void {
    if (!this.softLock || !this.locked || Math.hypot(dx, dz) < 2 || performance.now() < this.mouseOverrideUntil) return;
    const desired = Math.atan2(dx, -dz);
    const delta = Math.atan2(Math.sin(desired - this.yaw), Math.cos(desired - this.yaw));
    this.yaw += Math.max(-2.8 * dt, Math.min(2.8 * dt, delta * (1 - Math.exp(-9 * dt))));
  }
  private readonly keys = new Set<string>();
  private buttons = 0;
  private yaw = 0;
  pitch = 0;
  private sensitivity: number;
  private locked = false;
  /** Options the dialogue wheel is currently offering; 0 while it is closed. */
  private wheelOptions = 0;
  private wheelX = 0;
  private wheelY = 0;

  /**
   * Opens or closes the dialogue wheel.
   *
   * While it is open the mouse steers the wheel instead of the camera. Aim
   * holding still for the few seconds of a question reads as looking at the
   * person you are talking to, and it keeps flick-select from fighting mouselook.
   */
  setDialogueOptions(count: number): void {
    if (count === this.wheelOptions) return;
    this.wheelOptions = count;
    this.wheelX = 0;
    this.wheelY = 0;
  }

  /** Option the wheel points at, or -1 while it is centred. */
  get dialogueIndex(): number {
    const n = this.wheelOptions;
    if (n <= 0 || Math.hypot(this.wheelX, this.wheelY) < WHEEL_DEADZONE) return -1;
    // Straight up is the first option; the rest run clockwise from there.
    const angle = Math.atan2(this.wheelX, -this.wheelY);
    const step = (Math.PI * 2) / n;
    return ((Math.round(angle / step) % n) + n) % n;
  }

  /** Wheel offset in pixels, for drawing the pointer. */
  get dialoguePointer(): { x: number; y: number } {
    return { x: this.wheelX, y: this.wheelY };
  }

  constructor(
    private readonly canvas: HTMLCanvasElement,
    { sensitivity = BASE_SENSITIVITY }: InputOptions = {},
  ) {
    this.sensitivity = sensitivity;
    this.bind();
  }

  /** Camera/HUD reads must not consume the one-shot input latch. */
  get aimYaw():number {return this.yaw;}

  get pointerLocked(): boolean {
    return this.locked;
  }

  setYaw(yaw: number): void {
    this.yaw = yaw;
  }

  /** `factor` is a multiplier on the base sensitivity; 1 is the default. */
  setSensitivity(factor: number): void {
    this.sensitivity = BASE_SENSITIVITY * factor;
  }

  requestLock(): void {
    void this.canvas.requestPointerLock().catch(() => {
      this.clearPending = true;
      window.dispatchEvent(new Event('gameinputunavailable'));
    });
  }

  private bind(): void {
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) {
        this.clearPending = true;
        this.pressLatch = 0;
        // Losing the pointer must not leave a key or button stuck down.
        this.keys.clear();
        this.buttons = 0;
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      if (this.wheelOptions > 0) {
        this.wheelX += e.movementX;
        this.wheelY += e.movementY;
        const reach = Math.hypot(this.wheelX, this.wheelY);
        if (reach > WHEEL_REACH) { this.wheelX *= WHEEL_REACH / reach; this.wheelY *= WHEEL_REACH / reach; }
        return;
      }
      this.yaw += e.movementX * this.sensitivity;
      this.mouseOverrideUntil = performance.now() + 160;
      this.pitch = Math.max(-0.8, Math.min(0.65, this.pitch + e.movementY * this.sensitivity));
    });

    // Mouse buttons are captured on the document so a drag off-canvas still
    // reports its release.
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      e.preventDefault();
      if (e.button === 0) this.buttons |= BUTTON.primary;
      if (e.button === 2) this.buttons |= BUTTON.secondary;
      if (e.button === 0) this.pressLatch |= BUTTON.primary;
      if (e.button === 2) this.pressLatch |= BUTTON.secondary;
    });

    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.buttons &= ~BUTTON.primary;
      if (e.button === 2) this.buttons &= ~BUTTON.secondary;
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (this.locked && e.code === 'Tab') { e.preventDefault(); this.softLock = !this.softLock; return; }
      // Space would otherwise scroll the page or re-trigger the focused button.
      if (this.locked && e.code === 'Space') e.preventDefault();
      if (this.locked) {
        const action: Record<string, number> = { KeyT: BUTTON.technique, KeyV: BUTTON.speak, KeyR: BUTTON.call, KeyC: BUTTON.crouch, KeyF: BUTTON.interact, KeyE: BUTTON.utility, KeyQ: BUTTON.ultimate, Space: BUTTON.jump, ShiftLeft: BUTTON.dodge, ShiftRight: BUTTON.dodge };
        this.pressLatch |= action[e.code] ?? 0;
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.clearPending = true;
      this.pressLatch = 0;
      this.keys.clear();
      this.buttons = 0;
    });
  }

  /** Snapshot of the current device state as a sim command. */
  sample(): InputCommand {
    const cmd = emptyCommand();
    cmd.clearActions = this.clearPending || !this.locked;
    this.clearPending = false;
    if (!this.locked) {
      cmd.aimYaw = this.yaw;
      return cmd;
    }

    const k = this.keys;
    cmd.moveZ = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    cmd.moveX = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    cmd.aimYaw = this.yaw;
    cmd.dialogueIndex = this.dialogueIndex;

    let buttons = this.buttons | this.pressLatch;
    this.pressLatch = 0;
    if (k.has('KeyE')) buttons |= BUTTON.utility;
    if (k.has('KeyQ')) buttons |= BUTTON.ultimate;
    if (k.has('Space')) buttons |= BUTTON.jump;
    if (k.has('ShiftLeft') || k.has('ShiftRight')) buttons |= BUTTON.dodge;
    if (k.has('ControlLeft') || k.has('ControlRight')) buttons |= BUTTON.block;
    if (k.has('KeyC')) buttons |= BUTTON.crouch;
    if (k.has('KeyF')) buttons |= BUTTON.interact;
    // R calls the team combo on the foe you marked (edge-triggered in the sim).
    if (k.has('KeyR')) buttons |= BUTTON.call;
    if (k.has('KeyT')) buttons |= BUTTON.technique;
    if (k.has('KeyV')) buttons |= BUTTON.speak;
    cmd.buttons = buttons;

    return cmd;
  }
}
