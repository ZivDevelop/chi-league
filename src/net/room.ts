/**
 * Online rooms: up to six players in a 3v3, peer to peer over WebRTC (PeerJS's
 * free broker only introduces the browsers; match traffic never touches it).
 *
 * The host is the hub. Every player sends the host their command for a future
 * tick; once the host holds a command from every human seat for tick T it
 * broadcasts frame T, and every machine (the host included) advances the
 * deterministic sim only on frames. Same frames in, same match out, so nothing
 * but controls ever crosses the wire. Commands are scheduled `delay` ticks
 * ahead to hide the round trip; a slow link makes everyone wait, never drift.
 */
import Peer, { type DataConnection } from 'peerjs';
import type { ElementId } from '@/data/elements';
import type { InputCommand } from '@/input/command';
import type { TeamCall } from '@/league/match';

export const SEATS = 6;
const PREFIX = 'chileague-';
/** ~100 ms of input delay at 60 ticks/s: comfortable across a country. */
const DELAY = 6;
/** A seat silent this long mid-match is handed to the AI. */
const DROP_AFTER_MS = 8000;
/** Host: how long a tick waits on a late player before going ahead with them standing still. */
const WAIT_LATE_MS = 300;

export interface LobbyPlayer { id: string; name: string; seat: number; element: ElementId }
export interface LobbyState { code: string; hostId: string; players: LobbyPlayer[] }
/** Who fills each seat when the match starts; `peer` is null for an AI seat. */
export interface SeatPlan { element: ElementId; name: string | null; peer: string | null }
export interface MatchStart { seed: number; delay: number; seats: SeatPlan[] }
export interface NetCall { seat: number; order: TeamCall }
export interface NetFrame { inputs: (InputCommand | null)[]; calls: NetCall[]; drops: number[] }

type Msg =
  | { type: 'hello'; name: string }
  | { type: 'lobby'; state: LobbyState }
  | { type: 'pick'; seat: number; element: ElementId }
  | { type: 'start'; start: MatchStart }
  | { type: 'in'; t: number; cmd: InputCommand; call?: TeamCall }
  | { type: 'frame'; t: number; f: NetFrame }
  | { type: 'hash'; t: number; h: number }
  | { type: 'desync'; t: number }
  | { type: 'lobbyBack' }
  | { type: 'refuse'; reason: string };

const EMPTY: NetFrame = { inputs: [], calls: [], drops: [] };
/** JSON round trip, so the local copy of a command matches the one every peer receives bit for bit. */
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const code5 = (): string => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');
const ELEMENTS: ElementId[] = ['fire', 'water', 'earth', 'air'];

export class Room {
  /** Lobby changes; also fired once on join. */
  onLobby: (s: LobbyState) => void = () => undefined;
  onStart: (s: MatchStart) => void = () => undefined;
  /** The host sent everyone back to the lobby. */
  onLobbyBack: () => void = () => undefined;
  /** The room is gone (host left, refused, network failure). */
  onClose: (reason: string) => void = () => undefined;
  onDesync: (tick: number) => void = () => undefined;

  state: LobbyState;
  private readonly conns = new Map<string, DataConnection>();
  private closed = false;

  // Match state.
  private start: MatchStart | null = null;
  private readonly frames = new Map<number, NetFrame>();
  /** Host: commands received per tick, per seat. */
  private readonly pending = new Map<number, Map<number, { cmd: InputCommand; call?: TeamCall }>>();
  private nextFinal = 0;
  private live = new Set<number>();
  private readonly heard = new Map<number, number>();
  private dropsOut: number[] = [];
  private readonly hashes = new Map<number, { own: number | undefined; others: number[] }>();
  private watchdog = 0;
  private pacer = 0;
  /** Host: when the oldest unfinished tick started waiting. */
  private waitingSince = 0;
  /** Host: seats already waited on once; the match runs on without them until they send again. */
  private readonly lagging = new Set<number>();
  /** Newest frame heard of, so a client that fell behind knows how far. */
  private latest = -1;

  private constructor(private readonly peer: Peer, readonly isHost: boolean, code: string, private hostConn: DataConnection | null) {
    this.state = { code, hostId: isHost ? peer.id : PREFIX + code, players: [] };
  }

