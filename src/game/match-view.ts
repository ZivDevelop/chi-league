/**
 * A live league match in 3D: six fighter views on the arena stage, zone lines
 * on the deck, a broadcast camera (or the over-shoulder camera when the player
 * takes a seat), and the match HUD — score bug, team panels, territory,
 * commentary, banners, timeouts and substitutions.
 */
import { flairOf } from '@/league/flair';
import * as THREE from 'three';
import { Bot } from '@/ai/bot';
import { IMPACT, ARENA, FIGHTER } from '@/data/arena';
import type { Appearance } from '@/data/appearance';
import { ABILITY_SLOTS, SLOT_KEYS, abilityOf, activeAbilityOf, getKit } from '@/data/elements';
import { aimConvergence } from '@/render/camera';
import { Director } from './director';
import { announcer, benderClip, teamClip, type Clip } from '@/audio/announcer';
import { FighterView } from '@/render/fighter-view';
import { clearActions } from '@/sim/input-buffer';
import { TICK_DT, TICK_RATE, ticks, type Fighter, type SimEvent, type WorldState } from '@/sim/types';
import { nearestEnemy, step } from '@/sim/world';
import { Vfx } from '@/render/vfx';
import { BUTTON, emptyCommand } from '@/input/command';
import { dirToYaw, yawToDir } from '@/sim/vec';
import { LEAGUE_MATCH, SPLASH_DEPTH, territory, zoneLine } from '@/sim/zones';
import { MODIFIERS } from '@/sim/modifiers';
import type { LeagueMatch, PepTalk, TeamCall } from '@/league/match';
import type { PreviewCard } from '@/league/preview';
import { LAST_STAND, PEP_TALKS } from '@/league/match';
import type { Bender, Tactics, Team, TeamColors } from '@/league/types';
import { benderOvr } from '@/league/ratings';
import { esc, h, modal, toast } from '@/ui/dom';
import { controlsCard } from '@/ui/controls';
import { explain } from '@/ui/glossary';
import { crest, portrait, ELEMENT_ICON } from '@/ui/portrait';
import { ui } from '@/ui/ui-sfx';
import { DuelRing } from '@/render/effects/duel-ring';
import type { Engine, FrameOwner } from './engine';
import type { NetFrame, Room } from '@/net/room';
import type { InputCommand } from '@/input/command';
import { worldHash } from '@/net/online-match';
import { capture, restore, type MatchSnapshot } from '@/net/snapshot';

/** Online: how far the screen may run ahead of the agreed frames before it waits. */
const MAX_PRED = 50;

/** One recorded tick of the round, for the clutch replay. */
interface TapeFrame {
  tick: number;
  fighters: Fighter[];
  projectiles: WorldState['projectiles'];
  hazards: WorldState['hazards'];
  obstacles: WorldState['obstacles'];
}
/** The clutch replay: how much play is kept, how much is shown, and how slowly. */
const REPLAY = { tape: 4, seconds: 3.2, speed: 0.55 } as const;

/** Whether the commentary feed shows four lines or two; kept between matches. */
let feedOpen = false;
/** Mouse buttons spelled out on the ability tray. */
const TRAY_KEY: Record<string, string> = { LMB: 'L-Click', RMB: 'R-Click' };

/** What each element's edge save is called on the HUD and the banner. */
const CLUTCH_NAME: Record<string, string> = { earth: 'Earth Ramp', fire: 'Fire Jets', air: 'Updraft', water: 'Water Ring' };

export interface MatchViewOptions {
  match: LeagueMatch;
  mode: 'watch' | 'play';
  /** The player's team index in this match: 0 home, 1 away. */
  mine: 0 | 1;
  teams: [Team, Team];
  /** Healthy benders on the player's roster who are not in the lineup. */
  bench: Bender[];
  speed: number;
  /** League tier, for the announcer's welcome. */
  tier?: number;
  /** The pre-match show, read before the walk-on. */
  preview?: PreviewCard[];
  /** The first Play match of a career: show the controls card for the first seconds. */
  showControls?: boolean;
  /**
   * Online: the room carrying every human's commands. The sim then only steps
   * on the host's agreed frames, and nothing local (pauses, timeouts, subs,
   * the rival coach's dice) may touch the match.
   */
  net?: Room;
  /** Coach controls a new career has not unlocked yet. Locked ones are not shown at all. */
  locks?: { timeout?: boolean; sub?: boolean; calls?: boolean; duelPick?: boolean };
  onFinish(): void;
}

type CamMode = 'director' | 'broadcast' | 'high' | 'action' | 'orbit';
const CAM_MODES: CamMode[] = ['director', 'broadcast', 'high', 'action', 'orbit'];
const CAM_LABEL: Record<CamMode, string> = { director: 'Auto Director', broadcast: 'Broadcast', high: 'Sky Cam', action: 'Action', orbit: 'Orbit' };

const hexNum = (hex: string): number => parseInt(hex.slice(1), 16);
const short = (b: Bender): string => b.nickname || b.name.split(' ')[0];

export const appearanceFor = (b: Bender, colors: TeamColors): Appearance => ({
  // Every bender wears the league kit: one uniform per club, coloured by its match kit.
  outfit: 'pro',
  skin: b.look.skin,
  armor: colors.primary,
  cloth: colors.trim,
  trim: colors.secondary,
  crest: true,
  hair: b.look.hair,
  style: b.look.style,
  face: b.look.face,
});

const rgb = (hex: string): [number, number, number] => { const n = hexNum(hex); return [n >> 16, (n >> 8) & 255, n & 255]; };
const colorGap = (a: string, b: string): number => { const [r1, g1, b1] = rgb(a); const [r2, g2, b2] = rgb(b); return Math.hypot(r1 - r2, g1 - g2, b1 - b2); };
const ALT_KIT: TeamColors = { primary: '#2f7de1', secondary: '#e8f1ff', trim: '#173d6e' };

/**
 * Match kits. Clubs pick colours freely, so two red teams can meet; like real
 * sport, the visitors change: first to their secondary colour, else to a
 * neutral blue change kit, so tags, bars and armour always read apart.
 */
export function matchKits(home: TeamColors, away: TeamColors): [TeamColors, TeamColors] {
  const CLASH = 120;
  if (colorGap(home.primary, away.primary) >= CLASH) return [home, away];
  if (colorGap(home.primary, away.secondary) >= CLASH && colorGap(away.secondary, '#ffffff') > 90) {
    return [home, { primary: away.secondary, secondary: away.primary, trim: away.trim }];
  }
  return [home, colorGap(home.primary, ALT_KIT.primary) >= CLASH ? ALT_KIT : { ...ALT_KIT, primary: '#2fbf8f' }];
}

export class MatchView implements FrameOwner {
  private readonly kit: [TeamColors, TeamColors];
  private readonly match: LeagueMatch;
  private readonly world: WorldState;
  private views: FighterView[];
  private readonly previous: { x: number; z: number }[];
  private readonly deck = new THREE.Group();
  private readonly hud: HTMLElement;
  private rows: HTMLElement[] = [];
  private tags: HTMLElement[] = [];
  private readonly els: Record<string, HTMLElement> = {};
  private accumulator = 0;
  private slowUntil = 0;
  private slowScale = 1;
  /** Ring-out prediction: next tick to look ahead, and who has already been called this round. */
  private nextLookahead = 0;
  private readonly calledOut = new Map<number, number>();
  private paused = false;
  private concluded = false;
  private disposed = false;
  private speed: number;
  private camMode: CamMode;
  private readonly camPos = new THREE.Vector3(30, 16, 0);
  private readonly camLook = new THREE.Vector3();
  private shake = 0;
  private actionFocus = 0;
  private lastFeed: unknown = null;
  private rigYaw = 0;
  private started = false;
  private readonly tmp = new THREE.Vector3();
  /** Trailer ride-along camera (trailerPov). */
  private pov: { seat: number; mode: 'eyes' | 'shoulder' } | null = null;
  private povFresh = false;
  private povDownFor = 0;
  private humanSeat: number | undefined;
  private spectating = false;
  /** Online: agreed frames applied, a team call riding on the next command, and when prediction began running dry. */
  private netTick = 0;
  private netCall: TeamCall | undefined;
  /**
   * Online rollback: the screen runs ahead of the agreed frames on our own
   * input at once (and a guess at everyone else's), from a snapshot of the
   * agreed state. When the real frames land we rewind to it and replay.
   */
  private predTick = 0;
  private netSnap: MatchSnapshot | null = null;
  private readonly ownInputs = new Map<number, InputCommand>();
  private lastInputs: (InputCommand | null)[] = [];
  private confirmedDone = false;
  private netWaitSince = 0;
  /** Online: replaying a backlog of frames without effects, sounds or toasts. */
  private catchingUp = false;
  private readonly onKey: (e: KeyboardEvent) => void;
  private readonly onLock: () => void;
  private readonly onNoInput: () => void;
  private readonly onPress: (e: PointerEvent) => void;
  private closeModal: (() => void) | null = null;
  private readonly director: Director;
  private shotLabel = '';
  private calledTen = -1;
  private lastFiller = 0;
  /** Which teams have dropped a round, for the comeback call. */
  private lostRound = [false, false];
  /** Last Stands already called. */
  private seenStands = 0;
  /** Per seat: the last surge second a heartbeat sounded for. */
  private lastBeat: number[] = [];
  /** The music is leaning in for a live surge. */
  private surgeMusic = false;
  private seenPraise = 0;
  /** The team-call wheel, while it is open. */
  private wheel: HTMLElement | null = null;
  private wheelPicks: (() => void)[] = [];
  private callSig = '';
  /** The 2–2 decider's set piece, while it is up. */
  private duelRing: DuelRing | null = null;
  /** How far the camera was raised last frame to follow the duel platform up. */
  private camLift = 0;
  /** The sim clock waits for the Final Round intro to finish. */
  private holdUntil = 0;
  /** The last few seconds of play, oldest first: the clutch replay is cut from this. */
  private tape: TapeFrame[] = [];
  /** A clutch round's replay: queued at the round win, playing from `at`. */
  private replay: { frames: TapeFrame[]; hero: number; at: number; t: number; el?: HTMLElement; off?: () => void } | null = null;
  /** Online: per fighter, how far the screen still shows them from where a rollback moved them; fades out. */
  private readonly drift: { x: number; z: number }[] = [];

  private teamVo(side: number): Clip { return teamClip(this.opts.teams[side].mascot, side as 0 | 1); }
  /** A bender, named with their team so the crowd knows which side: "[the Scorchtails] [FIREBENDER!]". */
  private elVo(i: number): Clip[] { const f = this.world.fighters[i]; const side = (f.team ?? 0) as 0 | 1; return [benderClip(this.opts.teams[side].mascot, side, f.element)]; }
  /** The deck's standout: the best bender here, and clearly better than the rest. -1 if nobody stands out. */
  private starSeat = -1;
  private starCalls = 0;
  private findStar(): number {
    const o = this.match.benders.map((b) => benderOvr(b));
    const best = o.indexOf(Math.max(...o));
    const rest = o.filter((_, i) => i !== best);
    return o[best] >= rest.reduce((a, b) => a + b, 0) / rest.length + 5 ? best : -1;
  }
  /** Hype the star when they do something big; a few times a match, never back to back. */
  private hypeStar(seat: number | undefined, pri: number): boolean {
    if (seat === undefined || seat !== this.starSeat || this.starCalls >= 4 || Math.random() > 0.6) return false;
    announcer.say([...this.elVo(seat), this.oneOf(...(this.starCalls ? ['star_hot', 'star_show', 'star_again', 'star_class'] : ['star_class', 'star_show']))], pri);
    this.starCalls++;
    return true;
  }
  private oneOf<T>(...xs: T[]): T { return xs[Math.floor(Math.random() * xs.length)]; }

  constructor(private readonly engine: Engine, private readonly opts: MatchViewOptions) {
    this.match = opts.match;
    this.kit = matchKits(opts.teams[0].colors, opts.teams[1].colors);
    this.world = opts.match.world;
    this.speed = opts.mode === 'play' ? 1 : opts.speed;
    this.humanSeat = opts.net ? (opts.net.seat >= 0 ? opts.net.seat : undefined) : opts.mode === 'play' ? opts.match.options.humanSeat : undefined;
    // Dev only: lets a test compare two tabs of one online match.
    if (import.meta.env.DEV && opts.net) (window as unknown as { chiNet: unknown }).chiNet = { tick: () => this.netTick, pred: () => this.predTick, hash: () => worldHash(this.world), view: this };
    if (import.meta.env.DEV) (window as unknown as { chiView: unknown }).chiView = this;
    this.camMode = 'director';
    this.director = new Director(this.world, opts.mine);

    this.views = this.world.fighters.map((f, i) => this.makeView(i, f));
    this.previous = this.world.fighters.map((f) => ({ x: f.pos.x, z: f.pos.z }));
    this.buildDeckLines();
    engine.stage.shakeRoot.add(this.deck);
    engine.camera.reset();
    engine.camera.camera.fov = opts.mode === 'play' ? 62 : 48;
    engine.camera.camera.updateProjectionMatrix();
    this.snapCamera();

    this.hud = this.buildHud();
    document.body.append(this.hud);

    const sfx = engine.sfx;
    sfx.startAmbience();

    this.onKey = (e) => this.key(e);
    this.onLock = () => this.lockChanged();
    this.onNoInput = () => { if (this.humanSeat !== undefined) this.showPlayGate(true); };
    this.onPress = (e) => this.press(e);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('pointerdown', this.onPress);
    if (opts.net) {
      // The pre-match show ends for everyone at once: when most players vote to skip, or the host's show runs out.
      opts.net.onSkipVote = (votes, need) => this.skipVotes(votes, need);
      opts.net.onSkipGo = () => this.skipPreshow?.();
    }
    document.addEventListener('pointerlockchange', this.onLock);
    window.addEventListener('gameinputunavailable', this.onNoInput);

    if (this.humanSeat !== undefined) {
      const f = this.world.fighters[this.humanSeat];
      engine.input.setYaw(f.yaw);
      this.rigYaw = f.yaw;
    }
    engine.stage.setCrowd([0.35, 0.6, 0.85, 1][opts.tier ?? 0] ?? 1);
    engine.owner = this;
    // Hold the picture (and the clock) until the shaders are built: a beat of
    // stillness at the walk-on beats a stutter through the opening exchange.
    engine.warming = true;
    const ready = () => { engine.warming = false; };
    // After the HUD has painted, so the click that started the match answers at once.
    setTimeout(() => { if (this.disposed) return; this.warmEffects(); void engine.warmUp().then(ready); }, 30);
    setTimeout(ready, 2500);
    announcer.preload();
    this.runPreshow(opts.preview ?? [{ kind: 'welcome', icon: '🎙️', title: 'TONIGHT', text: `${opts.teams[0].name} vs ${opts.teams[1].name}`, clips: ['welcome', `lg_${opts.tier ?? 0}`, 'tonight', '@home', 'versus', '@away'] }]);
  }

