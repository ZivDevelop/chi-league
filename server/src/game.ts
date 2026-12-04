/**
 * One match, hosted by the server. It is the only input hub and the only
 * judge: it holds the seats, runs the same deterministic sim the browsers run,
 * and broadcasts the agreed frame for every tick. Clients predict ahead and
 * roll back onto those frames (match-view netStep / confirm), exactly as they
 * did when a player's browser was the host.
 *
 * Unlike a player host, the server runs on a real-time clock: tick T is agreed
 * once its time has come and every connected player's command for it is in,
 * or a short wait for a late one has passed. Its own world hash is the truth;
 * a client whose hash differs is replayed the match from the start.
 */
import { buildOnlineMatch, worldHash } from '@/net/online-match';
import type { LeagueMatch, TeamCall } from '@/league/match';
import type { InputCommand } from '@/input/command';
import type { LobbyState, MatchMode, MatchStart, NetCall, NetFrame, ServerMsg } from '@/net/protocol';
import { TokenBucket } from './ratelimit';
import { SNAP_RAD, sanitizeCall, sanitizeCommand, tickVerdict, yawDelta } from './validate';

export const TICK_MS = 1000 / 60;
/** How long a tick waits on a connected player's late command before going on with them standing still. */
const WAIT_LATE_MS = 150;
/** A seat silent this long is handed to the AI. */
const DROP_AFTER_MS = 8000;
/** The pre-match show ends for everyone by now, whoever is still watching it. */
const INTRO_MAX_MS = 40_000;
/** Frames per message when replaying the match to a returning (or desynced) player. */
const REPLAY_CHUNK = 600;
/** A client may be resynced at most this often. */
const RESYNC_EVERY_MS = 10_000;
/** Messages a client may get wrong before it is disconnected. */
export const ABUSE_LIMIT = 600;
/** Inhuman aim snaps in one match before the player is flagged for review. */
export const SNAP_FLAG = 20;
/** A seat away (AI driving) for this share of the match counts as having left. */
const AWAY_SHARE = 0.3;

const EMPTY: NetFrame = { inputs: [], calls: [], drops: [] };

/** A player's connection, as the match sees it. */
export interface Link {
  readonly userId: number;
  send(m: ServerMsg): void;
  /** Hang up on a client that will not stop sending garbage. */
  kick(reason: string): void;
}

export interface SeatState {
  user: number | null;
  name: string | null;
  link: Link | null;
  live: boolean;
  /** Waited on once already; the match runs on without waiting for them until they send again. */
  lagging: boolean;
  heard: number;
  bucket: TokenBucket | null;
  lastYaw: number | null;
  snaps: number;
  idleTicks: number;
  afk: boolean;
  awayTicks: number;
  rejected: number;
  rateDropped: number;
  resyncAt: number;
  hashes: number;
  desyncs: number;
  slack: { min: number; min2: number; n: number; lateAt: number };
}

export interface SeatSummary {
  seat: number;
  user: number | null;
  name: string | null;
  team: 0 | 1;
  element: string;
  damage: number;
  knockouts: number;
  clutchWins: number;
  left: boolean;
  afk: boolean;
  snaps: number;
  rejected: number;
}

export interface MatchSummary {
  mode: MatchMode;
  start: MatchStart;
  started: number;
  winner: number | null;
  score: [number, number];
  ticks: number;
  hash: number;
  seats: SeatSummary[];
}

export interface HostOptions {
  start: MatchStart;
  mode: MatchMode;
  /** The account behind each seat, null for an AI seat. */
  users: (number | null)[];
  lobby: () => LobbyState;
  onDone: (host: GameHost, summary: MatchSummary) => void;
  now?: () => number;
  /** Test only: the clock runs this many times faster than real time. */
  speed?: number;
  afkSeconds: number;
  /** Do not start a timer: a test pumps the host by hand. */
  manual?: boolean;
}

export const seatId = (userId: number): string => `u${userId}`;