  get myId(): string { return this.peer.id; }
  get me(): LobbyPlayer | undefined { return this.state.players.find((p) => p.id === this.peer.id); }

  // ------------------------------------------------------------ joining --

  static host(name: string): Promise<Room> {
    return new Promise((resolve, reject) => {
      const attempt = (tries: number) => {
        const code = code5();
        const peer = new Peer(PREFIX + code, { debug: 0 });
        peer.once('open', () => {
          const room = new Room(peer, true, code, null);
          room.state.players.push({ id: peer.id, name, seat: 0, element: 'fire' });
          peer.on('connection', (c) => room.accept(c));
          peer.on('disconnected', () => { if (!room.closed) peer.reconnect(); });
          resolve(room);
        });
        peer.once('error', (e: { type?: string }) => {
          peer.destroy();
          if (e.type === 'unavailable-id' && tries < 4) attempt(tries + 1);
          else reject(new Error(e.type === 'network' || e.type === 'server-error' ? 'Could not reach the matchmaking server. Check your connection.' : `Could not open a room (${e.type ?? 'error'}).`));
        });
      };
      attempt(0);
    });
  }

  static join(rawCode: string, name: string): Promise<Room> {
    const code = rawCode.trim().toUpperCase();
    return new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      let settled = false;
      const fail = (why: string) => { if (settled) return; settled = true; peer.destroy(); reject(new Error(why)); };
      const timer = setTimeout(() => fail('No answer from that room. Check the code.'), 15000);
      peer.once('error', (e: { type?: string }) => fail(e.type === 'peer-unavailable' ? `No room called ${code}.` : 'Could not reach the matchmaking server. Check your connection.'));
      peer.once('open', () => {
        const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        const room = new Room(peer, false, code, conn);
        conn.on('data', (d) => {
          const m = d as Msg;
          if (!settled && m.type === 'refuse') { clearTimeout(timer); fail(m.reason); return; }
          if (!settled && m.type === 'lobby') { settled = true; clearTimeout(timer); room.state = m.state; resolve(room); }
          room.fromHost(m);
        });
        conn.on('open', () => conn.send({ type: 'hello', name } satisfies Msg));
        conn.on('close', () => { if (settled) room.shut('The host left the room.'); else fail('The room closed.'); });
        conn.on('error', () => { if (settled) room.shut('Lost connection to the host.'); });
      });
    });
  }

  private accept(c: DataConnection): void {
    c.on('data', (d) => this.fromClient(c, d as Msg));
    c.on('close', () => this.lost(c.peer));
    c.on('error', () => this.lost(c.peer));
  }

  leave(): void { this.shut(''); }

  private shut(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.watchdog);
    clearInterval(this.pacer);
    this.peer.destroy();
    if (reason) this.onClose(reason);
  }

  // -------------------------------------------------------------- lobby --

  private broadcast(m: Msg): void { for (const c of this.conns.values()) if (c.open) c.send(m); }
  private publish(): void { this.broadcast({ type: 'lobby', state: this.state }); this.onLobby(this.state); }

  private freeSeat(): number | null {
    const taken = new Set(this.state.players.map((p) => p.seat));
    // Alternate home and away so a new player evens the sides up.
    for (const s of [0, 3, 1, 4, 2, 5]) if (!taken.has(s)) return s;
    return null;
  }

  /** Move to a free seat and/or change element. */
  pick(seat: number, element: ElementId): void {
    if (this.isHost) this.applyPick(this.peer.id, seat, element);
    else this.hostConn?.send({ type: 'pick', seat, element } satisfies Msg);
  }

  private applyPick(id: string, seat: number, element: ElementId): void {
    const p = this.state.players.find((q) => q.id === id);
    if (!p || this.start) return;
    if (seat >= 0 && seat < SEATS && !this.state.players.some((q) => q !== p && q.seat === seat)) p.seat = seat;
    if (ELEMENTS.includes(element)) p.element = element;
    this.publish();
  }

  /** Host: lock the lineups and go. AI seats get a random element. */
  begin(): void {
    if (!this.isHost || this.start) return;
    const seats: SeatPlan[] = Array.from({ length: SEATS }, (_, s) => {
      const p = this.state.players.find((q) => q.seat === s);
      return p ? { element: p.element, name: p.name, peer: p.id } : { element: ELEMENTS[Math.floor(Math.random() * 4)], name: null, peer: null };
    });
    const start: MatchStart = { seed: Math.floor(Math.random() * 2 ** 31), delay: DELAY, seats };
    this.broadcast({ type: 'start', start });
    this.beginMatch(start);
  }

  /** Host: match over, everyone back to the lobby with the same room. */
  backToLobby(): void {
    if (!this.isHost) return;
    this.endMatch();
    this.broadcast({ type: 'lobbyBack' });
    this.publish();
    this.onLobbyBack();
  }

  private fromClient(c: DataConnection, m: Msg): void {
    switch (m.type) {
      case 'hello': {
        if (this.start) { c.send({ type: 'refuse', reason: 'That room is in the middle of a match. Try again in a minute.' } satisfies Msg); setTimeout(() => c.close(), 500); return; }
        const seat = this.freeSeat();
        if (seat === null) { c.send({ type: 'refuse', reason: 'That room is full (6 players).' } satisfies Msg); setTimeout(() => c.close(), 500); return; }
        this.conns.set(c.peer, c);
        this.state.players.push({ id: c.peer, name: String(m.name).slice(0, 16) || 'Bender', seat, element: ELEMENTS[seat % 4] });
        this.publish();
        return;
      }
      case 'pick': this.applyPick(c.peer, m.seat, m.element); return;
      case 'in': {
        const seat = this.seatOf(c.peer);
        if (seat !== null) this.receive(seat, m.t, m.cmd, m.call);
        return;
      }
      case 'hash': this.checkHash(m.t, m.h); return;
      default:
    }
  }

  private fromHost(m: Msg): void {
    switch (m.type) {
      case 'lobby': this.state = m.state; if (!this.start) this.onLobby(m.state); return;
      case 'start': this.beginMatch(m.start); return;
      case 'frame': this.frames.set(m.t, m.f); this.latest = Math.max(this.latest, m.t); return;
      case 'desync': this.onDesync(m.t); return;
      case 'lobbyBack': this.endMatch(); this.onLobby(this.state); this.onLobbyBack(); return;
      default:
    }
  }

  private lost(id: string): void {
    if (!this.conns.has(id)) return;
    this.conns.delete(id);
    this.state.players = this.state.players.filter((p) => p.id !== id);
    const seat = this.start?.seats.findIndex((s) => s.peer === id) ?? -1;
    if (seat >= 0 && this.live.has(seat)) this.drop(seat);
    this.publish();
  }

  // -------------------------------------------------------------- match --

  get match(): MatchStart | null { return this.start; }
  /** The local player's seat in the running match. */
  get seat(): number { return this.start ? this.start.seats.findIndex((s) => s.peer === this.peer.id) : -1; }
  private seatOf(id: string): number | null {
    const s = this.start?.seats.findIndex((p) => p.peer === id) ?? -1;
    return s >= 0 ? s : null;
  }

  private beginMatch(start: MatchStart): void {
    this.start = start;
    this.frames.clear();
    this.pending.clear();
    this.hashes.clear();
    this.dropsOut = [];
    this.nextFinal = start.delay;
    this.live = new Set(start.seats.flatMap((s, i) => (s.peer ? [i] : [])));
    const now = performance.now();
    for (const s of this.live) this.heard.set(s, now);
    if (this.isHost) {
      clearInterval(this.watchdog);
      this.watchdog = window.setInterval(() => this.checkSilent(), 1000);
      clearInterval(this.pacer);
      this.pacer = window.setInterval(() => this.finalize(), 50);
    }
    this.onStart(start);
  }

  private endMatch(): void {
    this.start = null;
    this.latest = -1;
    this.waitingSince = 0;
    this.lagging.clear();
    clearInterval(this.watchdog);
    clearInterval(this.pacer);
    this.frames.clear();
    this.pending.clear();
  }

  /** Queue the local player's command (and any team call) for tick `t`. */
  submit(t: number, cmd: InputCommand, call?: TeamCall): void {
    const seat = this.seat;
    if (seat < 0) return;
    const c = wire(cmd);
    if (this.isHost) this.receive(seat, t, c, call);
    else this.hostConn?.send({ type: 'in', t, cmd: c, call } satisfies Msg);
  }

  /** The agreed frame for tick `t`, or undefined while still waiting on someone. Consumed on read. */
  /** How many agreed frames are already waiting past tick `t`: a client that fell behind runs them off quickly. */
  behind(t: number): number { return Math.max(0, this.latest - t); }

  take(t: number): NetFrame | undefined {
    if (!this.start) return undefined;
    if (t < this.start.delay) return EMPTY;
    const f = this.frames.get(t);
    if (f) this.frames.delete(t);
    return f;
  }

  private receive(seat: number, t: number, cmd: InputCommand, call?: TeamCall): void {
    if (!this.live.has(seat)) return;
    this.heard.set(seat, performance.now());
    // Commands for ticks already played (a client still catching up) do not count as being back.
    if (t < this.nextFinal) return;
    this.lagging.delete(seat);
    let row = this.pending.get(t);
    if (!row) { row = new Map(); this.pending.set(t, row); }
    row.set(seat, { cmd, call });
    this.finalize();
  }

  private finalize(): void {
    for (;;) {
      if (!this.start) return;
      const row = this.pending.get(this.nextFinal);
      if (this.live.has(this.seat) && !row?.has(this.seat)) return; // the host's own screen is the clock
      const missing = [...this.live].filter((s) => !row?.has(s) && !this.lagging.has(s));
      if (missing.length) {
        // Someone is late (lag, or a tab in the background): wait a moment, then go on with them standing still.
        const now = performance.now();
        if (!this.waitingSince) this.waitingSince = now;
        if (now - this.waitingSince < WAIT_LATE_MS) return;
        for (const s of missing) this.lagging.add(s);
      }
      this.waitingSince = 0;
      const inputs: (InputCommand | null)[] = Array.from({ length: SEATS }, (_, s) => row?.get(s)?.cmd ?? null);
      const calls: NetCall[] = row ? [...row].flatMap(([seat, v]) => (v.call ? [{ seat, order: v.call }] : [])) : [];
      const f: NetFrame = { inputs, calls, drops: this.dropsOut };
      this.dropsOut = [];
      this.broadcast({ type: 'frame', t: this.nextFinal, f });
      this.frames.set(this.nextFinal, f);
      this.latest = this.nextFinal;
      this.pending.delete(this.nextFinal);
      this.nextFinal += 1;
      // With no humans left the host is the only one stepping: one frame per call is plenty.
      if (!this.live.size) return;
    }
  }

  private drop(seat: number): void {
    this.live.delete(seat);
    this.dropsOut.push(seat);
    this.finalize();
  }

  private checkSilent(): void {
    const now = performance.now();
    for (const s of [...this.live]) {
      if (s === this.seat) continue;
      if (now - (this.heard.get(s) ?? now) > DROP_AFTER_MS) {
        // Away too long: the AI takes the bender for the rest of the match. They stay in the room and watch.
        this.drop(s);
      }
    }
  }

  /** Report a checksum of the local world at tick `t`; the host compares everyone's. */
  hash(t: number, h: number): void {
    if (this.isHost) this.checkHash(t, h, true);
    else this.hostConn?.send({ type: 'hash', t, h } satisfies Msg);
  }

  private checkHash(t: number, h: number, mine = false): void {
    // Either side's checksum for t may arrive first; compare once the host's is in.
    const entry = this.hashes.get(t) ?? { own: undefined, others: [] };
    if (mine) entry.own = h; else entry.others.push(h);
    this.hashes.set(t, entry);
    if (entry.own !== undefined && entry.others.some((o) => o !== entry.own)) {
      entry.others = [];
      this.broadcast({ type: 'desync', t });
      this.onDesync(t);
    }
    for (const k of this.hashes.keys()) if (k < t - 1200) this.hashes.delete(k);
  }
}