  // ---------------------------------------------------------- trailer --
  // Capture hooks for the ?trailer mode (src/dev/trailer.ts); nothing else calls these.

  /** Holds the clock at `scale` until called again with 1. */
  trailerSlow(scale: number): void {
    this.slowUntil = scale < 1 ? Infinity : 0;
    this.slowScale = scale;
  }

  trailerFreeze(): boolean {
    this.paused = !this.paused;
    return this.paused;
  }

  /** Charges every ultimate on the deck and has `seat` (default: whoever is closest to a foe) fire theirs now. */
  trailerUltimates(seat?: number): void {
    let best = -1; let bestGap = Infinity;
    for (const f of this.world.fighters) {
      if (f.benched || f.state === 'down') continue;
      f.ult = FIGHTER.maxUlt;
      const foe = nearestEnemy(this.world, f);
      const gap = foe ? Math.hypot(foe.pos.x - f.pos.x, foe.pos.z - f.pos.z) : Infinity;
      if (f.id !== this.humanSeat && gap < bestGap) { bestGap = gap; best = f.id; }
    }
    if (seat !== undefined) best = seat;
    if (best >= 0) this.match.forced.set(best, BUTTON.ultimate);
  }

  /** Launches `seat` (default: whoever is nearest their own back edge) off it, so the splash cam picks it up. */
  trailerRingOut(seat?: number): void {
    const back = (f: { team?: number }) => ((f.team ?? 0) === 0 ? -1 : 1);
    const f = this.world.fighters
      .filter((g) => !g.benched && !g.falling && g.state !== 'down')
      .sort((a, b) => b.pos.z * back(b) - a.pos.z * back(a))
      .find((g) => seat === undefined || g.id === seat);
    if (!f) return;
    // Airborne knockback decays at ~3.2/s: a 0.5s hop keeps ~80% of it, so size
    // the shove to clear the drop with room for whatever they were running into.
    const toEdge = ARENA.halfLength - f.pos.z * back(f) + 6;
    f.knockback.x = (Math.random() - 0.5) * 6;
    f.knockback.z = back(f) * toEdge * 4;
    f.vy = Math.max(f.vy, 9);
    f.grounded = false;
    f.clutchUsed = true; // no edge save: this one is going in the water
    f.hitControlAt = this.world.tick + ticks(0.8);
  }

  /**
   * Rides along with `seat`: 'eyes' looks out through their helmet, 'shoulder'
   * is the player's over-shoulder cam. null hands back to the broadcast.
   */
  trailerPov(seat: number | null, mode: 'eyes' | 'shoulder' = 'eyes'): void {
    this.pov = seat === null ? null : { seat, mode };
    this.povFresh = true;
    this.engine.camera.reset();
  }

  /** The first seat on the deck bending `element`, for lining up a POV take. */
  trailerSeat(element: string): number {
    return this.world.fighters.findIndex((f) => !f.benched && f.element === element);
  }