export class GameHost {
  readonly start: MatchStart;
  readonly mode: MatchMode;
  readonly match: LeagueMatch;
  readonly seats: SeatState[];
  readonly history: NetFrame[] = [];
  readonly began: number;
  private readonly now: () => number;
  private readonly speed: number;
  private readonly pending = new Map<number, Map<number, { cmd: InputCommand; call?: TeamCall }>>();
  private readonly hashes = new Map<number, number>();
  private nextFinal: number;
  private t0: number | null = null;
  private introDeadline: number;
  private readonly introDone = new Set<number>();
  private readonly skipVotes = new Set<number>();
  private waitingSince = 0;
  private dropsOut: number[] = [];
  private backOut: number[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private silentAt = 0;
  done = false;
  stopped = false;

  constructor(private readonly opts: HostOptions) {
    this.start = opts.start;
    this.mode = opts.mode;
    this.now = opts.now ?? (() => performance.now());
    this.speed = opts.speed ?? 1;
    this.began = Date.now();
    this.match = buildOnlineMatch(this.start).match;
    // The first `delay` ticks are empty on every machine (they hide the first round trip).
    for (let t = 0; t < this.start.delay; t++) this.match.tickWith(EMPTY.inputs);
    this.nextFinal = this.start.delay;
    const t = this.now();
    this.introDeadline = t + INTRO_MAX_MS;
    this.seats = this.start.seats.map((s, i) => ({
      user: opts.users[i] ?? null,
      name: s.name,
      link: null,
      live: opts.users[i] != null,
      lagging: false,
      heard: t,
      bucket: opts.users[i] != null ? new TokenBucket(75 * this.speed, 120 + 30 * this.speed, () => this.now()) : null,
      lastYaw: null,
      snaps: 0,
      idleTicks: 0,
      afk: false,
      awayTicks: 0,
      rejected: 0,
      rateDropped: 0,
      resyncAt: 0,
      hashes: 0,
      desyncs: 0,
      slack: { min: Infinity, min2: Infinity, n: 0, lateAt: 0 },
    }));
    if (!opts.manual) this.timer = setInterval(() => this.pump(), 4);
  }

  /** The tick the server's clock has reached; -1 while the pre-match show runs. */
  clock(): number {
    if (this.t0 === null) return -1;
    return this.start.delay + Math.floor(((this.now() - this.t0) * this.speed) / TICK_MS);
  }

  get tick(): number { return this.nextFinal; }
  seatOf(userId: number): number { return this.seats.findIndex((s) => s.user === userId); }
  get humans(): number { return this.seats.filter((s) => s.user !== null).length; }

  // ------------------------------------------------------------ players --

  /** A player's connection arrives: the match start, or (mid-match) a replay of everything so far. */
  attach(link: Link): void {
    const seat = this.seatOf(link.userId);
    if (seat < 0) return;
    const s = this.seats[seat];
    const fresh = this.nextFinal === this.start.delay && this.t0 === null && !s.link;
    s.link = link;
    s.heard = this.now();
    if (fresh) link.send({ type: 'start', start: this.start, mode: this.mode });
    else this.replayTo(link);
  }

  /** A player's connection closed: the AI covers their bender until they come back. */
  detach(link: Link): void {
    const seat = this.seatOf(link.userId);
    if (seat < 0 || this.seats[seat].link !== link) return;
    this.seats[seat].link = null;
    if (this.seats[seat].live) this.drop(seat);
  }

  private replayTo(link: Link): void {
    const upto = this.nextFinal;
    let from = 0;
    do {
      const frames: (NetFrame | null)[] = this.history.slice(from, Math.min(upto, from + REPLAY_CHUNK)).map((f) => f ?? null);
      while (frames.length < Math.min(REPLAY_CHUNK, upto - from)) frames.push(null);
      link.send({ type: 'rejoin', start: this.start, mode: this.mode, state: this.opts.lobby(), from, frames });
      from += frames.length;
    } while (from < upto);
    // A rejoin skips the show; make sure this player is not what the intro waits on.
    if (this.t0 === null) { const seat = this.seatOf(link.userId); if (seat >= 0) this.introDone.add(seat); this.checkIntro(); }
  }

  private broadcast(m: ServerMsg): void {
    for (const s of this.seats) s.link?.send(m);
  }

  // ----------------------------------------------------------- messages --

  /** Everything a seated player sends during the match. Returns false when the message was refused. */
  receive(link: Link, msg: { type: string; [k: string]: unknown }): boolean {
    const seat = this.seatOf(link.userId);
    if (seat < 0 || this.done) return false;
    const s = this.seats[seat];
    switch (msg.type) {
      case 'in': return this.input(seat, s, msg.t, msg.cmd, msg.call);
      case 'hash': return this.checkHash(s, msg.t, msg.h);
      case 'skip': this.vote(seat); return true;
      case 'introDone': this.introDone.add(seat); this.checkIntro(); return true;
      default: return this.reject(s, link);
    }
  }

  private reject(s: SeatState, link: Link | null): false {
    s.rejected += 1;
    if (s.rejected === ABUSE_LIMIT) link?.kick('Too many invalid messages.');
    return false;
  }

  private input(seat: number, s: SeatState, t: unknown, rawCmd: unknown, rawCall: unknown): boolean {
    if (s.bucket && !s.bucket.take()) { s.rateDropped += 1; return this.reject(s, s.link); }
    const verdict = tickVerdict(t, this.nextFinal, this.clock());
    if (verdict === 'bad' || verdict === 'future') return this.reject(s, s.link);
    s.heard = this.now();
    this.report(s, (t as number) - this.clock() - 1);
    if (verdict === 'late') return true; // a client still catching up; not an offence
    const cmd = sanitizeCommand(rawCmd);
    if (!cmd.ok) return this.reject(s, s.link);
    let call: TeamCall | undefined;
    if (rawCall !== undefined && rawCall !== null) {
      const c = sanitizeCall(rawCall, seat, (k) => (k >= 0 && k < this.seats.length ? this.match.world.fighters[k].team ?? 0 : undefined));
      if (!c.ok) return this.reject(s, s.link);
      call = c.value;
    }
    let row = this.pending.get(t as number);
    if (!row) { row = new Map(); this.pending.set(t as number, row); }
    // First command for a tick stands: a second one is a client trying to rewrite what it sent.
    if (row.has(seat)) return this.reject(s, s.link);
    const idle = this.isIdle(s, cmd.value);
    if (!s.live) {
      // Back after a drop. A seat benched for going AFK has to actually play to come back.
      if (s.afk && idle) return true;
      s.live = true;
      s.afk = false;
      s.idleTicks = 0;
      this.backOut.push(seat);
    }
    if (s.lastYaw !== null && yawDelta(cmd.value.aimYaw, s.lastYaw) > SNAP_RAD) s.snaps += 1;
    s.lastYaw = cmd.value.aimYaw;
    s.lagging = false;
    row.set(seat, call ? { cmd: cmd.value, call } : { cmd: cmd.value });
    this.pump();
    return true;
  }

  private isIdle(s: SeatState, cmd: InputCommand | null): boolean {
    if (!cmd) return true;
    return cmd.moveX === 0 && cmd.moveZ === 0 && cmd.buttons === 0 && (s.lastYaw === null || Math.abs(cmd.aimYaw - s.lastYaw) < 1e-4);
  }

  /** Tell a client how early its commands land, so it can tune how far ahead it plays. */
  private report(s: SeatState, margin: number): void {
    const sl = s.slack;
    if (margin < sl.min) { sl.min2 = sl.min; sl.min = margin; } else sl.min2 = Math.min(sl.min2, margin);
    sl.n += 1;
    const now = this.now();
    const late = margin < 0 && now - sl.lateAt > 250;
    if (sl.n >= 20 || late) {
      const m = late ? margin : sl.min2;
      if (Number.isFinite(m)) s.link?.send({ type: 'slack', m });
      if (late) sl.lateAt = now;
      sl.min = sl.min2 = Infinity;
      sl.n = 0;
    }
  }

  private checkHash(s: SeatState, t: unknown, h: unknown): boolean {
    if (!Number.isInteger(t) || !Number.isInteger(h)) return this.reject(s, s.link);
    const own = this.hashes.get(t as number);
    if (own === undefined) return true; // too old to judge, or not reached yet
    s.hashes += 1;
    if (own === h) return true;
    s.desyncs += 1;
    const now = this.now();
    if (s.link && now - s.resyncAt > RESYNC_EVERY_MS) {
      // The server's world is the truth: replay this client onto it.
      s.resyncAt = now;
      s.link.send({ type: 'desync', t: t as number });
      this.replayTo(s.link);
    }
    return true;
  }

  // -------------------------------------------------------------- intro --

  private vote(seat: number): void {
    if (this.t0 !== null) return;
    this.skipVotes.add(seat);
    const voters = this.seats.flatMap((s, i) => (s.link ? [i] : []));
    const votes = voters.filter((i) => this.skipVotes.has(i)).length;
    const need = Math.floor(voters.length / 2) + 1;
    this.broadcast({ type: 'skipVotes', votes, need });
    if (votes >= need) this.beginPlay();
  }

  private checkIntro(): void {
    if (this.t0 !== null) return;
    const waiting = this.seats.some((s, i) => s.link && !this.introDone.has(i));
    if (!waiting || this.now() >= this.introDeadline) this.beginPlay();
  }

  private beginPlay(): void {
    if (this.t0 !== null) return;
    this.t0 = this.now();
    this.broadcast({ type: 'skipGo' });
  }

  // -------------------------------------------------------------- clock --

  /** Agree every tick whose time has come. Called on a timer and on every command. */
  pump(): void {
    if (this.done || this.stopped) return;
    const now = this.now();
    if (now - this.silentAt > 1000) { this.silentAt = now; this.checkSilent(now); }
    if (this.t0 === null) {
      // Nobody connected to watch the show (bots only, or everyone left): just start.
      if (!this.seats.some((s) => s.link) || now >= this.introDeadline) this.beginPlay();
      else return;
    }
    const clock = this.clock();
    while (this.nextFinal <= clock && !this.done) {
      const row = this.pending.get(this.nextFinal);
      const missing = this.seats.filter((s, i) => s.live && s.link && !s.lagging && !row?.has(i));
      if (missing.length) {
        if (!this.waitingSince) this.waitingSince = now;
        if (now - this.waitingSince < WAIT_LATE_MS) return;
        for (const s of missing) s.lagging = true;
      }
      this.waitingSince = 0;
      this.finalize(row);
    }
  }

  private finalize(row: Map<number, { cmd: InputCommand; call?: TeamCall }> | undefined): void {
    const t = this.nextFinal;
    const inputs: (InputCommand | null)[] = this.seats.map((_, i) => row?.get(i)?.cmd ?? null);
    const calls: NetCall[] = row ? [...row].flatMap(([seat, v]) => (v.call ? [{ seat, order: v.call }] : [])) : [];
    const f: NetFrame = { inputs, calls, drops: this.dropsOut };
    if (this.backOut.length) f.back = this.backOut;
    this.dropsOut = [];
    this.backOut = [];
    this.apply(f);
    this.history[t] = f;
    this.pending.delete(t);
    this.nextFinal = t + 1;
    this.broadcast({ type: 'frame', t, f, p: Math.max(t, this.clock()) });
    this.watchIdle(inputs);
    if (this.match.done) this.finish();
  }

  /** The same steps a client's applyFrame takes, in the same order. */
  private apply(f: NetFrame): void {
    const m = this.match;
    for (const seat of f.drops) m.dropToBot(seat);
    for (const seat of f.back ?? []) m.restoreHuman(seat);
    for (const c of f.calls) m.call(m.world.fighters[c.seat].team ?? 0, c.order);
    m.tickWith(f.inputs);
    const tick = this.nextFinal + 1;
    if (tick % 120 === 0) {
      this.hashes.set(tick, worldHash(m.world));
      for (const k of this.hashes.keys()) if (k < tick - 120 * 30) this.hashes.delete(k);
    }
  }

  /** Server-side AFK check: a live, standing bender whose player sends nothing for too long is benched. */
  private watchIdle(inputs: (InputCommand | null)[]): void {
    const w = this.match.world;
    const limit = this.opts.afkSeconds * 60;
    this.seats.forEach((s, i) => {
      if (s.user === null) return;
      if (!s.live) { s.awayTicks += 1; return; }
      if (w.round.phase !== 'fight' || w.fighters[i].state === 'down') return;
      const cmd = inputs[i];
      if (cmd && (cmd.moveX !== 0 || cmd.moveZ !== 0 || cmd.buttons !== 0)) { s.idleTicks = 0; return; }
      s.idleTicks += 1;
      if (s.idleTicks >= limit) { s.afk = true; this.drop(i); }
    });
  }

  private checkSilent(now: number): void {
    if (this.t0 === null) return;
    this.seats.forEach((s, i) => { if (s.live && now - s.heard > DROP_AFTER_MS) this.drop(i); });
  }

  private drop(seat: number): void {
    const s = this.seats[seat];
    if (!s.live) return;
    s.live = false;
    s.idleTicks = 0;
    this.dropsOut.push(seat);
  }

  // ---------------------------------------------------------------- end --

  private finish(): void {
    this.done = true;
    this.stop();
    const m = this.match;
    const total = Math.max(1, this.nextFinal);
    const clutch = (m as unknown as { clutchWins?: number[] }).clutchWins;
    const seats: SeatSummary[] = this.seats.map((s, i) => {
      const box = m.box[i] as unknown as Record<string, number>;
      return {
        seat: i,
        user: s.user,
        name: s.name,
        team: (m.world.fighters[i].team ?? (i < 3 ? 0 : 1)) as 0 | 1,
        element: m.world.fighters[i].element,
        damage: Math.round(box.damage ?? 0),
        knockouts: box.knockouts ?? 0,
        // Session A records clutch 1v1 wins; until then there are none to count.
        clutchWins: box.clutchWins ?? clutch?.[i] ?? 0,
        left: s.user !== null && (!s.live || s.awayTicks / total >= AWAY_SHARE),
        afk: s.afk,
        snaps: s.snaps,
        rejected: s.rejected,
      };
    });
    const summary: MatchSummary = {
      mode: this.mode,
      start: this.start,
      started: this.began,
      winner: m.winner,
      score: [...(m.world.round.teamWins ?? [0, 0])] as [number, number],
      ticks: this.nextFinal,
      hash: worldHash(m.world),
      seats,
    };
    this.opts.onDone(this, summary);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopped = true;
  }

  /** Send to every seated player (used for the result and the return to the lobby). */
  tell(m: ServerMsg): void { this.broadcast(m); }
}
