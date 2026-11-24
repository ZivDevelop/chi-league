/**
 * The auto director: a TV crew for watched matches. It keeps cutting between
 * ambient angles (wide broadcast, sky cam, tracking dolly, over-the-shoulder,
 * low hero, crane, end-line) every few seconds, and the match view cues it on
 * big moments — heavy hits, ultimates, ring-outs, round starts and ends — so
 * it cuts to a short cinematic shot (with letterbox) and then back to play.
 */
import * as THREE from 'three';
import { ARENA } from '@/data/arena';
import type { WorldState as World } from '@/sim/types';

type Ambient = 'wide' | 'sky' | 'track' | 'shoulder' | 'low' | 'crane' | 'endline';
type Cutaway = 'impact' | 'ultimate' | 'ringOut' | 'intro' | 'roundEnd' | 'final' | 'clutch';
type ShotKind = Ambient | Cutaway;

interface Shot {
  kind: ShotKind;
  subject: number;
  other: number;
  start: number;
  until: number;
  priority: number;
  /** Per-shot randomness: which side of the subject, orbit direction, etc. */
  side: number;
  base: number;
  /** Ultimate shots: set once the caster lets go, for the cut to the lane. */
  released?: boolean;
}

export interface Framing {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
  /** True while a cinematic cutaway is on screen (show letterbox). */
  cinematic: boolean;
  label: string;
}

const LABEL: Record<ShotKind, string> = {
  wide: 'Broadcast', sky: 'Sky Cam', track: 'Tracking', shoulder: 'Shoulder Cam', low: 'Hero Cam', crane: 'Crane', endline: 'End Line',
  impact: 'Replay Angle', ultimate: 'Ultimate Cam', ringOut: 'Splash Cam', intro: 'Arena Sweep', roundEnd: 'Round Recap', final: 'Final Round', clutch: 'Hero Cam',
};
const PRIORITY: Record<Cutaway, number> = { impact: 1, ultimate: 2, ringOut: 3, intro: 4, roundEnd: 4, final: 5, clutch: 6 };
/** Never cut more often than this, so the edit reads instead of strobing. */
const MIN_SHOT = 0.9;
const CUTAWAY_COOLDOWN = 2.6;