  private povCamera(dt: number, elapsed: number): void {
    const { seat, mode } = this.pov!;
    const f = this.world.fighters[seat];
    const view = this.views[seat];
    this.els.letterbox.classList.remove('on');
    if (mode === 'shoulder') {
      this.setFov(62);
      this.engine.camera.update(f, view.group.position.x, view.group.position.z, f.yaw, dt, elapsed);
      return;
    }
    const eye = view.eyePoint(this.tmp);
    const fwd = yawToDir(f.yaw);
    // Looks at the foe unless they are behind, so hits land mid-frame; else straight down the facing.
    const foe = nearestEnemy(this.world, f);
    const look = new THREE.Vector3(eye.x + fwd.x * 12, eye.y - 0.6, eye.z + fwd.z * 12);
    if (foe) {
      const dx = foe.pos.x - f.pos.x; const dz = foe.pos.z - f.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 26 && (dx * fwd.x + dz * fwd.z) / (d || 1) > 0.15) look.set(foe.pos.x, 1.3 + foe.y, foe.pos.z);
    }
    if (this.povFresh) { this.camPos.copy(eye); this.camLook.copy(look); this.povFresh = false; }
    this.camPos.lerp(eye, 1 - Math.exp(-30 * dt));
    this.camLook.lerp(look, 1 - Math.exp(-9 * dt));
    this.setFov(80);
    this.applyCamera(elapsed, dt);
  }

  /** Jumps the series to 2–2 so the next round is the Element Clash. */
  trailerClash(): void {
    const r = this.world.round;
    if (r.phase === 'matchOver') return;
    r.teamWins = [LEAGUE_MATCH.roundsToWin - 1, LEAGUE_MATCH.roundsToWin - 1];
    r.matchWinner = null;
    r.phase = 'roundOver';
    r.phaseUntil = this.world.tick + 1;
  }

  // ------------------------------------------------------------ setup --

  /** Slow motion for `seconds` of real time; a deeper slow-mo already running wins. */
  private slowMo(elapsed: number, seconds: number, scale: number): void {
    if (elapsed < this.slowUntil && this.slowScale <= scale) { this.slowUntil = Math.max(this.slowUntil, elapsed + seconds); return; }
    this.slowUntil = elapsed + seconds;
    this.slowScale = scale;
  }

  /** True while the broadcast cameras (not the player's own) are on screen. */
  private get broadcasting(): boolean {
    return this.humanSeat === undefined || this.spectating;
  }

  /**
   * Sees ring-outs coming. While anyone is flying from a big hit, a copy of the
   * match is run ~0.65s ahead in which everyone sprints back toward the centre
   * (so only a push nobody could fight off counts); if someone still goes over
   * the edge in it, the camera gets there first and the clock slows,
   * so the flight itself is the shot instead of the splash afterwards.
   */
  private lookAhead(elapsed: number): void {
    const w = this.world;
    if (w.tick < this.nextLookahead || w.round.phase !== 'fight') return;
    this.nextLookahead = w.tick + 5;
    // A call that never came true lapses, so the real fall still gets its shot.
    for (const [id, tick] of this.calledOut) if (tick < w.tick - 90 && !w.fighters[id].falling) this.calledOut.delete(id);
    if (!w.fighters.some((f) => !f.falling && f.state !== 'down' && !this.calledOut.has(f.id) && Math.hypot(f.knockback.x, f.knockback.z) > 4)) return;
    const ghost = structuredClone(w);
    for (let t = 0; t < 40; t++) {
      step(ghost, ghost.fighters.map((f) => ({ ...emptyCommand(), moveZ: 1, aimYaw: dirToYaw({ x: -f.pos.x, z: -f.pos.z }) })));
      for (const e of ghost.events) if (e.type === 'fall') { this.callRingOut(e.fighter, elapsed); return; }
      if (ghost.round.phase !== 'fight') return;
    }
  }

  private callRingOut(fighter: number, elapsed: number): void {
    if (this.calledOut.has(fighter)) return;
    this.calledOut.set(fighter, this.world.tick);
    if (!this.broadcasting) {
      // Your own camera keeps control, but the moment still lands: the clock
      // drops to slow motion, the frame pushes in and speed lines frame the flight.
      if (this.opts.net) return;
      const f = this.world.fighters[fighter];
      this.slowMo(elapsed, 0.9, 0.25);
      this.engine.camera.addPunch(0.7);
      if (f) this.engine.impact.trigger('cast', 0.7, this.engine.toScreen(f.pos.x, f.y + 1, f.pos.z));
      return;
    }
    this.director.cue('ringOut', fighter, fighter, elapsed);
    this.slowMo(elapsed, 1.5, 0.3);
  }

  /**
   * Plays every move on the deck once, in a throwaway copy of the match and a
   * throwaway effects layer, and compiles whatever that draws. Each effect
   * otherwise built its shaders the first time it was thrown, which is why the
   * opening exchange of every match stuttered.
   */
  private warmEffects(): void {
    const w = structuredClone(this.world);
    w.round.phase = 'fight';
    const vfx = new Vfx();
    for (let t = 0; t < 200; t++) {
      const press = t % 40 < 2 ? BUTTON[ABILITY_SLOTS[Math.floor(t / 40) % ABILITY_SLOTS.length]] : 0;
      const inputs = w.fighters.map((f) => {
        f.chi = 999; f.ult = 100; f.cooldowns = {};
        const foe = nearestEnemy(w, f);
        return { ...emptyCommand(), aimYaw: foe ? dirToYaw({ x: foe.pos.x - f.pos.x, z: foe.pos.z - f.pos.z }) : f.yaw, buttons: press };
      });
      step(w, inputs);
      vfx.consume(w, w.events);
      this.engine.keepShaders(vfx.group);
      vfx.update(w, TICK_DT, t * TICK_DT);
    }
    vfx.dispose();
  }

  private makeView(i: number, f = this.world.fighters[i]): FighterView {
    const kit = this.kit[f.team ?? 0];
    const view = new FighterView(f, appearanceFor(this.match.benders[i], kit), hexNum(kit.primary));
    view.setFlair(flairOf(this.match.benders[i], !!this.opts.net));
    this.engine.stage.shakeRoot.add(view.group);
    return view;
  }

  private buildDeckLines(): void {
    const W = ARENA.halfWidth;
    for (const team of [0, 1] as const) {
      const side = team === 0 ? -1 : 1;
      const color = new THREE.Color(this.kit[team].primary);
      // A flat strip across the deck between two depth curves (from the centre line).
      const band = (near: (x: number) => number, far: (x: number) => number, y: number): THREE.BufferGeometry => {
        const N = 48; const pos: number[] = []; const idx: number[] = [];
        for (let i = 0; i <= N; i++) {
          const x = -W + (2 * W * i) / N;
          pos.push(x, y, side * near(x), x, y, side * far(x));
          if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        return g;
      };
      for (let z = 1; z <= 3; z++) {
        const tint = new THREE.Mesh(
          band((x) => zoneLine(z - 1, x), (x) => zoneLine(z, x), 0.011),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.035 + z * 0.025, depthWrite: false, side: THREE.DoubleSide }),
        );
        this.deck.add(tint);
      }
      for (let k = 1; k <= 2; k++) {
        const line = new THREE.Mesh(
          band((x) => zoneLine(k, x) - 0.12, (x) => zoneLine(k, x) + 0.12, 0.026),
          new THREE.MeshBasicMaterial({ color: color.clone().lerp(new THREE.Color('#ffffff'), 0.35), transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
        );
        this.deck.add(line);
      }
    }
  }

  // -------------------------------------------------------------- HUD --

  private buildHud(): HTMLElement {
    const [home, away] = this.opts.teams;
    const root = h('div#hud');
    root.id = 'hud';
    const sb = h('div.scorebug', null,
      h('div.sb-team.home', { style: `--tc:${this.kit[0].primary}` }, h('span', { html: crest(home.name, this.kit[0], 26) }), h('span.sb-name', null, home.name), (this.els.w0 = h('div.sb-wins'))),
      h('div.sb-mid', null, (this.els.clock = h('div.sb-clock', null, String(LEAGUE_MATCH.roundSeconds))), (this.els.round = h('div.sb-round', null, 'ROUND 1'))),
      h('div.sb-team.away', { style: `--tc:${this.kit[1].primary}` }, h('span', { html: crest(away.name, this.kit[1], 26) }), h('span.sb-name', null, away.name), (this.els.w1 = h('div.sb-wins'))),
    );
    const terr = h('div.territory', { style: `--hc:${home.colors.trim};--ac:${away.colors.trim}` },
      h('div.tb.h', null, (this.els.t0 = h('i'))), h('div.tb.a', null, (this.els.t1 = h('i'))));
    this.els.rosterH = h('div.roster.home');
    this.els.rosterA = h('div.roster.away');
    this.els.tags = h('div.tags');
    this.els.feed = h(`div.feed${feedOpen ? '.open' : ''}`);
    const feedToggle = h('button.feed-toggle', { title: 'Show more or less commentary', onclick: () => {
      feedOpen = !feedOpen;
      this.els.feed.classList.toggle('open', feedOpen);
      feedToggle.textContent = feedOpen ? '💬 Less' : '💬 More';
      this.lastFeed = null;
    } }, feedOpen ? '💬 Less' : '💬 More');
    this.els.feed.append(feedToggle);
    this.els.feedLines = h('div.feed-lines');
    this.els.feed.append(this.els.feedLines);
    this.els.banner = h('div.banner');
    this.els.hurt = h('div.hurt');
    this.els.letterbox = h('div.letterbox', null, h('i'), h('i'));
    this.els.shot = h('div.shot-label');
    this.els.controls = h('div.controls');
    root.append(this.els.letterbox, this.els.shot, this.els.hurt, this.els.tags, sb, terr, this.els.rosterH, this.els.rosterA, this.els.feed, this.els.banner, this.els.controls);
    if (this.humanSeat !== undefined) this.buildPlayerHud(root);
    this.buildRows();
    this.buildControls();
    return root;
  }

  /** The player's own crosshair, bars and ability tray. */
  private buildPlayerHud(root: HTMLElement): void {
    this.els.cross = h('div.crosshair');
    this.els.tray = h('div.tray');
    this.els.you = h('div.you-bars', null, h('div.hb', null, (this.els.yh = h('i'))), h('div.cb', null, (this.els.yc = h('i'))), h('div.ub', null, (this.els.yu = h('i'))));
    this.els.clutchCue = h('div.clutch-cue', null, h('b', null, 'SHIFT'), ' SAVE!');
    this.els.saveChip = h('div.save-chip', { title: 'Edge save: Shift as you go over the edge. Once a round.' });
    root.append(this.els.cross, this.els.you, this.els.tray, this.els.clutchCue, this.els.saveChip);
    this.buildTray();
  }

  private buildRows(): void {
    this.els.rosterH.replaceChildren();
    this.els.rosterA.replaceChildren();
    this.els.tags.replaceChildren();
    this.rows = [];
    this.tags = [];
    this.world.fighters.forEach((f, i) => {
      const b = this.match.benders[i];
      const kit = this.kit[f.team ?? 0];
      const you = i === this.humanSeat;
      const row = h(`div.fr${you ? '.you' : ''}`, null,
        h('span', { html: portrait(b, kit, { size: 34 }) }),
        h('div.fn', null, h('span', null, `${ELEMENT_ICON[b.element]} ${short(b)}`), h('span.fz', null, 'Z1'), h('b.pct', null, '0%')),
        h('div.bars', null, h('div.hb', null, h('i')), h('div.cb', null, h('i'))),
      );
      (f.team === 0 ? this.els.rosterH : this.els.rosterA).append(row);
      this.rows[i] = row;
      const tag = h(`div.tag${you ? '.you' : ''}`, { style: `--tc:${kit.primary}` }, you ? 'YOU' : short(b));
      this.els.tags.append(tag);
      this.tags[i] = tag;
    });
  }

  private buildTray(): void {
    if (this.humanSeat === undefined) return;
    const f = this.world.fighters[this.humanSeat];
    this.els.tray.replaceChildren(...ABILITY_SLOTS.map((slot) =>
      h('div.slot', { 'data-slot': slot }, h('i.cd'), h('span.k', null, TRAY_KEY[SLOT_KEYS[slot]] ?? SLOT_KEYS[slot]), h('span.nm', null, abilityOf(f, slot).name))));
    this.els.saveChip.replaceChildren(h('b', null, '⇧'), ` ${CLUTCH_NAME[f.element] ?? 'Edge Save'}`);
  }

  private buildControls(): void {
    const c = this.els.controls;
    c.replaceChildren();
    if (this.humanSeat === undefined) {
      this.els.speedBtn = h('button.btn.small', { onclick: () => this.cycleSpeed(), title: 'Speed (S)' }, `⏩ ${this.speed}x`);
      this.els.camBtn = h('button.btn.small', { onclick: () => this.cycleCam(), title: 'Camera (C)' }, `🎥 ${CAM_LABEL[this.camMode]}`);
      if (!this.opts.net) c.append(this.els.speedBtn);
      c.append(this.els.camBtn);
    }
    this.els.toBtn = h('button.btn.small', { onclick: () => this.openTimeout(), title: 'Timeout (T)' }, `⏱️ Timeout (${this.match.timeoutsLeft[this.opts.mine]})`);
    this.els.subBtn = h('button.btn.small', { onclick: () => this.openSub(), title: 'Substitute between rounds' }, '🔁 Sub');
    this.els.callBtn = h('button.btn.small.call-btn', { onclick: () => this.toggleWheel(), title: 'Team calls (G)' }, '📣 Calls');
    if (this.opts.net) { c.append(this.els.callBtn); return; }
    const locks = this.opts.locks ?? {};
    if (!locks.calls) c.append(this.els.callBtn);
    if (!locks.timeout) c.append(this.els.toBtn);
    if (!locks.sub) c.append(this.els.subBtn);
    if (this.humanSeat === undefined) c.append(h('button.btn.small', { onclick: () => this.skip(), title: 'Skip to result' }, '⏭️ Skip'));
    c.append(h('button.btn.small', { onclick: () => this.openPause(), title: 'Pause (Esc)' }, '⏸'));
  }

  /** The announcer calling a hot hand by team and element: "[the Chompers] [EARTHBENDER!] [is AMAZING today!]". */
  private presentPraise(): void {
    const list = this.match.praise;
    while (this.seenPraise < list.length) {
      const p = list[this.seenPraise++];
      const clip = p.kind === 'triple' ? this.oneOf('unstoppable', 'one_man_army')
        : p.kind === 'double' ? this.oneOf('amazing', 'rampage')
        : p.kind === 'amazing' ? this.oneOf('amazing', 'game_of_life')
        : this.oneOf('cooking', 'amazing');
      announcer.say([...this.elVo(p.seat), clip], 3);
      const ours = (this.world.fighters[p.seat].team ?? 0) === this.opts.mine;
      const who = short(this.match.benders[p.seat]).toUpperCase();
      const box = this.match.box[p.seat];
      if (p.kind === 'triple') this.banner(`${who} WIPES THEM OUT!`, ours ? 'good' : 'bad', 'Three knockouts in one round');
      else if (p.kind === 'double') this.banner(`${who}: DOUBLE KO!`, ours ? 'good' : 'bad', `${box.knockouts} knockouts · ${Math.round(box.damage)} damage`);
      else this.flashHot(`🔥 ${who} IS ON FIRE · ${box.knockouts} KO · ${Math.round(box.damage)} dmg`);
      this.engine.stage.cheer(0.9);
    }
  }

  private flashHot(text: string): void {
    const flash = h('div.call-flash.hot', null, text);
    this.hud.append(flash);
    setTimeout(() => flash.remove(), 1800);
  }

  /** The second wind of the last bender standing: rings, banner, the call. */
  private presentLastStands(elapsed: number): void {
    const stands = this.match.lastStands;
    while (this.seenStands < stands.length) {
      const s = stands[this.seenStands++];
      const f = this.world.fighters[s.seat];
      const ours = (f.team ?? 0) === this.opts.mine;
      const who = short(this.match.benders[s.seat]).toUpperCase();
      const mine = s.seat === this.humanSeat;
      const goal = `knock out ${s.need} to win`;
      const tone = ours ? 'good' : 'bad';
      this.views[s.seat].lastStand = true;
      if (s.kind === 'extend') {
        // The round-winning knockout: the clutch payoff takes it from here.
        if (!s.need) continue;
        // Each knockout inside the stand gets a bigger call than the last.
        this.banner(s.need === 1 ? 'ONE LEFT!' : s.need === 2 ? 'TWO TO GO!' : `${s.need} TO GO`, tone, `${who} · +${LAST_STAND.perKo}s on the surge`);
        announcer.say([s.need === 1 ? this.oneOf<Clip>('oh_my', 'damn') : this.oneOf<Clip>('what_a_play', 'wtf')], 3);
        this.engine.stage.cheer(1 + (3 - s.need) * 0.3);
        this.engine.sfx.standSurge();
        if (!this.opts.net) this.slowMo(elapsed, 0.5, 0.4);
        continue;
      }
      if (s.kind === 'spent') {
        this.banner(mine ? 'SURGE SPENT' : `${who} IS SPENT`, ours ? 'bad' : 'good', mine ? 'Slower and softer now · hang on' : ours ? 'Hang on!' : 'Go get them!');
        continue;
      }
      // The moment: the crowd rises, the clock slows, the cameras find the bender.
      this.banner(s.level === 2 ? 'LAST STAND' : `${who}: LAST STAND`, tone,
        mine ? `${LAST_STAND.burst}s surge · every knockout buys more · ${goal}` : `${who} · 1 vs ${s.level + 1} · ${goal}`);
      this.engine.sfx.standSurge();
      announcer.say([...this.elVo(s.seat), 'last_stand'], s.level === 2 ? 4 : 3);
      this.engine.stage.cheer(s.level === 2 ? 1.4 : 1.1);
      this.hud.classList.remove('stand-flash');
      void this.hud.offsetWidth;
      this.hud.classList.add('stand-flash');
      if (!this.opts.net) this.slowMo(elapsed, s.level === 2 ? 1.4 : 1, s.level === 2 ? 0.3 : 0.45);
      if (this.broadcasting) this.director.cue('ultimate', s.seat, s.seat, elapsed);
    }
    // The surge clock on the rings, the music leaning in, a heartbeat at the end.
    let surging = false;
    this.views.forEach((v, i) => {
      const st = this.world.round.phase === 'fight' ? this.match.standOf(i) : null;
      v.lastStand = !!st;
      if (!st) return;
      v.standLeft = st.total ? st.left / st.total : 0;
      v.standSpent = st.spent;
      if (st.spent) return;
      surging = true;
      const beat = Math.ceil(st.left);
      if (st.left > 0 && beat <= 3 && beat !== this.lastBeat[i]) { this.lastBeat[i] = beat; this.engine.sfx.heartbeat(); }
    });
    if (surging !== this.surgeMusic) { this.surgeMusic = surging; this.engine.sfx.setSurge(surging); this.hud.classList.toggle('stand-live', surging); }
  }

  private banner(text: string, tone: 'good' | 'bad' | '' = '', small = ''): void {
    const b = this.els.banner;
    b.className = `banner ${tone}`;
    b.innerHTML = `${esc(text)}${small ? `<small>${esc(small)}</small>` : ''}`;
    void b.offsetWidth;
    b.classList.add('show');
  }

  private floater(x: number, z: number, y: number, text: string, cls = '', size = 22): void {
    const p = this.project(x, y, z);
    if (!p) return;
    const d = h(`div.dmg${cls ? '.' + cls : ''}`, { style: `left:${p.x}px;top:${p.y}px;font-size:${size}px` }, text);
    this.hud.append(d);
    setTimeout(() => d.remove(), 900);
  }

  private project(x: number, y: number, z: number): { x: number; y: number } | null {
    this.tmp.set(x, y, z).project(this.engine.camera.camera);
    if (this.tmp.z > 1 || this.tmp.z < -1) return null;
    return { x: (this.tmp.x + 1) / 2 * window.innerWidth, y: (1 - this.tmp.y) / 2 * window.innerHeight };
  }

  // ----------------------------------------------------------- control --

  private key(e: KeyboardEvent): void {
    if (this.closeModal) return;
    if (this.preshowEl && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) { e.preventDefault(); this.askSkip(); return; }
    if (this.callKey(e)) return;
    if (e.code === 'Escape' && this.humanSeat === undefined) { e.preventDefault(); this.openPause(); return; }
    if (this.humanSeat !== undefined && this.engine.input.pointerLocked) return;
    if (e.code === 'KeyS' && this.humanSeat === undefined && !this.opts.net) this.cycleSpeed();
    if (e.code === 'KeyC' && this.humanSeat === undefined) this.cycleCam();
    if (e.code === 'KeyT' && !this.opts.net && !this.opts.locks?.timeout) this.openTimeout();
  }

  // ---------------------------------------------------------- preshow --

  private preshowEl: HTMLElement | null = null;
  private preshowTimer = 0;
  /** The pre-match show's camera: which card is up, and when it came up. */
  private preshowShot = { card: 0, kind: '', at: -1, lane: -1 };

  /**
   * The pre-match show: one broadcast card at a time, each held while the
   * announcer reads it (and at least long enough to read), then the walk-on.
   * The clock does not start until it is over; Skip or Space ends it early.
   */
  private runPreshow(cards: PreviewCard[]): void {
    const kit = this.kit;
    const el = h('div.preshow');
    const card = h('div.ps-card');
    const dots = h('div.ps-dots', null, ...cards.map(() => h('i')));
    const skip = h('button.btn.small.ps-skip', { onclick: () => this.askSkip() }, this.opts.net ? 'Vote skip ▶' : 'Skip ▶');
    this.els.psSkip = skip;
    el.append(card, h('div.ps-foot', null, dots, skip));
    this.hud.append(el);
    this.preshowEl = el;
    this.els.letterbox.classList.add('on');
    let index = -1;
    let shownAt = 0;
    const clipsOf = (c: PreviewCard) => c.clips.map((id) => (id === '@home' ? this.teamVo(0) : id === '@away' ? this.teamVo(1) : id));
    const show = (i: number) => {
      index = i;
      const c = cards[i];
      shownAt = performance.now();
      dots.querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', k <= i));
      const body: (HTMLElement | string)[] = [
        h('div.ps-head', null, h('span.ps-icon', null, c.icon), h('b', null, c.title),
          c.heat ? h('span.ps-heat', { title: 'Rivalry heat' }, '🔥'.repeat(c.heat)) : ''),
        h('div.ps-text', null, c.text),
      ];
      if (c.pairs) {
        body.push(h('div.ps-pairs', null, ...c.pairs.map((p) => h('div.ps-pair', null,
          h('div.ps-b', null, h('span', { html: portrait(p.home, kit[0], { size: 40 }) }), h('span', null, `${ELEMENT_ICON[p.home.element]} ${short(p.home)}`), h('small', null, `${benderOvr(p.home)} OVR`)),
          h('div.ps-vs', null, 'VS'),
          h('div.ps-b.r', null, h('span', { html: portrait(p.away, kit[1], { size: 40 }) }), h('span', null, `${short(p.away)} ${ELEMENT_ICON[p.away.element]}`), h('small', null, `${benderOvr(p.away)} OVR`)),
          h('div.ps-note', null, p.note),
        ))));
      }
      if (c.sub) body.push(h('div.ps-sub', null, c.sub));
      card.replaceChildren(...body);
      card.className = `ps-card ${c.kind}`;
      this.preshowShot = { card: i, kind: c.pairs ? 'pairs' : c.kind, at: -1, lane: -1 };
      void card.offsetWidth;
      card.classList.add('in');
      announcer.say(clipsOf(c), 3);
      ui.whoosh();
    };
    const tick = () => {
      if (this.disposed) return;
      const held = performance.now() - shownAt;
      const minHold = cards[index].pairs ? 5200 : 3400;
      if ((held > minHold && announcer.idleFor() > 0.25) || held > 11000) {
        if (index + 1 < cards.length) show(index + 1);
        // Online the host's show is the one that counts; a guest whose show ran out first waits on it.
        else if (!this.opts.net) return finish();
        else { if (this.opts.net.isHost) this.opts.net.introOver(); return; }
      }
      this.preshowTimer = window.setTimeout(tick, 120);
    };
    const finish = () => {
      if (!this.preshowEl) return;
      clearTimeout(this.preshowTimer);
      this.preshowEl.remove();
      this.preshowEl = null;
      this.els.letterbox.classList.remove('on');
      this.setFov(48);
      announcer.stop();
      announcer.say(['pre_zones'], 3);
      this.engine.stage.cheer(1);
      this.countdown();
    };
    this.skipPreshow = finish;
    show(0);
    this.preshowTimer = window.setTimeout(tick, 400);
  }

  /** Skip pressed: offline the show just ends; online it is a vote. */
  private askSkip(): void {
    const net = this.opts.net;
    if (!net) { this.skipPreshow?.(); return; }
    if (this.voted) return;
    this.voted = true;
    ui.click();
    net.voteSkip();
  }

  private voted = false;
  /** Online: rejoining a match already under way, so no countdown. */
  jumpIn = false;

  private skipVotes(votes: number, need: number): void {
    const b = this.els.psSkip;
    if (b && this.preshowEl) b.textContent = `${this.voted ? '✓ Voted' : 'Vote skip ▶'} ${votes}/${need}`;
  }

  /** 3, 2, 1, FIGHT, then the clock starts by itself. A rejoin skips straight to play. */
  private countdown(): void {
    if (this.started || this.disposed) return;
    if (this.jumpIn) { this.go(); return; }
    const el = h('div.countdown');
    this.hud.append(el);
    const steps = ['3', '2', '1', 'FIGHT!'];
    steps.forEach((txt, i) => setTimeout(() => {
      if (this.disposed) return;
      el.textContent = txt;
      el.className = `countdown${i === steps.length - 1 ? ' go' : ''}`;
      void el.offsetWidth;
      el.classList.add('show');
      if (i < steps.length - 1) ui.click(); else { ui.good(); this.engine.stage.cheer(1.2); this.go(); }
    }, i * 800));
    setTimeout(() => el.remove(), steps.length * 800 + 300);
  }

  /** The match is on. Mouse capture comes along if the browser allows it now, or on the next click. */
  private go(): void {
    this.started = true;
    this.paused = false;
    if (this.humanSeat === undefined) return;
    const nav = navigator as Navigator & { userActivation?: { isActive: boolean } };
    if (!this.engine.input.pointerLocked && nav.userActivation?.isActive) this.engine.input.requestLock();
    if (!this.engine.input.pointerLocked) this.showPlayGate(false);
  }

  /** Any click on the field (not on a button or a dialog) takes the mouse for aiming. */
  private press(e: PointerEvent): void {
    if (this.humanSeat === undefined || this.engine.input.pointerLocked || this.closeModal || this.preshowEl || !this.started || this.concluded) return;
    if ((e.target as HTMLElement | null)?.closest('button, a, input, select, textarea, .modal, details')) return;
    this.engine.input.requestLock();
  }

  /** Cuts the pre-match show short (a key press, or a player rejoining a match already under way). */
  skipPreshow: (() => void) | null = null;

  // ------------------------------------------------------------ calls --

  /**
   * Hotkeys for team calls. G opens the wheel (then 1-6 picks); in play mode
   * Z marks whoever you are aiming at, X groups up, B spreads out. These work
   * with the mouse captured, so a call never costs you the fight.
   */
  private callKey(e: KeyboardEvent): boolean {
    if (e.repeat || this.opts.locks?.calls) return false;
    if (this.wheel) {
      const n = Number(e.key);
      if (n >= 1 && n <= this.wheelPicks.length) { e.preventDefault(); this.wheelPicks[n - 1](); return true; }
      if (e.code === 'KeyG' || e.code === 'Escape') { e.preventDefault(); this.closeWheel(); return true; }
    }
    if (e.code === 'KeyG') { e.preventDefault(); this.toggleWheel(); return true; }
    if (this.humanSeat === undefined || this.match.done) return false;
    if (e.code === 'KeyZ') { const t = this.aimedEnemy(); if (t !== null) this.makeCall({ kind: 'focus', target: t }); return true; }
    if (e.code === 'KeyX') { this.makeCall({ kind: 'group' }); return true; }
    if (e.code === 'KeyB') { this.makeCall({ kind: 'spread' }); return true; }
    return false;
  }

  /** The standing enemy closest to the player's crosshair. */
  private aimedEnemy(): number | null {
    const me = this.world.fighters[this.humanSeat!];
    let best: number | null = null;
    let bestScore = Infinity;
    for (const f of this.world.fighters) {
      if ((f.team ?? 0) === (me.team ?? 0) || f.state === 'down' || f.falling || f.benched) continue;
      const yaw = dirToYaw({ x: f.pos.x - me.pos.x, z: f.pos.z - me.pos.z });
      const off = Math.abs(Math.atan2(Math.sin(yaw - this.rigYaw), Math.cos(yaw - this.rigYaw)));
      const score = off + Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z) * 0.01;
      if (score < bestScore) { bestScore = score; best = f.id; }
    }
    return best;
  }

  private makeCall(order: TeamCall): void {
    // Online a call is part of the command stream, so it lands on every machine on the same tick.
    let line: string;
    if (this.opts.net) { this.netCall = order; line = 'Call sent!'; } else line = this.match.call(this.opts.mine, order);
    ui.click();
    this.closeWheel();
    const flash = h('div.call-flash', null, `📣 ${line}`);
    this.hud.append(flash);
    setTimeout(() => flash.remove(), 1800);
    if (order.kind === 'focus') {
      const f = this.world.fighters[order.target];
      this.floater(f.pos.x, f.pos.z, 3.4, '🎯', 'mine', 30);
    }
  }

  private toggleWheel(): void {
    if (this.wheel) { this.closeWheel(); return; }
    if (this.match.done) return;
    const mine = this.opts.mine;
    const state = this.match.calls[mine];
    const items: { icon: string; label: string; sub: string; on: boolean; off?: boolean; pick: () => void }[] = [];
    this.world.fighters.forEach((f, i) => {
      if ((f.team ?? 0) === mine) return;
      const b = this.match.benders[i];
      const gone = f.state === 'down' || f.falling || !!f.benched;
      items.push({ icon: ELEMENT_ICON[b.element], label: `Focus ${short(b)}`, sub: `${Math.round(f.hp)} hp · Z${f.zone ?? 1}`, on: state.focus === i, off: gone, pick: () => this.makeCall({ kind: 'focus', target: i }) });
    });
    items.push(
      { icon: '🫂', label: 'Group up', sub: 'Cover each other · +power', on: state.formation === 'group', pick: () => this.makeCall({ kind: 'group' }) },
      { icon: '↔️', label: 'Spread out', sub: 'Hold wide lanes', on: state.formation === 'spread', pick: () => this.makeCall({ kind: 'spread' }) },
      { icon: '🧠', label: 'Play free', sub: 'Back to tactics', on: state.focus === null && state.formation === 'free', pick: () => this.makeCall({ kind: 'free' }) },
    );
    this.wheelPicks = items.map((it) => (it.off ? () => undefined : it.pick));
    const wheel = h('div.call-wheel', { onclick: (e: Event) => { if (e.target === wheel) this.closeWheel(); } });
    const ring = h('div.cw-ring');
    items.forEach((it, k) => {
      const a = (k / items.length) * Math.PI * 2 - Math.PI / 2;
      ring.append(h(`button.cw-slice${it.on ? '.on' : ''}${it.off ? '.off' : ''}`, {
        style: `--x:${Math.cos(a).toFixed(3)};--y:${Math.sin(a).toFixed(3)}`,
        onclick: () => { if (!it.off) it.pick(); },
      }, h('i', null, it.icon), h('b', null, it.label), h('small', null, it.sub), h('kbd', null, String(k + 1))));
    });
    ring.append(h('div.cw-hub', null, h('b', null, '📣'), h('small', null, this.humanSeat === undefined ? 'Coach calls' : '1-6 · Z/X/B')));
    wheel.append(ring);
    this.hud.append(wheel);
    this.wheel = wheel;
    ui.click();
  }

  private closeWheel(): void {
    this.wheel?.remove();
    this.wheel = null;
    this.wheelPicks = [];
  }

  /** Marks the focus target over its head and shows the standing call on the button. */
  private refreshCalls(): void {
    const state = this.match.calls[this.opts.mine];
    const sig = `${state.focus}|${state.formation}`;
    if (sig === this.callSig) return;
    this.callSig = sig;
    this.tags.forEach((t, i) => t.classList.toggle('target', state.focus === i));
    const label = state.focus !== null ? `🎯 ${short(this.match.benders[state.focus])}` : state.formation === 'group' ? '🫂 Grouped' : state.formation === 'spread' ? '↔️ Spread' : '📣 Calls';
    this.els.callBtn.textContent = label;
    this.els.callBtn.classList.toggle('on', sig !== 'null|free');
  }

  private cycleSpeed(): void {
    this.speed = this.speed >= 4 ? 1 : this.speed * 2;
    this.els.speedBtn.textContent = `⏩ ${this.speed}x`;
    ui.click();
  }

  /** Back to the player's own camera: drop whatever cinematic the broadcast left on air. */
  private leaveBroadcast(): void {
    this.els.letterbox.classList.remove('on');
    this.els.shot.classList.remove('on');
    this.shotLabel = '';
    this.setFov(48);
  }

  private cycleCam(): void {
    this.camMode = CAM_MODES[(CAM_MODES.indexOf(this.camMode) + 1) % CAM_MODES.length];
    this.els.camBtn.textContent = `🎥 ${CAM_LABEL[this.camMode]}`;
    if (this.camMode !== 'director') {
      this.els.letterbox.classList.remove('on');
      this.els.shot.classList.remove('on');
      this.setFov(48);
    }
    ui.click();
  }

  /** Not aiming yet (no mouse capture): a small chip, the match goes on regardless. */
  private showPlayGate(failed: boolean): void {
    this.els.gate?.remove();
    const gate = h('div.aim-chip', null,
      h('div', null, failed ? '🖱️ Mouse capture blocked: click the field to try again' : '🖱️ Click anywhere to aim · Esc to pause'),
      // First match: the controls stay up until the mouse is taken.
      this.opts.showControls ? h('div.aim-controls', null, controlsCard()) : null);
    this.els.gate = gate;
    this.hud.append(gate);
  }

  private lockChanged(): void {
    if (this.humanSeat === undefined || this.disposed) return;
    if (this.engine.input.pointerLocked) {
      this.els.gate?.remove();
      delete this.els.gate;
      this.engine.input.resetLock();
    } else if (!this.concluded && this.started) {
      if (this.opts.net) this.showPlayGate(false);
      else this.openPause();
    }
  }

  /** `synced`: online, the match already gave the seat to the AI on an agreed frame. Only the view changes here. */
  private handToAi(synced = false): void {
    if (!synced) this.match.releaseHuman();
    this.els.gate?.remove();
    this.humanSeat = undefined;
    this.started = true;
    this.paused = false;
    this.els.cross?.remove(); this.els.tray?.remove(); this.els.you?.remove(); this.els.saveChip?.remove(); this.els.clutchCue?.remove();
    this.engine.camera.camera.fov = 48;
    this.engine.camera.camera.updateProjectionMatrix();
    this.buildRows();
    this.buildControls();
    if (document.pointerLockElement) document.exitPointerLock();
    if (!synced) toast('The AI takes the controls. Sit back and coach.', 'info', '🤖');
  }

  /** The player takes over `seat`, from the stands or from another bender. */
  private takeSeat(seat: number): void {
    const had = this.humanSeat !== undefined;
    this.match.takeSeat(seat);
    this.humanSeat = seat;
    this.speed = 1;
    this.aimOnRespawn = true;
    if (had) this.buildTray(); else this.buildPlayerHud(this.hud);
    this.leaveBroadcast();
    this.engine.camera.reset();
    this.setFov(62);
    this.buildRows();
    this.buildControls();
  }

  /** Set when a new seat is taken: point the player's aim at the foe once the next round lines up. */
  private aimOnRespawn = false;

  /**
   * 2–2: the coach picks who goes into the ring, and whether to fight it
   * themself or leave it to the AI. Closing it lets the AI pick, as before.
   */
  private openDuelPick(): void {
    if (this.concluded || this.disposed) return;
    this.closeModal?.();
    this.pauseSim();
    const mine = this.opts.mine;
    const team = this.opts.teams[mine];
    const send = (seat: number | null, play: boolean) => {
      const picks = this.world.round.deciderPick ?? [null, null];
      picks[mine] = seat;
      this.world.round.deciderPick = picks;
      if (seat !== null && play) this.takeSeat(seat);
      else if (seat !== null && this.humanSeat !== undefined) this.handToAi();
      ui.good();
      this.closeModal?.();
    };
    const seats = this.world.fighters.map((f, i) => ({ f, i })).filter(({ f }) => (f.team ?? 0) === mine);
    const body = h('div', null,
      h('h2', null, '⚔️ Final Round'),
      h('p.lead', null, '2 – 2. The centre circle rises into a platform: one bender from each side, and whoever falls off it loses. Who do you send in?'),
      h('div.stack.duel-pick', { style: 'gap:8px' }, ...seats.map(({ f, i }) => {
        const b = this.match.benders[i];
        return h('div.mini-bender', null,
          h('span', { html: portrait(b, team.colors, { size: 44 }) }),
          h('div', { style: 'min-width:0;flex:1' }, h('div.mn', null, `${short(b)}${i === this.humanSeat ? ' (you)' : ''}`), h('div.ms', null, `${ELEMENT_ICON[f.element]} ${f.element} · OVR ${benderOvr(b)}`)),
          h('div.row', { style: 'gap:6px;flex-wrap:nowrap' },
            h('button.btn.small.primary', { onclick: () => send(i, true) }, '🎮 I fight'),
            h('button.btn.small', { onclick: () => send(i, false) }, '🤖 AI fights')));
      })),
      h('div.modal-actions', null, h('button.btn.ghost', { onclick: () => send(null, false) }, 'Let the coach decide')),
    );
    this.closeModal = modal(body, { wide: true, onClose: () => { this.closeModal = null; if (!this.concluded) this.resume(); } });
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private pauseSim(): void {
    this.paused = true;
    this.world.fighters.forEach(clearActions);
    this.engine.sfx.jetStop();
  }

  private openPause(): void {
    if (this.closeModal || this.concluded) return;
    if (this.opts.net) { if (this.humanSeat !== undefined) this.showPlayGate(false); return; }
    this.pauseSim();
    if (document.pointerLockElement) document.exitPointerLock();
    const body = h('div', null,
      h('h2', null, 'Paused'),
      h('p.lead', null, `${this.opts.teams[0].name} ${this.world.round.teamWins?.[0] ?? 0} – ${this.world.round.teamWins?.[1] ?? 0} ${this.opts.teams[1].name}`),
      h('div.choices', null,
        this.choice('▶️', 'Resume', this.humanSeat !== undefined ? 'Back into the fight' : 'Keep watching', () => this.resume()),
        this.match.timeoutsLeft[this.opts.mine] > 0 && !this.opts.locks?.timeout ? this.choice('⏱️', 'Call a timeout', 'Pep talk + tactics change', () => { this.closeModal?.(); this.closeModal = null; this.openTimeout(); }) : null,
        this.humanSeat !== undefined ? this.choice('🤖', 'Let the AI play', 'Hand your bender back to the coach', () => { this.closeModal?.(); this.closeModal = null; this.handToAi(); }) : null,
        this.choice('⏭️', 'Sim to the end', 'Skip straight to the result', () => { this.closeModal?.(); this.closeModal = null; this.skip(); }),
      ),
      this.humanSeat !== undefined ? h('details.pause-controls', null, h('summary', null, '🎮 Controls'), controlsCard()) : null,
      h('button.btn.small.ghost', { style: 'margin-top:10px', onclick: () => explain('rounds') }, '❓ How a match is won'),
    );
    this.closeModal = modal(body, { onClose: () => { this.closeModal = null; if (!this.concluded) this.resume(); } });
  }

  private resume(): void {
    this.closeModal?.();
    this.closeModal = null;
    if (this.humanSeat !== undefined && !this.engine.input.pointerLocked) { this.engine.input.requestLock(); this.showPlayGate(false); }
    this.paused = false;
  }

  private choice(icon: string, name: string, desc: string, onclick: () => void): HTMLElement {
    return h('button.choice', { onclick: () => { ui.click(); onclick(); } }, h('span.ci', null, icon), h('span.cn', null, name), h('span.cd', null, desc));
  }

  private openTimeout(): void {
    if (this.closeModal || this.concluded) return;
    const mine = this.opts.mine;
    if (this.match.timeoutsLeft[mine] <= 0) { toast('No timeouts left!', 'bad', '⏱️'); ui.bad(); return; }
    this.pauseSim();
    if (document.pointerLockElement) document.exitPointerLock();
    ui.whistle();
    const team = this.opts.teams[mine];
    const tactics: Tactics = { ...team.tactics };
    let talk: PepTalk = 'fire';
    const aggLabel = h('div.agg-label');
    const setAgg = () => { aggLabel.textContent = tactics.aggression < 30 ? '🐢 Turtle up' : tactics.aggression < 60 ? '⚖️ Balanced' : tactics.aggression < 85 ? '🔥 Aggressive' : '💥 Absolute chaos'; };
    setAgg();
    const talks = h('div.choices');
    const renderTalks = () => talks.replaceChildren(...(Object.keys(PEP_TALKS) as PepTalk[]).map((k) => {
      const t = PEP_TALKS[k];
      const el = h('button.choice', { onclick: () => { talk = k; ui.soft(); renderTalks(); }, style: talk === k ? 'border-color:var(--gold);background:rgba(255,207,74,.1)' : '' },
        h('span.ci', null, t.icon), h('span.cn', null, t.label), h('span.cd', null, t.line));
      return el;
    }));
    renderTalks();
    const targetSeg = h('div.seg');
    const renderTarget = () => targetSeg.replaceChildren(...([['lane', 'Own lane'], ['weakest', 'Weakest'], ['star', 'Their star'], ['focus', `Hunt ${tactics.focusElement}`]] as const).map(([k, l]) =>
      h(`button${tactics.target === k ? '.on' : ''}`, { onclick: () => { tactics.target = k; ui.soft(); renderTarget(); } }, l)));
    renderTarget();
    const enemyEls = [...new Set(this.world.fighters.filter((f) => f.team !== mine).map((f) => f.element))];
    if (!enemyEls.includes(tactics.focusElement)) tactics.focusElement = enemyEls[0];
    const focusSeg = h('div.seg', null, ...enemyEls.map((e) => h(`button${tactics.focusElement === e ? '.on' : ''}`, {
      onclick: (ev: Event) => { tactics.focusElement = e; tactics.target = 'focus'; ui.soft(); (ev.currentTarget as HTMLElement).parentElement!.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === ev.currentTarget)); renderTarget(); },
    }, `${ELEMENT_ICON[e]} ${e}`)));
    const slider = h('input', { type: 'range', min: 0, max: 100, value: tactics.aggression }) as HTMLInputElement;
    slider.addEventListener('input', () => { tactics.aggression = Number(slider.value); setAgg(); });
    const body = h('div.timeout-grid', null,
      h('div', null, h('h2', null, '⏱️ Timeout!'), h('p.lead', null, `Huddle up. ${this.match.timeoutsLeft[mine]} left this match.`)),
      h('div', null, h('div.field', null, h('label', null, 'Pep talk')), talks),
      h('div.field', null, h('label', null, 'Aggression'), slider, aggLabel),
      h('div.field', null, h('label', null, 'Targeting'), targetSeg),
      h('div.field', null, h('label', null, 'Focus element'), focusSeg),
      h('div.modal-actions', null,
        h('button.btn.ghost', { onclick: () => { this.closeModal?.(); } }, 'Cancel'),
        h('button.btn.primary', { onclick: () => {
          const line = this.match.timeout(mine, tactics, talk);
          if (line) announcer.say(['timeout', this.teamVo(mine)], 2);
          if (line) toast(line, talk === 'joke' ? 'info' : 'good', PEP_TALKS[talk].icon);
          ui.good();
          this.buildControls();
          this.closeModal?.();
        } }, 'Break the huddle!'),
      ),
    );
    this.closeModal = modal(body, { onClose: () => { this.closeModal = null; this.resume(); } });
  }

  private openSub(): void {
    if (this.closeModal || this.concluded) return;
    if (!this.match.canSubstitute) { toast('Subs are only allowed between rounds.', 'info', '🔁'); ui.bad(); return; }
    const bench = this.opts.bench.filter((b) => !this.match.benders.includes(b));
    if (!bench.length) { toast('Nobody on the bench! Sign more benders.', 'bad', '🪑'); ui.bad(); return; }
    this.pauseSim();
    if (document.pointerLockElement) document.exitPointerLock();
    let outSeat = -1;
    const seats = this.world.fighters.map((f, i) => ({ f, i })).filter(({ f, i }) => f.team === this.opts.mine && i !== this.humanSeat);
    const team = this.opts.teams[this.opts.mine];
    const mini = (b: Bender, onclick: () => void, on: boolean) => h(`div.mini-bender${on ? '.on' : ''}`, { onclick, style: on ? 'border-color:var(--gold);background:rgba(255,207,74,.12)' : '' },
      h('span', { html: portrait(b, team.colors, { size: 44 }) }),
      h('div', { style: 'min-width:0' }, h('div.mn', null, short(b)), h('div.ms', null, `${ELEMENT_ICON[b.element]} ${b.element} · fatigue ${Math.round(b.fatigue)}`)),
      h('div.mo', null, String(benderOvr(b))));
    const outList = h('div.stack', { style: 'gap:8px' });
    const inList = h('div.stack', { style: 'gap:8px' });
    const render = () => {
      outList.replaceChildren(...seats.map(({ i }) => mini(this.match.benders[i], () => { outSeat = i; ui.soft(); render(); }, outSeat === i)));
      inList.replaceChildren(...bench.map((b) => mini(b, () => {
        if (outSeat < 0) { toast('Pick who comes off first.', 'info'); return; }
        if (this.match.substitute(outSeat, b)) {
          const old = this.views[outSeat];
          this.engine.stage.shakeRoot.remove(old.group);
          old.dispose();
          const f = this.world.fighters[outSeat];
          this.views[outSeat] = this.makeView(outSeat, f);
          this.views[outSeat].snapTo(f.pos.x, f.pos.z);
          this.previous[outSeat] = { x: f.pos.x, z: f.pos.z };
          this.buildRows();
          ui.good();
          announcer.say(['sub', this.teamVo(this.opts.mine)], 2);
          toast(`${short(b)} is coming in!`, 'good', '🔁');
          this.closeModal?.();
        }
      }, false)));
    };
    render();
    const body = h('div', null,
      h('h2', null, '🔁 Substitution'), h('p.lead', null, 'Fresh legs can turn a match. Pick who comes off, then who goes on.'),
      h('div.grid.g2', null, h('div', null, h('div.field', null, h('label', null, 'Coming off')), outList), h('div', null, h('div.field', null, h('label', null, 'Going on')), inList)),
    );
    this.closeModal = modal(body, { wide: true, onClose: () => { this.closeModal = null; this.resume(); } });
  }

  private skip(): void {
    if (this.concluded) return;
    if (this.humanSeat !== undefined) this.match.releaseHuman();
    this.match.simulate();
    this.world.fighters.forEach((f, i) => { this.previous[i] = { x: f.pos.x, z: f.pos.z }; this.views[i].snapTo(f.pos.x, f.pos.z); });
    this.paused = false;
    this.started = true;
  }

  // ------------------------------------------------------------ frame --

  /** The local human's command for the next tick, or undefined when nobody local is playing. */
  private sampleHuman(): InputCommand | undefined {
    const human = this.humanSeat;
    if (human === undefined) return undefined;
    const w = this.world;
    const me = w.fighters[human];
    // The match runs on without the mouse: stand still, facing where you were.
    if (!this.engine.input.pointerLocked) return { ...emptyCommand(), aimYaw: me.yaw };
    const foe = nearestEnemy(w, me);
    if (foe) this.engine.input.trackOpponent(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z, TICK_DT);
    const cmd = this.engine.input.sample();
    this.rigYaw = cmd.aimYaw;
    if (foe) cmd.aimYaw = this.rigYaw + aimConvergence(Math.hypot(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z));
    return cmd;
  }

  /** Online: what the host agreed for this tick — dropped players, team calls, then everyone's commands. */
  private applyFrame(f: NetFrame): void {
    for (const seat of f.drops) {
      this.match.dropToBot(seat);
      // Replaying the match after a rejoin: our own old drop is history, and so are everyone else's.
      if (this.catchingUp) continue;
      if (seat === this.humanSeat) {
        // We went quiet too long (tab hidden, connection hiccup): our bender is the AI's now, and we watch.
        this.handToAi(true);
        toast('You were away too long. The AI took over your bender. You can keep watching.', 'bad', '📡');
      } else toast(`${short(this.match.benders[seat])} lost connection. The AI takes over.`, 'bad', '📡');
    }
    for (const seat of f.back ?? []) {
      this.match.restoreHuman(seat);
      if (seat === this.opts.net?.seat) { if (this.humanSeat === undefined) this.resumeSeat(seat); }
      else if (!this.catchingUp) toast(`${short(this.match.benders[seat])} is back!`, 'good', '📡');
    }
    for (const c of f.calls) {
      const team = this.world.fighters[c.seat].team ?? 0;
      const line = this.match.call(team, c.order);
      if (team === this.opts.mine && !this.catchingUp) toast(`${short(this.match.benders[c.seat])}: ${line}`, 'info', '📣');
    }
    this.lastInputs = f.inputs;
    this.match.tickWith(f.inputs);
    this.netTick += 1;
    if (this.match.done) this.confirmedDone = true;
    if (this.netTick % 120 === 0) this.opts.net?.hash(this.netTick, worldHash(this.world));
  }

  /** Online: the AI had our bender (we were away); the host has handed it back. */
  private resumeSeat(seat: number): void {
    this.humanSeat = seat;
    this.aimOnRespawn = true;
    this.buildPlayerHud(this.hud);
    this.leaveBroadcast();
    this.engine.camera.reset();
    this.setFov(62);
    this.buildRows();
    this.buildControls();
    if (!this.engine.input.pointerLocked) this.showPlayGate(false);
    toast('You are back in control of your bender!', 'good', '📡');
  }

  /**
   * Online and far behind (just rejoined, or back from a background tab): run
   * the backlog off silently, a slice per frame so the page stays responsive.
   */
  private catchUp(net: Room): void {
    const w = this.world;
    const until = performance.now() + 30;
    this.catchingUp = true;
    while (net.behind(this.netTick) > 6 && performance.now() < until && !this.match.done) {
      const f = net.take(this.netTick);
      if (!f) break;
      this.applyFrame(f);
    }
    this.catchingUp = false;
    w.fighters.forEach((f, i) => { this.previous[i] = { x: f.pos.x, z: f.pos.z }; this.views[i].snapTo(f.pos.x, f.pos.z); });
    const left = net.behind(this.netTick);
    if (left > 60) {
      if (!this.els.netCatch) { this.els.netCatch = h('div.net-wait'); this.hud.append(this.els.netCatch); }
      this.els.netCatch.textContent = `📡 Catching up… ${left} frames to go`;
    } else { this.els.netCatch?.remove(); delete this.els.netCatch; }
  }

  /** Online: the inputs to predict tick `t` with: our own as sent, everyone else's as last heard. */
  private guess(t: number): (InputCommand | null)[] {
    const net = this.opts.net!;
    const me = net.seat;
    return this.match.bots.map((bot, i) => (bot ? null : i === me ? this.ownInputs.get(t) ?? emptyCommand() : net.peek(t, i) ?? this.lastInputs[i] ?? null));
  }

  /** Online: drop the prediction and stand on the agreed state again. */
  private unpredict(): void {
    if (this.predTick > this.netTick && this.netSnap) restore(this.match, this.netSnap);
    this.predTick = this.netTick;
    this.netSnap = null;
    this.ownInputs.clear();
  }

  /**
   * Online: fold in the agreed frames that have arrived. The ticks we had
   * predicted are rewound and replayed with the real inputs, then the rest of
   * the prediction is rebuilt on top. All silent: the screen showed them already.
   */
  private confirm(net: Room): void {
    if (this.predTick <= this.netTick) return;
    let f = net.take(this.netTick);
    if (!f) return;
    restore(this.match, this.netSnap!);
    while (f) {
      this.applyFrame(f);
      this.ownInputs.delete(this.netTick - 1);
      if (this.netTick >= this.predTick || this.match.done) break;
      f = net.take(this.netTick);
    }
    if (this.netTick >= this.predTick || this.match.done) { this.predTick = this.netTick; this.netSnap = null; this.ownInputs.clear(); return; }
    this.netSnap = capture(this.match);
    for (let t = this.netTick; t < this.predTick && !this.match.done; t++) this.match.tickWith(this.guess(t));
  }

  /** Online: one tick forward on the screen, agreed if the frame is already here, predicted if not. */
  private netStep(net: Room): void {
    const cmd = this.sampleHuman() ?? emptyCommand();
    net.submit(this.predTick, cmd, this.netCall);
    this.netCall = undefined;
    const f = this.predTick === this.netTick ? net.take(this.netTick) : undefined;
    if (f) { this.applyFrame(f); this.predTick = this.netTick; return; }
    if (this.predTick === this.netTick) this.netSnap = capture(this.match);
    this.ownInputs.set(this.predTick, cmd);
    this.match.tickWith(this.guess(this.predTick));
    this.predTick += 1;
  }

  /** Online: a "waiting for players" chip once the host's frames have been late for a moment. */
  private showWaiting(waiting: boolean): void {
    const now = performance.now();
    if (!waiting) { this.netWaitSince = 0; this.els.netWait?.remove(); delete this.els.netWait; return; }
    if (!this.netWaitSince) this.netWaitSince = now;
    if (now - this.netWaitSince > 600 && !this.els.netWait) {
      this.els.netWait = h('div.net-wait', null, '📡 Waiting for players…');
      this.hud.append(this.els.netWait);
    }
  }

  frame(dt: number, elapsed: number): void {
    if (this.disposed) return;
    const w = this.world;
    const engine = this.engine;
    const human = this.humanSeat;
    const net = this.opts.net;
    // Undo last frame's platform lift so the camera rigs smooth from where they left it.
    engine.camera.camera.position.y -= this.camLift;
    this.camLift = 0;
    if (this.replay && elapsed >= this.replay.at) { this.playReplay(dt, elapsed); return; }
    // Knocked out for the round: the broadcast cameras take over until the next round starts.
    const spectating = human !== undefined && w.fighters[human].state === 'down';
    if (spectating !== this.spectating) { this.spectating = spectating; document.getElementById('hud')?.classList.toggle('spectating', spectating); if (spectating) this.banner('SPECTATING', 'bad', 'You are out. Back in next round.'); else this.leaveBroadcast(); }
    if (elapsed < this.holdUntil) this.accumulator = 0;
    else if (!this.paused && this.started) {
      const scale = elapsed < this.slowUntil ? Math.min(this.slowScale, this.speed) : this.speed;
      // Online and far behind the host (a rejoin, a background tab): run the backlog off silently.
      if (net && net.behind(this.netTick) > 60) { this.unpredict(); this.catchUp(net); this.predTick = this.netTick; }
      if (net) {
        // A late command rewrote the recent past: ease players onto the corrected path instead of snapping.
        const before = w.fighters.map((f) => ({ x: f.pos.x, z: f.pos.z }));
        this.confirm(net);
        w.fighters.forEach((f, i) => {
          const d = (this.drift[i] ??= { x: 0, z: 0 });
          const dx = before[i].x - f.pos.x, dz = before[i].z - f.pos.z;
          if (Math.hypot(d.x + dx, d.z + dz) < 3) { d.x += dx; d.z += dz; } else { d.x = 0; d.z = 0; }
        });
      }
      // A guest runs its screen just far enough ahead that its commands reach the host in time:
      // a touch faster when it trails that mark, a touch slower when it gets too far out.
      const pace = net && !net.isHost ? Math.min(1.3, Math.max(0.8, 1 + (net.newest + net.ahead - this.predTick) * 0.04)) : 1;
      this.accumulator += dt * scale * pace;
      let steps = 0;
      let waiting = false;
      while (this.accumulator >= TICK_DT && steps < 6 * Math.max(1, this.speed)) {
        if (net && this.match.done) { this.accumulator = 0; break; }
        if (net && this.predTick - this.netTick >= MAX_PRED) { waiting = true; this.accumulator = Math.min(this.accumulator, TICK_DT); break; }
        w.fighters.forEach((f, i) => { this.previous[i].x = f.pos.x; this.previous[i].z = f.pos.z; });
        if (net) this.netStep(net);
        else { this.match.tick(this.sampleHuman()); this.record(); }
        engine.vfx.consume(w, w.events, (id) => {
          // Effects are lifted with the platform as a whole; hand back deck height.
          const p = this.views[id].emissionPoint(w, w.fighters[id]);
          p.y -= this.views[id].group.position.y;
          return p;
        });
        engine.impact.consume(w, w.events, engine.toScreen);
        this.present(w.events, elapsed);
        this.accumulator -= TICK_DT;
        steps += 1;
        if (this.match.done || elapsed < this.holdUntil) break;
      }
      if (net) this.showWaiting(waiting);
      this.lookAhead(elapsed);
    }

    if ((net ? this.confirmedDone : this.match.done) && !this.concluded && !this.replay) {
      this.concluded = true;
      setTimeout(() => this.finish(), 2600);
    }

    const alpha = this.paused ? 0 : Math.min(this.accumulator / TICK_DT, 1);
    const ease = Math.exp(-dt / 0.1);
    w.fighters.forEach((f, i) => {
      const d = this.drift[i] ?? { x: 0, z: 0 };
      d.x *= ease; d.z *= ease;
      const x = this.previous[i].x + (f.pos.x - this.previous[i].x) * alpha + d.x;
      const z = this.previous[i].z + (f.pos.z - this.previous[i].z) * alpha + d.z;
      // Benched for an element clash: off the deck entirely, not lying on it.
      this.views[i].group.visible = !f.benched;
      this.views[i].sync(w, f, x, z, dt, elapsed, this.paused || w.hitstop > 0 ? 0 : alpha);
      if (i === human && !spectating && !this.preshowEl) engine.camera.update(f, x, z, this.rigYaw, dt, elapsed);
    });
    if (this.preshowEl) this.preshowCamera(dt, elapsed);
    else if (human === undefined || spectating) this.broadcast(dt, elapsed);
    // Knockdowns and the fall itself stay in POV; once the rider has been down a while (out, or underwater) the broadcast keeps the shot.
    if (this.pov && !this.preshowEl) {
      if (w.fighters[this.pov.seat].state !== 'down') this.povDownFor = 0;
      else this.povDownFor += dt;
      if (this.povDownFor < 1.6) this.povCamera(dt, elapsed);
    }

    // The decider platform raises everything on it: the benders, their effects,
    // and the camera. Someone knocked off it drops back below its top.
    const lift = this.duelRing?.lift ?? 0;
    w.fighters.forEach((f, i) => {
      this.views[i].group.position.y = f.falling ? lift * Math.max(0, 1 + f.y / 2.5) : lift;
    });
    engine.vfx.group.position.y = lift;
    // POV takes its eye point from the lifted head already.
    if (!this.pov) { engine.camera.camera.position.y += lift; this.camLift = lift; }

    const jetting = w.fighters.some((f) => f.state === 'channel' && activeAbilityOf(f, f.activeAbility)?.kind === 'channel');
    if (!this.paused && jetting) engine.sfx.jetStart();
    else engine.sfx.jetStop();

    engine.vfx.update(w, dt, elapsed);
    if (this.duelRing) {
      this.duelRing.update(this.paused ? 0 : dt);
      if (this.duelRing.gone) { this.duelRing.dispose(); this.duelRing = null; }
    }
    this.updateHud();
  }

  /** The TV camera: frames the action from the side, or one of the alternates. */
  private broadcast(dt: number, elapsed: number): void {
    const w = this.world;
    const up = w.fighters.filter((f) => f.state !== 'down');
    const list = up.length ? up : w.fighters;
    let cx = 0; let cz = 0;
    for (const f of list) { cx += f.pos.x; cz += f.pos.z; }
    cx /= list.length; cz /= list.length;
    const aspect = window.innerWidth / window.innerHeight;
    const pull = Math.max(1, 1.25 / aspect);
    const mineSide = this.opts.mine === 0 ? -1 : 1;
    if (this.camMode === 'director') {
      const shot = this.director.frame(dt, elapsed);
      this.camPos.copy(shot.pos);
      this.camLook.copy(shot.look);
      this.setFov(shot.fov);
      this.els.letterbox.classList.toggle('on', shot.cinematic);
      if (shot.label !== this.shotLabel) {
        this.shotLabel = shot.label;
        this.els.shot.textContent = `🎥 ${shot.label}`;
        this.els.shot.classList.remove('on'); void this.els.shot.offsetWidth; this.els.shot.classList.add('on');
      }
      this.applyCamera(elapsed, dt);
      return;
    }
    const desired = new THREE.Vector3();
    const look = new THREE.Vector3();
    switch (this.camMode) {
      case 'broadcast':
        desired.set(-(ARENA.halfWidth + 6.5), 12 * Math.min(pull, 2), cz * 0.55);
        look.set(cx * 0.25, 0.8, cz * 0.8);
        break;
      case 'high':
        desired.set(cx * 0.2, 24 * Math.min(pull, 1.6), mineSide * (ARENA.halfLength + 12) * Math.min(pull, 1.5));
        look.set(cx * 0.3, 0, cz * 0.4 - mineSide * 3);
        break;
      case 'action': {
        const f = w.fighters[this.actionFocus] ?? w.fighters[0];
        const side = (f.team ?? 0) === 0 ? -1 : 1;
        desired.set(f.pos.x + 9 * Math.sign(f.pos.x || 1), 6.5, f.pos.z + side * 10);
        look.set(f.pos.x * 0.6, 1.4, f.pos.z * 0.4);
        break;
      }
      case 'orbit': {
        const a = elapsed * 0.12;
        desired.set(Math.cos(a) * (ARENA.halfWidth + 10) * pull, 12, Math.sin(a) * (ARENA.halfLength + 10));
        look.set(cx * 0.4, 1, cz * 0.4);
        break;
      }
    }
    this.setFov(this.camMode === 'broadcast' ? Math.min(75, 52 * pull) : 48);
    const t = 1 - Math.exp(-2.6 * dt);
    this.camPos.lerp(desired, t);
    this.camLook.lerp(look, 1 - Math.exp(-4 * dt));
    this.applyCamera(elapsed, dt);
  }

  private setFov(fov: number): void {
    const cam = this.engine.camera.camera;
    if (Math.abs(cam.fov - fov) < 0.01) return;
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }

  /**
   * The pre-match show's camera: a new angle on the arena for every card. The
   * opener sweeps down from the rafters, the talk cards drift past the crowd
   * and along the deck, and the matchup card cuts between each lane's pair.
   */
  private preshowCamera(dt: number, elapsed: number): void {
    const s = this.preshowShot;
    let snap = false;
    if (s.at < 0) { s.at = elapsed; snap = true; }
    const t = elapsed - s.at;
    const H = ARENA.halfLength; const W = ARENA.halfWidth;
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    // Pull back for a tall screen, but never so far the fog swallows the deck.
    const pull = Math.min(1.45, Math.max(1, 1.25 / aspect));
    const P = this.tmp.set(0, 0, 0); const L = new THREE.Vector3();
    let fov = 46;
    if (s.kind === 'pairs') {
      // One lane every 1.8s: low, side-on, both benders in frame across the line.
      const lane = Math.floor(t / 1.8) % 3;
      if (lane !== s.lane) { s.lane = lane; snap = true; }
      const a = this.world.fighters[lane]; const b = this.world.fighters[3 + lane];
      const mx = (a.pos.x + b.pos.x) / 2; const mz = (a.pos.z + b.pos.z) / 2;
      const u = (t % 1.8) / 1.8;
      const side = lane === 1 ? -1 : 1;
      P.set(mx + side * (9 - u * 1.5) * pull, 1.6 + u * 0.4, mz + (u - 0.5) * 2);
      L.set(mx, 1.3, mz);
      fov = 40;
    } else {
      const shot = s.card === 0 ? 'crane' : ['dolly', 'endline', 'orbit', 'crowd'][(s.card - 1) % 4];
      if (shot === 'crane') {
        // From high over one end, sweeping down to deck level.
        const u = Math.min(1, t / 7); const e = 1 - (1 - u) * (1 - u);
        const a = 0.9 + e * 1.2;
        const r = (H + 16 - e * 6) * pull;
        P.set(Math.cos(a) * r, 30 - e * 22, Math.sin(a) * r);
        L.set(0, 0.5, 0);
        fov = aspect < 1 ? 62 : 48;
      } else if (shot === 'dolly') {
        // Tracking along the side rail at knee height, the deck sliding by.
        P.set((W + 2.5) * (s.card % 2 ? 1 : -1), 1.4, -H * 0.8 + t * 2.2);
        L.set(0, 1.2, -H * 0.4 + t * 2.2);
        fov = 52;
      } else if (shot === 'endline') {
        // Behind one bench, pushing in toward the centre line.
        const end = s.card % 2 ? -1 : 1;
        P.set(Math.sin(t * 0.2) * 3, 5 - t * 0.25, end * (H + 10 - t * 1.1) * Math.min(pull, 1.4));
        L.set(0, 1, -end * 2);
        fov = 44;
      } else if (shot === 'orbit') {
        // A slow high orbit over the whole deck.
        const a = t * 0.12 + s.card;
        P.set(Math.cos(a) * (W + 12) * pull, 18, Math.sin(a) * (H + 10) * pull);
        L.set(0, 0, 0);
        fov = aspect < 1 ? 62 : 46;
      } else {
        // Low from the deck toward the stands: the crowd behind the benders.
        const a = t * 0.08 + s.card * 1.7;
        P.set(Math.cos(a) * 4, 0.9, Math.sin(a) * 4);
        L.set(Math.cos(a) * (W + 10), 4.5, Math.sin(a) * (H + 10));
        fov = 58;
      }
    }
    if (snap) { this.camPos.copy(P); this.camLook.copy(L); }
    else {
      this.camPos.lerp(P, 1 - Math.exp(-4 * dt));
      this.camLook.lerp(L, 1 - Math.exp(-5 * dt));
    }
    this.setFov(fov);
    this.applyCamera(elapsed, dt);
  }

  private applyCamera(elapsed: number, dt: number): void {
    const cam = this.engine.camera.camera;
    cam.position.copy(this.camPos);
    if (this.shake > 0.001) {
      const s = this.shake;
      cam.position.x += Math.sin(elapsed * 61) * s;
      cam.position.y += Math.sin(elapsed * 47 + 1) * s * 0.7;
      cam.position.z += Math.cos(elapsed * 53) * s;
      this.shake *= Math.exp(-8 * dt);
    }
    cam.lookAt(this.camLook);
  }

  private snapCamera(): void {
    const aspect = window.innerWidth / window.innerHeight;
    const pull = Math.max(1, 1.25 / aspect);
    if (this.camMode === 'high') this.camPos.set(0, 24 * Math.min(pull, 1.6), (this.opts.mine === 0 ? -1 : 1) * (ARENA.halfLength + 12) * Math.min(pull, 1.5));
    else this.camPos.set((ARENA.halfWidth + 14) * pull, 15, 0);
    this.camLook.set(0, 0.8, 0);
  }

  /**
   * Dead air in a tight round: when the voice has been quiet a while, both
   * sides have the same number standing and similar health, fill it.
   */
  private closeBattleFiller(): void {
    const now = performance.now() / 1000;
    if (now - this.lastFiller < 10 || announcer.idleFor() < 4.5) return;
    const side = (t: number) => this.world.fighters.filter((f) => (f.team ?? 0) === t && f.state !== 'down');
    const a = side(0); const b = side(1);
    if (!a.length || a.length !== b.length) return;
    const hp = (fs: typeof a) => fs.reduce((s, f) => s + f.hp, 0) / (fs.length * FIGHTER.maxHp);
    if (Math.abs(hp(a) - hp(b)) > 0.18) return;
    this.lastFiller = now;
    announcer.say([this.oneOf('close1', 'close2', 'close3', 'close4', 'close5', 'close6')], 1);
  }

  private updateHud(): void {
    const w = this.world;
    const r = w.round;
    const secs = Math.max(0, Math.ceil(r.clock / TICK_RATE));
    const ot = !!r.overtime && r.phase === 'fight';
    this.els.clock.textContent = ot ? `OT ${secs}` : r.phase === 'fight' || r.phase === 'roundOver' ? String(secs) : r.phase === 'matchOver' ? 'FT' : '—';
    this.els.clock.classList.toggle('low', r.phase === 'fight' && secs <= 10 && !ot);
    this.els.clock.classList.toggle('ot', ot);
    if (!ot) this.hud.classList.remove('overtime');
    if (r.phase === 'fight' && secs === 10 && this.calledTen !== r.number) { this.calledTen = r.number; announcer.say(['ten'], 2); }
    if (r.phase === 'fight' && secs > 12 && !this.paused) this.closeBattleFiller();
    this.els.round.textContent = r.phase === 'matchOver' ? 'FULL TIME' : ot ? 'SUDDEN DEATH' : this.hud.classList.contains('final-round') ? 'FINAL ROUND' : `ROUND ${r.number}${r.modifier ? ` · ${MODIFIERS[r.modifier].name.toUpperCase()}` : ''}`;
    const wins = r.teamWins ?? [0, 0];
    const pip = (n: number) => [0, 1, 2].map((k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('');
    const p0 = pip(wins[0]); const p1 = pip(wins[1]);
    if (this.els.w0.innerHTML !== p0) this.els.w0.innerHTML = p0;
    if (this.els.w1.innerHTML !== p1) this.els.w1.innerHTML = p1;
    this.els.t0.style.width = `${(territory(w, 0) / 9) * 100}%`;
    this.els.t1.style.width = `${(territory(w, 1) / 9) * 100}%`;

    w.fighters.forEach((f, i) => {
      const row = this.rows[i];
      if (!row) return;
      const hp = Math.max(0, f.hp / FIGHTER.maxHp);
      const hb = row.querySelector<HTMLElement>('.hb i')!;
      hb.style.transform = `scaleX(${hp})`;
      hb.classList.toggle('low', hp < 0.3);
      // Smash rules: damage % climbs as health drops, and higher damage means longer flights.
      const dmg = row.querySelector<HTMLElement>('.pct')!;
      const pct = `${Math.round((1 - hp) * 100)}%`;
      if (dmg.textContent !== pct) {
        dmg.textContent = pct;
        dmg.style.color = `hsl(${Math.round(55 - (1 - hp) * 55)}, 100%, ${Math.round(96 - (1 - hp) * 34)}%)`;
        dmg.classList.remove('pop'); void dmg.offsetWidth; dmg.classList.add('pop');
      }
      row.querySelector<HTMLElement>('.cb i')!.style.transform = `scaleX(${Math.max(0, f.chi / (f.chiCap ?? FIGHTER.maxChi))})`;
      const z = row.querySelector<HTMLElement>('.fz')!;
      const zone = f.zone ?? 1;
      const zt = `Z${zone}`;
      if (z.textContent !== zt) { z.textContent = zt; z.className = `fz z${zone}`; }
      row.classList.toggle('down', f.state === 'down');
      row.classList.toggle('bench', !!f.benched);
      const tag = this.tags[i];
      const p = f.state === 'down' ? null : this.project(f.pos.x, 2.75 + f.y, f.pos.z);
      if (!p || i === this.humanSeat) tag.style.display = 'none';
      else { tag.style.display = ''; tag.style.left = `${p.x}px`; tag.style.top = `${p.y}px`; }
    });

    this.refreshCalls();
    const last = this.match.feed[this.match.feed.length - 1];
    if (last !== this.lastFeed) {
      this.lastFeed = last;
      const lines = this.match.feed.slice(feedOpen ? -4 : -2);
      this.els.feedLines.replaceChildren(...lines.map((c, k) => h(`div.${c.tone}${k < lines.length - 1 ? '.old' : ''}`, null, c.text)));
    }

    const canSub = this.match.canSubstitute && this.opts.bench.some((b) => !this.match.benders.includes(b));
    this.els.subBtn.toggleAttribute('disabled', !canSub);
    this.els.toBtn.toggleAttribute('disabled', this.match.timeoutsLeft[this.opts.mine] <= 0 || this.concluded);

    const human = this.humanSeat;
    if (human !== undefined && this.els.tray) {
      const f = w.fighters[human];
      this.els.yh.style.transform = `scaleX(${Math.max(0, f.hp / FIGHTER.maxHp)})`;
      this.els.yc.style.transform = `scaleX(${Math.max(0, f.chi / (f.chiCap ?? FIGHTER.maxChi))})`;
      this.els.yu.style.transform = `scaleX(${Math.max(0, f.ult / FIGHTER.maxUlt)})`;
      this.els.saveChip.classList.toggle('used', !!f.clutchUsed);
      // Over the edge with the save in hand: tell them, loudly, now.
      this.els.clutchCue.classList.toggle('on', f.falling && !f.clutch && !f.clutchUsed && f.state !== 'down' && f.y > SPLASH_DEPTH && w.round.phase === 'fight');
      for (const slot of ABILITY_SLOTS) {
        const el = this.els.tray.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
        if (!el) continue;
        const def = abilityOf(f, slot);
        const cd = el.querySelector<HTMLElement>('.cd')!;
        if (slot === 'ultimate') {
          const charged = f.ult >= FIGHTER.maxUlt;
          cd.style.transform = `scaleY(${charged ? 0 : 1 - f.ult / FIGHTER.maxUlt})`;
          el.classList.toggle('charged', charged);
        } else {
          const left = Math.max(0, (f.cooldowns[def.id] ?? 0) - w.tick);
          cd.style.transform = `scaleY(${def.cooldown > 0 ? Math.min(1, left / ticks(def.cooldown + def.castTime)) : 0})`;
          el.classList.toggle('ready', left === 0);
        }
        el.classList.toggle('starved', f.chi < def.chiCost);
      }
    }
  }

  // ----------------------------------------------------------- events --

  private present(events: SimEvent[], elapsed: number): void {
    const w = this.world;
    const sfx = this.engine.sfx;
    const stage = this.engine.stage;
    const human = this.humanSeat;
    const mine = this.opts.mine;
    this.presentLastStands(elapsed);
    this.presentPraise();
    /** Isotropic shake, plus (heavy hits only) a directional shove of the frame along the hit. */
    const kick = (amount: number, dir?: { x: number; z: number; weight: number }) => {
      if (human !== undefined) this.engine.camera.addShake(amount);
      else this.shake = Math.min(0.3, this.shake + amount * 0.35);
      const len = dir ? Math.hypot(dir.x, dir.z) : 0;
      if (dir && dir.weight >= 0.45 && len > 1e-4) this.engine.camera.addKick(dir.x / len, dir.z / len, IMPACT.cameraKick * dir.weight);
    };
    for (const e of events) {
      switch (e.type) {
        case 'cast':
          if (e.ability === abilityOf(w.fighters[e.fighter], 'ultimate').id) {
            sfx.charge(w.fighters[e.fighter].element);
            stage.cheer(0.6);
            const foe = nearestEnemy(w, w.fighters[e.fighter]);
            this.director.cue('ultimate', e.fighter, foe ? w.fighters.indexOf(foe) : e.fighter, elapsed);
            announcer.say([...this.elVo(e.fighter), 'ult'], 2);
            // The wind-up plays at half speed on the broadcast; the player keeps full control.
            if (this.broadcasting) this.slowMo(elapsed, 1, 0.5);
          }
          break;
        case 'release': {
          const f = w.fighters[e.fighter];
          const def = activeAbilityOf(f, e.ability);
          if (def && def.kind !== 'channel' && def.slot !== 'ultimate') sfx.attack(f.element, def.slot !== 'primary');
          // The release itself: a proper slow-mo beat, shorter when you are the one playing.
          if (def?.slot === 'ultimate') this.slowMo(elapsed, this.broadcasting ? 1.5 : 0.6, this.broadcasting ? 0.22 : 0.45);
          break;
        }
        case 'arc': sfx.attack(w.fighters[e.fighter].element); break;
        case 'hit': {
          sfx.hit(e.damage, e.element);
          kick(0.02 + e.weight * 0.14, { x: w.fighters[e.target].flinchDirX, z: w.fighters[e.target].flinchDirZ, weight: e.weight });
          this.duelRing?.pulse(0.4 + e.weight);
          this.actionFocus = e.target;
          this.director.focus(e.target);
          if (e.weight > 0.72 && human === undefined) this.director.cue('impact', e.target, e.by ?? e.target, elapsed);
          if (e.weight > 0.6) stage.cheer(e.weight * 0.4);
          // Only the monster hits get a call, and as chatter: it never delays a ring-out.
          if (e.weight > 0.75 && this.hypeStar(e.by, 1)) { /* the star got the call */ }
          else if (e.weight > 0.85 && e.by !== undefined && Math.random() < 0.6) {
            const r = Math.random();
            announcer.say(r < 0.45 ? [...this.elVo(e.by), this.oneOf('hit_big', 'hit_big2', 'hit_combo')] : [this.oneOf('ouch', 'oh_my', 'damn', 'wtf', 'unbelievable')], 1);
          }
          const mineHit = e.by === human && human !== undefined;
          this.floater(e.pos.x, e.pos.z, 2, String(Math.round(e.damage)), mineHit ? 'mine' : '', 16 + e.weight * 16);
          if (e.target === human) { this.els.hurt.classList.add('on'); setTimeout(() => this.els.hurt.classList.remove('on'), 120); }
          if (mineHit) {
            this.els.cross?.classList.remove('hit'); void this.els.cross?.offsetWidth; this.els.cross?.classList.add('hit');
            sfx.connect(e.weight);
            if (e.weight > 0.75) this.engine.camera.addPunch(0.26);
          }
          break;
        }
        case 'block':
          sfx.block(); kick(0.02);
          if (Math.random() < 0.12) announcer.say(['block'], 1);
          break;
        case 'deflect': case 'parry':
          sfx.parry(); kick(0.04);
          announcer.say(['parry'], 1);
          this.floater(e.pos.x, e.pos.z, 2.4, 'PARRY!', 'mine', 20);
          break;
        case 'clash': sfx.clash(); kick(0.08); break;
        case 'reflect': sfx.reflect(); break;
        case 'shatter': sfx.shatter(); kick(0.05); break;
        case 'aoe': sfx.quake(e.ultimate); kick(e.ultimate ? 0.4 : 0.15); break;
        case 'vortex': sfx.vortex(e.inward); kick(0.2); break;
        case 'wallUp': sfx.wallUp(); break;
        case 'wallBreak': sfx.wallBreak(); kick(0.1); break;
        case 'freeze': sfx.freeze(); break;
        case 'beam': sfx.beam(); kick(0.3); break;
        case 'stagger': sfx.stagger(); kick(0.1); break;
        case 'land':
          this.views[e.fighter]?.triggerLand(e.speed);
          if (e.speed > 6) sfx.land(e.speed);
          break;
        case 'railHit': if (e.speed > 4) sfx.rail(e.speed); break;
        case 'respawn':
          this.engine.input.resetLock();
          w.fighters.forEach((f, i) => { this.previous[i] = { x: f.pos.x, z: f.pos.z }; this.views[i].snapTo(f.pos.x, f.pos.z); });
          if (this.aimOnRespawn && human !== undefined) {
            const me = w.fighters[human];
            const foe = nearestEnemy(w, me);
            this.rigYaw = foe ? dirToYaw({ x: foe.pos.x - me.pos.x, z: foe.pos.z - me.pos.z }) : me.yaw;
            this.engine.input.setYaw(this.rigYaw);
            this.aimOnRespawn = false;
          }
          break;
        case 'backInIt': {
          // A Last Stand knockout pulled a teammate out of the pool: the numbers are even again.
          const f = w.fighters[e.fighter];
          this.previous[e.fighter] = { x: f.pos.x, z: f.pos.z };
          this.views[e.fighter].snapTo(f.pos.x, f.pos.z);
          const ours = (f.team ?? 0) === mine;
          this.banner('BACK IN IT!', ours ? 'good' : 'bad', `${short(this.match.benders[e.by]).toUpperCase()} drags ${short(this.match.benders[e.fighter]).toUpperCase()} back onto the deck`);
          announcer.say(['back_in_it'], 4);
          stage.cheer(1.4);
          this.engine.sfx.standSurge();
          this.floater(f.pos.x, f.pos.z, 3, 'BACK IN IT', ours ? 'mine' : '', 22);
          break;
        }
        case 'zonePush': {
          const f = w.fighters[e.fighter];
          this.floater(f.pos.x, f.pos.z, 3, `ZONE ${e.zone}`, (f.team ?? 0) !== mine ? 'mine' : '', 18);
          if (e.zone >= 3 && Math.random() < 0.35) announcer.say([...this.elVo(e.fighter), 'push_z3'], 1);
          ui.whoosh();
          break;
        }
        case 'fall': {
          sfx.fall();
          this.callRingOut(e.fighter, elapsed);
          // Called the instant they go over the edge, not a second later at the splash.
          const battered = w.fighters[e.fighter].hp < FIGHTER.maxHp * 0.35;
          const call: Clip[] = battered
            ? [...this.elVo(e.fighter), this.oneOf('sent_flying', 'sent_flying2', 'sent_flying3')]
            : [...this.elVo(e.fighter), this.oneOf('out', 'out', 'out2', 'out3')];
          if (battered && Math.random() < 0.4) call.unshift(this.oneOf('holy', 'oh_my'));
          announcer.say(call, 3);
          break;
        }
        case 'overtime': {
          // The bell, and nobody can split them: sudden death.
          this.banner('SUDDEN DEATH', 'good', 'Next team to take ground wins the round');
          announcer.say([this.oneOf('oh_my', 'holy'), 'close5'], 4);
          stage.cheer(1.5);
          sfx.standSurge();
          kick(0.2);
          this.hud.classList.add('overtime');
          if (!this.opts.net) this.slowMo(elapsed, 0.8, 0.4);
          break;
        }
        case 'clutch': {
          const f = w.fighters[e.fighter];
          const ours = (f.team ?? 0) === mine;
          const who = short(this.match.benders[e.fighter]).toUpperCase();
          if (e.phase === 'start') {
            sfx.elemental(e.element, 1.5);
            if (e.element === 'earth') sfx.quake(false);
            else if (e.element === 'air') sfx.gust();
            else if (e.element === 'fire') sfx.attack('fire', true);
            else sfx.lob();
            kick(0.25);
            this.calledOut.delete(e.fighter);
            this.banner(`${CLUTCH_NAME[e.element] ?? 'EDGE SAVE'}!`.toUpperCase(), ours ? 'good' : 'bad', `${who} refuses to go in the water`);
            announcer.say([...this.elVo(e.fighter), this.oneOf('save', 'save2', 'save3')], 5);
            this.engine.stage.cheer(1.4);
            if (this.broadcasting) this.slowMo(elapsed, 0.9, 0.4);
          } else {
            sfx.land(9);
            kick(0.12);
            this.floater(f.pos.x, f.pos.z, 3, 'SAVED!', ours ? '' : 'mine', 24);
          }
          break;
        }
        case 'ringOut': {
          sfx.ringOut();
          sfx.crowd('roar', 1.3);
          stage.cheer(1.8);
          {
            // The splash: now say what it means. The numbers, from the side that is short.
            const alive = (t: number) => w.fighters.filter((f) => (f.team ?? 0) === t && f.state !== 'down' && !f.falling).length;
            const team = w.fighters[e.fighter].team ?? 0;
            const a = alive(team), b = alive(1 - team);
            const [lo, hi] = a <= b ? [a, b] : [b, a];
            if (lo > 0) {
              const call: Clip[] = [`sit_${lo}v${hi}`];
              const last = human !== undefined && w.fighters[human].state !== 'down' && alive(w.fighters[human].team ?? 0) === 1;
              if (last && lo === 1) call.push('all_on_you');
              else if ((this.opts.tier ?? 0) === 0 && Math.random() < 0.15) call.push('cabbage');
              announcer.say(call, 4);
            }
          }
          const b = this.match.benders[e.fighter];
          const theirs = (w.fighters[e.fighter].team ?? 0) !== mine;
          this.banner(`${short(b).toUpperCase()} IS OUT!`, theirs ? 'good' : 'bad');
          kick(0.3);
          break;
        }
        case 'roundStart':
          sfx.roundStart();
          this.tape.length = 0;
          for (const v of this.views) v.celebrate('');
          if (e.number === 1) { this.starSeat = this.findStar(); if (this.starSeat >= 0) setTimeout(() => { if (!this.disposed) announcer.say(['star_watch', ...this.elVo(this.starSeat)], 1); }, 4500); }
          this.calledOut.clear();
          if (e.clash || e.duel) {
            announcer.say(e.clash ? ['clash', `el_${e.clash}`, 'ready', 'bend'] : ['r5', 'ready', 'bend'], 3);
            this.finalRound(e.clash ?? undefined, elapsed, kick);
            break;
          }
          this.director.cue('intro', 0, 3, elapsed);
          announcer.say([`r${Math.min(5, e.number)}`, 'ready', 'bend'], 3);
          this.banner(`Round ${e.number}`, '', this.roundSubtitle());
          {
            // A round condition gets its own beat before the fight, so nobody
            // walks into a crosswind wondering why their shots miss.
            const mod = this.world.round.modifier ? MODIFIERS[this.world.round.modifier] : null;
            if (mod) setTimeout(() => { if (!this.paused && !this.disposed) this.banner(mod.name.toUpperCase(), '', mod.blurb); }, 700);
            setTimeout(() => { if (!this.paused && !this.disposed) this.banner('BEND!', 'good', mod ? mod.name : ''); }, mod ? 1500 : 1000);
          }
          break;
        case 'roundEnd': {
          // Won alone on a Last Stand: the clutch payoff takes over the round-end beat.
          const hero = this.clutchHero(e.winner);
          sfx.ko();
          stage.cheer(1);
          if (hero < 0) this.slowMo(elapsed, IMPACT.koSlowSeconds, IMPACT.koSlowScale);
          // The round's last knockout gets the finisher look, tinted by the winners.
          if (hero < 0 && e.winner !== null) {
            const by = w.fighters.find((f) => (f.team ?? 0) === e.winner && f.state !== 'down');
            if (by) this.engine.impact.trigger('finale', 1, this.engine.toScreen(by.pos.x, by.y + 1, by.pos.z), getKit(by.element).color);
          }
          {
            const winners = w.fighters.map((f, i) => ({ f, i })).filter(({ f }) => e.winner !== null && (f.team ?? 0) === e.winner && f.state !== 'down');
            const star = winners[Math.floor(Math.random() * winners.length)]?.i ?? this.actionFocus;
            if (hero < 0) this.director.cue('roundEnd', star, star, elapsed);
            // Winners still standing get a beat: the star nods, the rest fold their arms.
            for (const { i } of winners) this.views[i]?.celebrate(i === star ? 'Yes' : 'Idle_FoldArms_Loop');
            const wins = w.round.teamWins ?? [0, 0];
            if (hero >= 0) { /* the clutch call has the mic */ } else if (e.winner === null) announcer.say(['draw'], 3);
            else if (wins[e.winner] < 3) {
              // Levelling the series after dropping round one is a comeback call.
              const levelled = this.lostRound[e.winner] && wins[e.winner] === wins[1 - e.winner];
              announcer.say(levelled ? [this.oneOf('damn', 'holy'), this.teamVo(e.winner), 'back_in_it'] : [this.teamVo(e.winner), 'take_round'], 3);
            }
            if (e.winner !== null) this.lostRound[1 - e.winner] = true;
          }
          if (hero >= 0) this.clutchWin(hero, elapsed);
          else if (e.winner === null) this.banner('Draw', '', 'Nobody takes the round');
          else this.banner(e.winner === mine ? 'Round won!' : 'Round lost', e.winner === mine ? 'good' : 'bad');
          // Two rounds each: hold the clock and let the coach pick who goes into the ring.
          // Online the picks were settled when the match was built (each side's first human).
          if (r(w).every((n) => n === LEAGUE_MATCH.roundsToWin - 1) && !this.opts.net && !this.opts.locks?.duelPick) {
            this.pauseSim();
            setTimeout(() => this.openDuelPick(), 1400);
          }
          if (e.winner !== null && e.winner !== mine && this.match.timeoutsLeft[mine] > 0) this.els.toBtn.classList.add('pulse');
          else this.els.toBtn.classList.remove('pulse');
          // The rival coach also burns timeouts when their team falls behind.
          const rival = 1 - mine;
          if (e.winner === mine && this.match.timeoutsLeft[rival] > 0 && !this.opts.net && Math.random() < 0.55) {
            const talks: PepTalk[] = ['fire', 'calm', 'joke'];
            if (this.match.timeout(rival, this.opts.teams[rival].tactics, talks[Math.floor(Math.random() * 3)])) announcer.say(['timeout', this.teamVo(rival)], 2);
          }
          break;
        }
        case 'matchEnd': {
          const won = e.winner === mine;
          if (won) sfx.victory(); else sfx.ko();
          if (e.winner !== null) {
            announcer.say(this.lostRound[e.winner]
              ? ['comeback', this.teamVo(e.winner), 'win_match', 'crowd']
              : ['full_time', this.teamVo(e.winner), 'win_match', this.oneOf('crowd', 'what_a_play')], 3);
          }
          this.duelRing?.sink();
          w.fighters.forEach((f, i) => {
            if (e.winner !== null && (f.team ?? 0) === e.winner && f.state !== 'down') this.views[i]?.celebrate('Dance_Loop');
          });
          this.banner(won ? 'VICTORY!' : 'DEFEAT', won ? 'good' : 'bad', `${(r(w))[0]} – ${(r(w))[1]}`);
          break;
        }
        default: break;
      }
    }
  }

  /**
   * The 2–2 decider: the duel ring rises out of the deck, the camera circles
   * the two duelists and the intro card plays before anyone may bend.
   */
  private finalRound(clash: string | undefined, elapsed: number, kick: (amount: number) => void): void {
    const w = this.world;
    const sfx = this.engine.sfx;
    const INTRO = 3.8;
    const duelists = w.fighters.map((f, i) => ({ f, i })).filter(({ f }) => !f.benched);
    const a = duelists.find(({ f }) => (f.team ?? 0) === 0)?.i ?? 0;
    const b = duelists.find(({ f }) => (f.team ?? 0) === 1)?.i ?? 1;
    this.holdUntil = elapsed + INTRO;
    this.duelRing?.dispose();
    this.duelRing = new DuelRing(this.kit[0].primary, this.kit[1].primary, () => {
      if (this.disposed) return;
      sfx.ringLock();
      this.engine.stage.cheer(1.4);
      kick(0.45);
    });
    this.engine.stage.shakeRoot.add(this.duelRing.group);
    sfx.ringRise(1.7);
    kick(0.12);
    this.director.cue('final', a, b, elapsed);
    this.hud.classList.add('final-round');

    const side = (i: number, cls: string) => {
      const bender = this.match.benders[i];
      const kit = this.kit[cls === 'home' ? 0 : 1];
      return h(`div.fi-side.${cls}`, { style: `--tc:${kit.primary};--tc2:${kit.secondary}` },
        h('div.fi-face', { html: portrait(bender, kit, { size: 96 }) }),
        h('div.fi-name', null, short(bender)),
        h('div.fi-meta', null, `${ELEMENT_ICON[bender.element]} ${bender.element.toUpperCase()} · OVR ${benderOvr(bender)}`),
        h('div.fi-club', null, this.opts.teams[cls === 'home' ? 0 : 1].name));
    };
    const card = h('div.final-intro', null,
      h('div.fi-bar.top'), h('div.fi-bar.bot'),
      h('div.fi-kicker', null, '2 – 2 · DECIDER'),
      h('div.fi-title', null, 'FINAL ROUND'),
      h('div.fi-row', null, side(a, 'home'), h('div.fi-vs', null, 'VS'), side(b, 'away')),
      h('div.fi-sub', null, clash ? `ELEMENT CLASH · ${clash.toUpperCase()}` : 'CHAMPIONS CLASH'),
      h('div.fi-tag', null, 'WINNER TAKES ALL'));
    this.hud.append(card);
    setTimeout(() => card.classList.add('out'), (INTRO - 0.45) * 1000);
    setTimeout(() => {
      card.remove();
      if (!this.disposed) this.banner('BEND!', 'good');
    }, INTRO * 1000);
  }

  /** The bender who just won the round alone on a Last Stand, or -1. */
  private clutchHero(winner: number | null): number {
    if (winner === null || this.world.round.ring) return -1;
    const up = (f: Fighter) => (f.team ?? 0) === winner && !f.benched && f.state !== 'down' && !f.falling;
    // Alone at the bell: after a Back In It, the round belongs to the team.
    if (this.world.fighters.filter(up).length !== 1) return -1;
    return this.world.fighters.findIndex((f, i) => up(f) && !!this.match.standOf(i));
  }

  /**
   * A round won alone. This is what the match will be remembered for, so it
   * gets everything: its own banner and call, the crowd on its feet, a long
   * slow beat on the hero, then the deciding seconds again from the hero cam.
   * Online the sim cannot wait for anyone, so there the replay is skipped.
   */
  private clutchWin(hero: number, elapsed: number): void {
    const level = this.match.standOf(hero)?.level ?? 1;
    const f = this.world.fighters[hero];
    const ours = (f.team ?? 0) === this.opts.mine;
    const who = short(this.match.benders[hero]).toUpperCase();
    this.banner(level === 2 ? 'ONE-MAN ARMY' : 'CLUTCH!', ours ? 'good' : 'bad', `${who} wins it alone · 1 vs ${level + 1}`);
    announcer.say([this.oneOf<Clip>('holy', 'unbelievable'), ...this.elVo(hero), level === 2 ? 'one_man_army' : 'game_of_life', 'crowd'], 5);
    this.engine.stage.cheer(level === 2 ? 2 : 1.6);
    this.engine.sfx.standSurge();
    this.hud.classList.remove('clutch-flash'); void this.hud.offsetWidth; this.hud.classList.add('clutch-flash');
    this.director.cue('clutch', hero, hero, elapsed);
    if (this.opts.net) return;
    this.slowMo(elapsed, 1.6, 0.2);
    const frames = this.tape.slice(-ticks(REPLAY.seconds));
    if (frames.length > ticks(1)) this.replay = { frames, hero, at: elapsed + 1.7, t: 0 };
  }

  /** Keeps the last few seconds of the round for the replay. Offline only. */
  private record(): void {
    const w = this.world;
    if (w.round.phase !== 'fight' && !w.events.some((e) => e.type === 'roundEnd')) return;
    this.tape.push({ tick: w.tick, fighters: structuredClone(w.fighters), projectiles: structuredClone(w.projectiles), hazards: structuredClone(w.hazards), obstacles: structuredClone(w.obstacles) });
    const keep = ticks(REPLAY.tape);
    if (this.tape.length > keep) this.tape.splice(0, this.tape.length - keep);
  }

  /**
   * Plays the tape back in slow motion. The sim stays parked on the round
   * break; the views and effects are fed a stand-in world built from the
   * recorded frames, so nothing in the renderer needs to know it is a replay.
   */
  private playReplay(dt: number, elapsed: number): void {
    const rp = this.replay!;
    if (!rp.el) {
      rp.el = h('div.replay-tag', null, h('b', null, 'REPLAY'), h('span', null, 'Click or press any key to skip'));
      this.hud.append(rp.el);
      this.els.letterbox.classList.add('on');
      const skip = (ev: Event) => { ev.stopPropagation(); rp.t = Infinity; };
      window.addEventListener('keydown', skip, true);
      window.addEventListener('pointerdown', skip, true);
      rp.off = () => { window.removeEventListener('keydown', skip, true); window.removeEventListener('pointerdown', skip, true); };
    }
    if (!this.paused) rp.t += dt * REPLAY.speed;
    const at = rp.t * TICK_RATE;
    const i0 = Math.floor(at);
    if (!(i0 < rp.frames.length - 1)) { this.endReplay(elapsed); return; }
    const a = at - i0;
    const f0 = rp.frames[i0];
    const f1 = rp.frames[i0 + 1];
    const ghost = Object.create(this.world) as WorldState;
    Object.assign(ghost, { tick: f0.tick, fighters: f0.fighters, projectiles: f0.projectiles, hazards: f0.hazards, obstacles: f0.obstacles, hitstop: 0 });
    const slow = this.paused ? 0 : dt * REPLAY.speed;
    f0.fighters.forEach((f, i) => {
      const n = f1.fighters[i];
      this.views[i].group.visible = !f.benched;
      this.views[i].sync(ghost, f, f.pos.x + (n.pos.x - f.pos.x) * a, f.pos.z + (n.pos.z - f.pos.z) * a, slow, elapsed, this.paused ? 0 : a);
    });
    // The hero cam: low and close, framing the hero and whoever they were finishing.
    const hf = f0.fighters[rp.hero];
    let foe: Fighter | undefined; let best = Infinity;
    for (const o of f0.fighters) {
      if ((o.team ?? 0) === (hf.team ?? 0) || o.benched) continue;
      const d = Math.hypot(o.pos.x - hf.pos.x, o.pos.z - hf.pos.z);
      if (d < best) { best = d; foe = o; }
    }
    const near = foe !== undefined && best < 14;
    const mx = near ? (hf.pos.x + foe!.pos.x) / 2 : hf.pos.x;
    const mz = near ? (hf.pos.z + foe!.pos.z) / 2 : hf.pos.z;
    const ang = rp.hero * 1.7 + rp.t * 0.35;
    const r = 6 + (near ? best : 0) * 0.6;
    const lift = Math.max(0, hf.y) * 0.5;
    const P = new THREE.Vector3(mx + Math.cos(ang) * r, 1.6 + lift, mz + Math.sin(ang) * r);
    const L = new THREE.Vector3(mx, 1.2 + lift, mz);
    if (i0 === 0) { this.camPos.copy(P); this.camLook.copy(L); }
    else { this.camPos.lerp(P, 1 - Math.exp(-4 * dt)); this.camLook.lerp(L, 1 - Math.exp(-6 * dt)); }
    this.setFov(42);
    this.applyCamera(elapsed, dt);
    this.engine.vfx.update(ghost, slow, elapsed);
  }

  private endReplay(elapsed: number): void {
    const rp = this.replay;
    if (!rp) return;
    rp.off?.();
    rp.el?.remove();
    this.els.letterbox.classList.remove('on');
    this.replay = null;
    this.accumulator = 0;
    // Back to the live picture: the views re-sync next frame, the effects now.
    this.engine.vfx.update(this.world, 0, elapsed);
  }

  private roundSubtitle(): string {
    const wins = this.world.round.teamWins ?? [0, 0];
    if (wins[0] === 2 && wins[1] === 2) return 'DECIDER';
    if (wins[this.opts.mine] === 2) return 'Win this and it is over';
    if (wins[1 - this.opts.mine] === 2) return 'Must win · backs to the wall: ultimates charged';
    return 'Best of five · first to three';
  }

  // ---------------------------------------------------------- teardown --

  get done(): boolean { return this.match.done; }

  private finish(): void {
    if (this.disposed) return;
    this.dispose();
    this.opts.onFinish();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.replay?.off?.();
    this.closeModal?.();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('pointerdown', this.onPress);
    document.removeEventListener('pointerlockchange', this.onLock);
    window.removeEventListener('gameinputunavailable', this.onNoInput);
    if (document.pointerLockElement) document.exitPointerLock();
    for (const v of this.views) { this.engine.stage.shakeRoot.remove(v.group); v.dispose(); }
    this.duelRing?.dispose(); this.duelRing = null;
    this.engine.stage.shakeRoot.remove(this.deck);
    this.deck.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    this.hud.remove();
    this.engine.stopAudio();
    window.setTimeout(() => announcer.dispose(), 2200);
    this.engine.camera.camera.fov = 62;
    this.engine.camera.camera.updateProjectionMatrix();
    clearTimeout(this.preshowTimer);
    if (this.engine.owner === this) { this.engine.owner = null; this.engine.warming = false; }
  }
}

const r = (w: WorldState): [number, number] => w.round.teamWins ?? [0, 0];

// Bot is imported so a type-only cycle cannot tree-shake the class out of the
// sub path; LeagueMatch builds bots itself.
void Bot;