export class Director {
  private shot: Shot;
  private readonly pos = new THREE.Vector3(30, 16, 0);
  private readonly look = new THREE.Vector3();
  private fov = 48;
  private snap = true;
  private lastCutaway = -99;
  private recent: number[] = [];
  private readonly out: Framing = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 48, cinematic: false, label: '' };
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();

  constructor(private readonly world: World, private readonly mine: 0 | 1) {
    this.shot = this.make('wide', 0, 1, 0, 6, 0);
  }

  /** The subject of the last notable action (hit target) — ambient shots favour it. */
  focus(fighter: number): void {
    this.recent = [fighter, ...this.recent.filter((f) => f !== fighter)].slice(0, 3);
  }

  /** Asks for a cinematic cutaway; ignored when something more important is on air. */
  cue(kind: Cutaway, subject: number, other: number, elapsed: number): void {
    const p = PRIORITY[kind];
    const current = this.isCutaway(this.shot.kind) ? PRIORITY[this.shot.kind as Cutaway] : 0;
    const onAir = elapsed < this.shot.until;
    // A new round always gets its walk-on, whatever was still on air.
    if (kind !== 'intro' && onAir && current >= p && current > 0) return;
    // Ultimates are the show: they skip the pacing rules that keep small hits from strobing the edit.
    if (p <= 1 && elapsed - this.lastCutaway < CUTAWAY_COOLDOWN) return;
    if (p <= 1 && elapsed - this.shot.start < MIN_SHOT) return;
    const len = { impact: 1.5, ultimate: 3, ringOut: 3, intro: 3.2, roundEnd: 4.5, final: 4.6, clutch: 5.5 }[kind];
    this.lastCutaway = elapsed;
    this.shot = this.make(kind, subject, other, elapsed, len, p);
    this.snap = kind !== 'intro' && kind !== 'final';
  }

  /** Called every rendered frame; returns where the camera should be. */
  frame(dt: number, elapsed: number): Framing {
    const w = this.world;
    if (elapsed >= this.shot.until || !this.valid(this.shot)) this.nextAmbient(elapsed);
    // The recap belongs to the break: once the next round is live, back to play.
    if ((this.shot.kind === 'roundEnd' || this.shot.kind === 'clutch') && w.round.phase === 'fight') this.nextAmbient(elapsed);
    const s = this.shot;
    const t = elapsed - s.start;
    const span = Math.max(0.001, s.until - s.start);
    const u = Math.min(1, t / span);
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const pull = Math.max(1, 1.25 / aspect);
    const { cx, cz } = this.centroid();
    const subj = w.fighters[s.subject] ?? w.fighters[0];
    const other = w.fighters[s.other] ?? this.nearestEnemy(s.subject);
    const sx = subj.pos.x; const sz = subj.pos.z; const sy = subj.y ?? 0;
    // Direction subject → other on the ground, and its perpendicular.
    let dx = (other?.pos.x ?? 0) - sx; let dz = (other?.pos.z ?? (subj.team === 0 ? 10 : -10)) - sz;
    const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const px = -dz * s.side; const pz = dx * s.side;
    const P = this.tmpA; const L = this.tmpB;
    let fov = 48; let stiff = 3; let lookStiff = 5;

    switch (s.kind) {
      case 'wide':
        // Always from the -X side: home (-Z) reads screen-left, like the scorebug.
        // Just inside the front row of the side stands.
        P.set(-(ARENA.halfWidth + 6.5 - u * 1.5), 12 * Math.min(pull, 2), cz * 0.55);
        L.set(cx * 0.25, 0.8, cz * 0.8);
        fov = Math.min(75, 52 * pull); stiff = 2.2;
        break;
      case 'sky': {
        const end = this.mine === 0 ? -1 : 1; // behind our bench, so sides never flip
        P.set(cx * 0.2 + Math.sin(s.base + t * 0.1) * 4, 22 * Math.min(pull, 1.6), end * (ARENA.halfLength + 12) * Math.min(pull, 1.5));
        L.set(cx * 0.3, 0, cz * 0.4 - end * 3);
        fov = 46; stiff = 2;
        break;
      }
      case 'track': {
        const xs = Math.abs(sx) > 8 ? -Math.sign(sx) : s.side;
        P.set(sx + xs * 11, 3.6, sz - dz * 2 + (u - 0.5) * 3);
        L.set(sx + dx * 2.5, 1.4 + sy * 0.5, sz + dz * 2.5);
        fov = 40; stiff = 3.5;
        break;
      }
      case 'shoulder':
        P.set(sx - dx * 6.5 + px * 2, 3.3 + sy * 0.5, sz - dz * 6.5 + pz * 2);
        L.set((other?.pos.x ?? 0), 1.3, (other?.pos.z ?? 0));
        fov = 50; stiff = 4.5;
        break;
      case 'low':
        P.set(sx + px * 4.2 + dx * 3, 0.55, sz + pz * 4.2 + dz * 3);
        L.set(sx, 2 + sy, sz);
        fov = 38 - u * 4; stiff = 4;
        break;
      case 'crane': {
        const a = s.base + t * 0.16 * s.side;
        const r = (ARENA.halfWidth + 8) * pull;
        P.set(Math.cos(a) * r, 18 - u * 9, Math.sin(a) * r);
        L.set(cx * 0.4, 1, cz * 0.4);
        fov = 44; stiff = 2;
        break;
      }
      case 'endline': {
        const end = s.side;
        P.set(cx * 0.3, 6.5, end * (ARENA.halfLength + 9));
        L.set(cx * 0.3, 1, cz * 0.5);
        fov = 50; stiff = 2.5;
        break;
      }
      case 'impact':
        // Side-on to the hit line, close, with a slow push-in.
        P.set(sx + px * 5.5 - dx * 1.5, 2.1 + sy * 0.6, sz + pz * 5.5 - dz * 1.5);
        L.set(sx + dx * 0.6, 1.3 + sy, sz + dz * 0.6);
        fov = 36 - u * 6; stiff = 6;
        break;
      case 'ultimate': {
        // Two beats. The windup is a low hero angle from in front of the
        // caster (always on the deck side, so it can never end up behind the
        // back rope looking at the dark). Once it lets go the camera swings
        // round behind their shoulder and looks down the lane the ult owns.
        const fx = Math.sin(subj.yaw); const fz = -Math.cos(subj.yaw);
        const rx = -fz * s.side; const rz = fx * s.side;
        if (subj.state === 'cast' && !s.released) {
          P.set(sx + fx * 3.8 + rx * 2.3, 0.75 + u * 0.5 + sy, sz + fz * 3.8 + rz * 2.3);
          L.set(sx, 1.5 + sy, sz);
          fov = 38 - u * 4; stiff = 7; lookStiff = 10;
        } else {
          // A hard cut, not a swing: swinging round goes straight through the shot.
          if (!s.released) { s.released = true; this.snap = true; }
          P.set(sx - fx * 4.2 + rx * 1.8, 2.5 + sy * 0.5, sz - fz * 4.2 + rz * 1.8);
          L.set(sx + fx * 9, 1, sz + fz * 9);
          fov = 50; stiff = 3.2; lookStiff = 4;
        }
        P.x = Math.max(-(ARENA.halfWidth + 2), Math.min(ARENA.halfWidth + 2, P.x));
        P.z = Math.max(-(ARENA.halfLength + 2.5), Math.min(ARENA.halfLength + 2.5, P.z));
        break;
      }
      case 'ringOut': {
        // Called before they go: side-on at the edge they are about to fly
        // over, so the whole arc reads. Cuts away as they drop below the deck;
        // nobody needs to watch a bender bob in the pool.
        const end = Math.sign(sz) || 1;
        P.set(sx + s.side * 7.5, 2.6, end * (ARENA.halfLength - 2.5) + (sz - end * ARENA.halfLength) * 0.4);
        L.set(sx, 1.2 + Math.max(-1, sy), sz + end * 1.5);
        fov = 42 - u * 6; stiff = 6; lookStiff = 9;
        break;
      }
      case 'intro': {
        // A sweep from high over one end down to the broadcast position.
        const a = s.base + u * 1.3 * s.side;
        const r = (ARENA.halfLength + 11) * pull - u * 4;
        P.set(Math.cos(a) * r, 28 - u * 15, Math.sin(a) * r);
        L.set(0, 0.6, 0);
        fov = 46; stiff = 3;
        break;
      }
      case 'final': {
        // The decider's walk-on: a low, slow orbit around the two duelists as the ring rises.
        const ox = other?.pos.x ?? 0; const oz = other?.pos.z ?? 0;
        const mx = (sx + ox) / 2; const mz = (sz + oz) / 2;
        const a = s.base + t * 0.5 * s.side;
        const r = (8 + Math.hypot(ox - sx, oz - sz) * 0.45) * pull + (1 - u) * 6;
        P.set(mx + Math.cos(a) * r, 1.4 + (1 - u) * 5, mz + Math.sin(a) * r);
        L.set(mx, 1.3, mz);
        fov = 44 - u * 6; stiff = 2.4; lookStiff = 4;
        break;
      }
      case 'clutch': {
        // The one who won it alone: start at their boots looking up, then
        // a slow orbit that climbs out to show the empty deck around them.
        const a = s.base + t * 0.28 * s.side;
        const r = 3.2 + u * 6;
        P.set(sx + Math.cos(a) * r, 0.5 + u * u * 4.5 + sy, sz + Math.sin(a) * r);
        L.set(sx, 1.6 + sy - u * 0.4, sz);
        fov = 34 + u * 12; stiff = 3.5; lookStiff = 8;
        break;
      }
      case 'roundEnd': {
        const a = s.base + t * 0.35 * s.side;
        P.set(sx + Math.cos(a) * 9, 3.6, sz + Math.sin(a) * 9);
        L.set(sx, 1.5, sz);
        fov = 42; stiff = 3;
        break;
      }
    }

    if (this.snap) {
      this.pos.copy(P); this.look.copy(L); this.fov = fov; this.snap = false;
    } else {
      this.pos.lerp(P, 1 - Math.exp(-stiff * dt));
      this.look.lerp(L, 1 - Math.exp(-lookStiff * dt));
      this.fov += (fov - this.fov) * (1 - Math.exp(-3 * dt));
    }
    // Keep the lens out of the deck.
    if (this.pos.y < 0.4) this.pos.y = 0.4;
    this.out.pos.copy(this.pos);
    this.out.look.copy(this.look);
    this.out.fov = this.fov;
    this.out.cinematic = this.isCutaway(s.kind) && s.kind !== 'intro';
    this.out.label = LABEL[s.kind];
    return this.out;
  }

  // ------------------------------------------------------------ helpers --

  private make(kind: ShotKind, subject: number, other: number, now: number, len: number, priority: number): Shot {
    return { kind, subject, other, start: now, until: now + len, priority, side: Math.random() < 0.5 ? -1 : 1, base: Math.random() * Math.PI * 2 };
  }

  private isCutaway(k: ShotKind): boolean {
    return k === 'impact' || k === 'ultimate' || k === 'ringOut' || k === 'intro' || k === 'roundEnd' || k === 'final' || k === 'clutch';
  }

  /** A shot about one fighter stops making sense once they are out. */
  private valid(s: Shot): boolean {
    if (s.kind === 'ringOut') return (this.world.fighters[s.subject]?.y ?? 0) > -1.2;
    if (s.kind === 'roundEnd' || s.kind === 'clutch' || !['track', 'shoulder', 'low', 'impact', 'ultimate'].includes(s.kind)) return true;
    return this.world.fighters[s.subject]?.state !== 'down';
  }

  private nextAmbient(now: number): void {
    const up = this.world.fighters.map((f, i) => ({ f, i })).filter(({ f }) => f.state !== 'down');
    const prev = this.shot.kind;
    // Weighted shot menu: mostly readable angles, spiced with close ones.
    const menu: [Ambient, number][] = [['wide', 4], ['sky', 2], ['track', 3], ['shoulder', 3], ['low', 1.5], ['crane', 1.5], ['endline', 1.2]];
    const options = menu.filter(([k]) => k !== prev && (up.length > 0 || !['track', 'shoulder', 'low'].includes(k)));
    let roll = Math.random() * options.reduce((a, [, wt]) => a + wt, 0);
    let kind: Ambient = 'wide';
    for (const [k, wt] of options) { roll -= wt; if (roll <= 0) { kind = k; break; } }
    // Subjects: recent action first, then our team, then anyone standing.
    const recent = this.recent.find((i) => this.world.fighters[i]?.state !== 'down');
    const ours = up.filter(({ f }) => (f.team ?? 0) === this.mine);
    const subject = recent !== undefined && Math.random() < 0.6 ? recent
      : (ours.length && Math.random() < 0.6 ? ours[Math.floor(Math.random() * ours.length)].i : up[Math.floor(Math.random() * Math.max(1, up.length))]?.i ?? 0);
    const foe = this.nearestEnemy(subject);
    const close = kind === 'track' || kind === 'shoulder' || kind === 'low';
    const len = close ? 2.8 + Math.random() * 2 : 4 + Math.random() * 3.5;
    this.shot = this.make(kind, subject, foe ? this.world.fighters.indexOf(foe) : subject, now, len, 0);
    this.snap = true;
  }

  private nearestEnemy(i: number) {
    const me = this.world.fighters[i];
    if (!me) return undefined;
    let best: (typeof this.world.fighters)[number] | undefined;
    let bd = Infinity;
    for (const f of this.world.fighters) {
      if (f === me || (f.team ?? 0) === (me.team ?? 0) || f.state === 'down') continue;
      const d = Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z);
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }

  private centroid(): { cx: number; cz: number } {
    const up = this.world.fighters.filter((f) => f.state !== 'down');
    const list = up.length ? up : this.world.fighters;
    let cx = 0; let cz = 0;
    for (const f of list) { cx += f.pos.x; cz += f.pos.z; }
    return { cx: cx / list.length, cz: cz / list.length };
  }
}
