/**
 * Online rooms: up to six players in a 3v3, peer to peer over WebRTC (PeerJS's
 * free broker only introduces the browsers; match traffic never touches it).
 *
 * The host is the hub. Every player sends the host their command for a future
 * tick; once the host holds a command from every human seat for tick T it
 * broadcasts frame T, and every machine (the host included) advances the
 * deterministic sim only on frames. Same frames in, same match out, so nothing
 * but controls ever crosses the wire.
 *
 * Commands are scheduled ahead to hide the round trip. The host plays `delay`
 * ticks ahead of itself; each guest's lead adapts to its own connection, from
 * the host telling it how early (or late) its commands are landing. A guest
 * that drops, refreshes or closes the tab can come back: the host replays the
 * match so far to it, then hands its bender back from the AI.
 */
import Peer, { type DataConnection } from 'peerjs';
import { PLAYABLE_ELEMENTS, normalizeLoadout, type ElementId, type Loadout } from '@/data/elements';
import type { InputCommand } from '@/input/command';
import type { TeamCall } from '@/league/match';
import { readOnlinePresets, saveOnlinePresets, type OnlinePresets } from './online-loadout';

export const SEATS = 6;
const PREFIX = 'chileague-';
/** Empty frames at kick-off, and the floor for how far a guest predicts ahead. */
const DELAY = 6;
/** A guest starts a little further ahead; the host's feedback tunes it from there. */
const GUEST_LEAD = DELAY + 4;
/** Lead ceiling, ~0.5 s: past this the link is too poor to play on anyway. */
const MAX_LEAD = 30;
/** Guest: how far, ~1/3 s, to keep running on while the host's frames are held up (it may be waiting on someone) before assuming it stopped. */
const MAX_STALL = 20;
/** A seat silent this long mid-match is handed to the AI. */
const DROP_AFTER_MS = 8000;
/** Host: how long a tick waits on a late player before going ahead with them standing still. */
const WAIT_LATE_MS = 300;
/** Host: commands between each "how early are you" report to a guest. */
const SLACK_EVERY = 20;
/** Frames per message when replaying a match to a returning player. */
const REPLAY_CHUNK = 150;
/** Frame bytes per replay chunk: the header and JSON framing stay well under PeerJS's 16KB cap. */
const REPLAY_BYTES = 11000;
/** Survives a refresh of this tab (so a reload reclaims the seat) but differs per tab. */
const TOKEN_KEY = 'chi-online-token';

export interface LobbyPlayer { id: string; token: string; name: string; seat: number; element: ElementId; loadout?: Loadout; away?: boolean }
export interface LobbyState { code: string; hostId: string; players: LobbyPlayer[]; noAi?: boolean; customMoves: true }
/** Who fills each seat when the match starts; `peer` is the player's token, or null for an AI seat. */
export interface SeatPlan { element: ElementId; name: string | null; peer: string | null; team?: 0 | 1; loadout?: Loadout }
export interface MatchStart { seed: number; delay: number; seats: SeatPlan[] }
export interface NetCall { seat: number; order: TeamCall }
export interface NetFrame { inputs: (InputCommand | null)[]; calls: NetCall[]; drops: number[]; back?: number[] }

type Msg =
  | { type: 'hello'; name: string; token?: string; presets: OnlinePresets }
  | { type: 'lobby'; state: LobbyState }
  | { type: 'pick'; seat: number; element: ElementId; loadout?: Loadout }
  | { type: 'loadout'; element: ElementId; loadout: Loadout }
  | { type: 'start'; start: MatchStart }
  | { type: 'rejoin'; start: MatchStart; state: LobbyState; from: number; frames: (NetFrame | null)[] }
  | { type: 'in'; t: number; cmd: InputCommand; call?: TeamCall }
  | { type: 'frame'; t: number; f: NetFrame; p?: number }
  | { type: 'slack'; m: number }
  | { type: 'hash'; t: number; h: number }
  | { type: 'desync'; t: number }
  | { type: 'skip' }
  | { type: 'skipVotes'; votes: number; need: number }
  | { type: 'skipGo' }
  | { type: 'lobbyBack' }
  | { type: 'refuse'; reason: string };

const EMPTY: NetFrame = { inputs: [], calls: [], drops: [] };
/** JSON round trip, so the local copy of a command matches the one every peer receives bit for bit. */
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const code5 = (): string => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');

const myToken = (): string => {
  try {
    const had = sessionStorage.getItem(TOKEN_KEY);
    if (had) return had;
    const made = Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem(TOKEN_KEY, made);
    return made;
  } catch { return Math.random().toString(36).slice(2); }
};

export class Room {
  /** Lobby changes; also fired once on join. */
  onLobby: (s: LobbyState) => void = () => undefined;
  /** A match begins; `rejoined` when this player is coming back into one already running. */
  onStart: (s: MatchStart, rejoined: boolean) => void = () => undefined;
  /** The host sent everyone back to the lobby. */
  onLobbyBack: () => void = () => undefined;
  /** The room is gone (host left, refused, network failure). */
  onClose: (reason: string) => void = () => undefined;
  onDesync: (tick: number) => void = () => undefined;
  /** Votes to skip the pre-match show so far, and how many it takes. */
  onSkipVote: (votes: number, need: number) => void = () => undefined;
  /** The pre-match show is over for everyone: the vote passed, or the host's show ran out. */
  onSkipGo: () => void = () => undefined;

  state: LobbyState;
  readonly token = myToken();
  private readonly presets = readOnlinePresets();
  private readonly conns = new Map<string, DataConnection>();
  /** Host: connection id -> player token. */
  private readonly tokens = new Map<string, string>();
  private closed = false;
  /** Guest: messages held until the screen has its handlers in place. */
  private held: Msg[] | null = [];

  // Match state.
  private start: MatchStart | null = null;
  private readonly frames = new Map<number, NetFrame>();
  /** Host: every frame of the running match, for replaying to a player who comes back. */
  private history: NetFrame[] = [];
  /** Host: commands received per tick, per seat. */
  private readonly pending = new Map<number, Map<number, { cmd: InputCommand; call?: TeamCall }>>();
  private nextFinal = 0;
  private live = new Set<number>();
  private readonly heard = new Map<number, number>();
  private dropsOut: number[] = [];
  private backOut: number[] = [];
  private readonly hashes = new Map<number, { own: number | undefined; others: number[] }>();
  private watchdog = 0;
  private pacer = 0;
  /** Host: when the oldest unfinished tick started waiting. */
  private waitingSince = 0;
  /** Host: seats already waited on once; the match runs on without them until they send again. */
  private readonly lagging = new Set<number>();
  /** Host: per seat, the two tightest margins seen since the last report, and how many commands that covers. */
  private readonly slack = new Map<number, { min: number; min2: number; n: number; lateAt: number }>();
  /** Newest frame heard of, so a client that fell behind knows how far. */
  private latest = -1;
  /** Guest: the tick the host's own screen was on at its last frame, and when that frame came in. */
  private hostTick = -1;
  private hostAt = 0;
  /** How many ticks ahead this machine schedules its commands. */
  private lead = GUEST_LEAD;
  /** Last tick a command was sent for, so a growing lead fills the gap and a shrinking one never repeats. */
  private lastSent = -1;
  private heldCall: TeamCall | undefined;
  /** Host: seats that voted to skip the pre-match show. */
  private readonly skipVotes = new Set<number>();
  private introDone = false;

  private constructor(private readonly peer: Peer, readonly isHost: boolean, code: string, private hostConn: DataConnection | null) {
    this.state = { code, hostId: isHost ? peer.id : PREFIX + code, players: [], customMoves: true };
    if (isHost) this.held = null;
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
          room.state.players.push({ id: peer.id, token: room.token, name, seat: 0, element: 'fire', loadout: room.presets.fire });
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
          if (!settled && (m.type === 'lobby' || m.type === 'rejoin')) {
            clearTimeout(timer);
            if (m.state.customMoves !== true) { fail('Ask the host to refresh Chi League, then try again.'); return; }
            settled = true;
            room.state = m.state;
            resolve(room);
          }
          if (room.held) room.held.push(m); else room.fromHost(m);
        });
        conn.on('open', () => conn.send({ type: 'hello', name, token: room.token, presets: room.presets } satisfies Msg));
        conn.on('close', () => { if (settled) room.shut('Lost connection to the room.'); else fail('The room closed.'); });
        conn.on('error', () => { if (settled) room.shut('Lost connection to the room.'); });
      });
    });
  }

  /** Guest: the screen's handlers are set, so deliver what arrived while it got ready. */
  ready(): void {
    const q = this.held;
    this.held = null;
    for (const m of q ?? []) this.fromHost(m);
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
    const loadout = this.presets[element];
    if (this.isHost) this.applyPick(this.peer.id, seat, element, loadout);
    else this.hostConn?.send({ type: 'pick', seat, element, loadout } satisfies Msg);
  }

  equipMoves(element: ElementId, draft: Loadout): void {
    if (this.start || this.me?.element !== element) return;
    const loadout = normalizeLoadout(element, draft);
    this.presets[element] = loadout;
    saveOnlinePresets(this.presets);
    if (this.isHost) this.applyLoadout(this.peer.id, element, loadout);
    else this.hostConn?.send({ type: 'loadout', element, loadout } satisfies Msg);
  }

  /** Host: with AI off, only players take the deck, even if the sides come out uneven. */
  setNoAi(on: boolean): void {
    if (!this.isHost || this.start) return;
    this.state.noAi = on;
    this.publish();
  }

  private applyPick(id: string, seat: number, element: ElementId, loadout?: Loadout): void {
    const p = this.state.players.find((q) => q.id === id);
    if (!p || this.start) return;
    if (seat >= 0 && seat < SEATS && !this.state.players.some((q) => q !== p && q.seat === seat)) p.seat = seat;
    if (element !== p.element && PLAYABLE_ELEMENTS.includes(element)) {
      p.element = element;
      p.loadout = loadout ? normalizeLoadout(element, loadout) : undefined;
    }
    this.publish();
  }

  private applyLoadout(id: string, element: ElementId, loadout: Loadout): void {
    const p = this.state.players.find((q) => q.id === id);
    if (!p || this.start || p.element !== element) return;
    p.loadout = normalizeLoadout(element, loadout);
    this.publish();
  }

  /** Why the host can't start yet, if anything. */
  get blocker(): string | null {
    if (!this.state.noAi) return null;
    const home = this.state.players.filter((p) => p.seat < 3).length;
    const away = this.state.players.length - home;
    return home && away ? null : 'With AI off, each side needs at least one player.';
  }

  /** Host: lock the lineups and go. AI seats get a random element; with AI off, empty seats stay empty. */
  begin(): void {
    if (!this.isHost || this.start || this.blocker) return;
    const player = (s: number) => this.state.players.find((q) => q.seat === s);
    const plan = (s: number): SeatPlan | null => {
      const p = player(s);
      const team = (s < 3 ? 0 : 1) as 0 | 1;
      if (p) return { element: p.element, name: p.name, peer: p.token, team, loadout: p.loadout };
      return this.state.noAi ? null : { element: PLAYABLE_ELEMENTS[Math.floor(Math.random() * PLAYABLE_ELEMENTS.length)], name: null, peer: null, team };
    };
    // Home seats first, then away: a seat's index is its fighter's index in the match.
    const seats = Array.from({ length: SEATS }, (_, s) => plan(s)).filter((s): s is SeatPlan => s !== null);
    const start: MatchStart = { seed: Math.floor(Math.random() * 2 ** 31), delay: DELAY, seats };
    this.broadcast({ type: 'start', start });
    this.beginMatch(start, false);
  }

  /** Host: match over, everyone back to the lobby with the same room. */
  backToLobby(): void {
    if (!this.isHost) return;
    this.endMatch();
    // Whoever never came back gives their lobby seat up.
    this.state.players = this.state.players.filter((p) => !p.away);
    this.broadcast({ type: 'lobbyBack' });
    this.publish();
    this.onLobbyBack();
  }

  private refuse(c: DataConnection, reason: string): void {
    c.send({ type: 'refuse', reason } satisfies Msg);
    setTimeout(() => c.close(), 500);
  }

  private fromClient(c: DataConnection, m: Msg): void {
    switch (m.type) {
      case 'hello': {
        if (!m.presets || typeof m.presets !== 'object') { this.refuse(c, 'Refresh Chi League to join this room.'); return; }
        const token = String(m.token ?? c.peer);
        const name = String(m.name).slice(0, 16) || 'Bender';
        // Same player on a new connection (a refresh beat the old one closing): retire the old one.
        for (const [id, t] of this.tokens) if (t === token && id !== c.peer) { this.conns.get(id)?.close(); this.lost(id); }
        if (this.start) { this.rejoin(c, token, name); return; }
        this.state.players = this.state.players.filter((p) => p.token !== token);
        const seat = this.freeSeat();
        if (seat === null) { this.refuse(c, 'That room is full (6 players).'); return; }
        this.conns.set(c.peer, c);
        this.tokens.set(c.peer, token);
        const element = PLAYABLE_ELEMENTS[seat % PLAYABLE_ELEMENTS.length];
        const saved = m.presets[element];
        const loadout = saved ? normalizeLoadout(element, saved) : undefined;
        this.state.players.push({ id: c.peer, token, name, seat, element, loadout });
        this.publish();
        return;
      }
      case 'pick': this.applyPick(c.peer, m.seat, m.element, m.loadout); return;
      case 'loadout': this.applyLoadout(c.peer, m.element, m.loadout); return;
      case 'in': {
        const seat = this.seatOf(c.peer);
        if (seat !== null) this.receive(seat, m.t, m.cmd, m.call);
        return;
      }
      case 'hash': this.checkHash(m.t, m.h); return;
      case 'skip': { const seat = this.seatOf(c.peer); if (seat !== null) this.tallySkip(seat); return; }
      default:
    }
  }

  /** Host: someone knocks mid-match. If they had a seat, replay the match to them and let them back in. */
  private rejoin(c: DataConnection, token: string, name: string): void {
    const start = this.start!;
    let seat = start.seats.findIndex((s) => s.peer === token);
    // A closed tab loses its token: a dropped seat with the same name is theirs.
    if (seat < 0) seat = start.seats.findIndex((s, i) => s.peer && !this.live.has(i) && s.name === name);
    if (seat < 0) { this.refuse(c, 'That room is in the middle of a match. Try again in a minute.'); return; }
    const old = start.seats[seat].peer;
    start.seats[seat].peer = token;
    const p = this.state.players.find((q) => q.token === old);
    if (p) { p.id = c.peer; p.token = token; p.away = false; }
    if (this.live.has(seat)) this.drop(seat);
    this.conns.set(c.peer, c);
    this.tokens.set(c.peer, token);
    // The match so far, then live frames from here on (broadcast reaches them now too).
    // PeerJS drops any JSON message over ~16KB, so chunks are packed by size, not frame count.
    const upto = this.nextFinal;
    let from = 0;
    do {
      const frames: (NetFrame | null)[] = [];
      let bytes = 0;
      while (from + frames.length < upto && frames.length < REPLAY_CHUNK) {
        const f = this.history[from + frames.length] ?? null;
        const size = f ? JSON.stringify(f).length + 1 : 5;
        if (frames.length && bytes + size > REPLAY_BYTES) break;
        frames.push(f);
        bytes += size;
      }
      c.send({ type: 'rejoin', start, state: this.state, from, frames } satisfies Msg);
      from += frames.length;
    } while (from < upto);
    this.publish();
  }

  private fromHost(m: Msg): void {
    switch (m.type) {
      case 'lobby': this.state = m.state; if (!this.start) this.onLobby(m.state); return;
      case 'start': this.beginMatch(m.start, false); return;
      case 'rejoin':
        if (m.from === 0) { this.state = m.state; this.beginMatch(m.start, true); }
        m.frames.forEach((f, i) => { if (f) this.frames.set(m.from + i, f); });
        this.latest = Math.max(this.latest, m.from + m.frames.length - 1);
        this.hostTick = this.latest;
        this.hostAt = performance.now();
        return;
      case 'frame':
        this.frames.set(m.t, m.f);
        this.latest = Math.max(this.latest, m.t);
        this.hostTick = m.p ?? m.t;
        this.hostAt = performance.now();
        return;
      case 'slack':
        // Commands landing with almost no time to spare (or late): schedule further ahead. Plenty spare: come closer.
        // Steps stay small, so one resent packet does not push the screen far ahead for seconds after.
        if (m.m < 1) this.lead = Math.min(MAX_LEAD, this.lead + Math.min(3, 1 - m.m));
        else if (m.m > 5) this.lead = Math.max(DELAY, this.lead - 1);
        return;
      case 'desync': this.onDesync(m.t); return;
      case 'skipVotes': this.onSkipVote(m.votes, m.need); return;
      case 'skipGo': this.onSkipGo(); return;
      case 'lobbyBack': this.endMatch(); this.onLobby(this.state); this.onLobbyBack(); return;
      default:
    }
  }

  private lost(id: string): void {
    if (!this.conns.has(id)) return;
    this.conns.delete(id);
    const token = this.tokens.get(id);
    this.tokens.delete(id);
    if (this.start) {
      // Mid-match the seat waits for them: the AI covers until they rejoin.
      const p = this.state.players.find((q) => q.id === id);
      if (p) p.away = true;
      const seat = this.start.seats.findIndex((s) => s.peer === token);
      if (seat >= 0 && this.live.has(seat)) this.drop(seat);
    } else this.state.players = this.state.players.filter((p) => p.id !== id);
    this.publish();
  }

  // -------------------------------------------------------------- match --

  get match(): MatchStart | null { return this.start; }
  /** The local player's seat in the running match. */
  get seat(): number { return this.start ? this.start.seats.findIndex((s) => s.peer === this.token) : -1; }
  private seatOf(id: string): number | null {
    const token = this.tokens.get(id);
    const s = token ? this.start?.seats.findIndex((p) => p.peer === token) ?? -1 : -1;
    return s >= 0 ? s : null;
  }

  private beginMatch(start: MatchStart, rejoined: boolean): void {
    this.start = start;
    this.frames.clear();
    this.pending.clear();
    this.hashes.clear();
    this.slack.clear();
    this.history = [];
    this.dropsOut = [];
    this.backOut = [];
    this.nextFinal = start.delay;
    this.lead = this.isHost ? start.delay : GUEST_LEAD;
    this.lastSent = -1;
    this.heldCall = undefined;
    this.skipVotes.clear();
    this.introDone = false;
    this.live = new Set(start.seats.flatMap((s, i) => (s.peer ? [i] : [])));
    const now = performance.now();
    for (const s of this.live) this.heard.set(s, now);
    if (this.isHost) {
      clearInterval(this.watchdog);
      this.watchdog = window.setInterval(() => this.checkSilent(), 1000);
      clearInterval(this.pacer);
      this.pacer = window.setInterval(() => this.finalize(), 50);
    }
    this.onStart(start, rejoined);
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
    this.history = [];
  }

  /**
   * Send the local player's command (and any team call) for tick `t`: the tick
   * the local sim is predicting right now. Guests predict `ahead` of the host's
   * frames, so the command lands before the host settles that tick.
   */
  submit(t: number, cmd: InputCommand, call?: TeamCall): void {
    const seat = this.seat;
    if (seat < 0) return;
    if (call) this.heldCall = call;
    if (t <= this.lastSent) return;
    const c = wire(cmd);
    // After a stall, repeat this command over a short gap so no tick goes missing.
    for (let k = this.lastSent < 0 ? t : Math.max(this.lastSent + 1, t - 30); k <= t; k++) {
      const withCall = k === t ? this.heldCall : undefined;
      if (this.isHost) this.receive(seat, k, c, withCall);
      else this.hostConn?.send({ type: 'in', t: k, cmd: c, call: withCall } satisfies Msg);
    }
    this.heldCall = undefined;
    this.lastSent = t;
  }

  /**
   * Guest: how many ticks past the newest agreed frame to predict: the lead the host's
   * feedback tunes, plus however far the host has moved on while its frames are held up
   * in transit. Slowing down for a delayed packet would make our own commands late.
   */
  get ahead(): number {
    if (this.isHost) return 0;
    const host = this.hostTick + Math.min(MAX_STALL, (performance.now() - this.hostAt) / (1000 / 60));
    return host - this.latest + this.lead;
  }

  /** Host: the tick its own screen is playing (its newest command), which runs on while it waits on others. */
  private screenTick(): number { return this.seat >= 0 ? Math.max(this.nextFinal - 1, this.lastSent) : this.nextFinal - 1; }
  /** The newest agreed frame heard of. */
  get newest(): number { return this.latest; }

  /** Host: a guest's command for tick `t` that already came in; a better guess than repeating its last one. */
  peek(t: number, seat: number): InputCommand | undefined { return this.pending.get(t)?.get(seat)?.cmd; }

  /** Vote to skip the pre-match show. It ends for everyone once most players agree. */
  voteSkip(): void {
    if (this.isHost) { if (this.seat >= 0) this.tallySkip(this.seat); } else this.hostConn?.send({ type: 'skip' } satisfies Msg);
  }

  private tallySkip(seat: number): void {
    if (!this.start || this.introDone) return;
    this.skipVotes.add(seat);
    const voters = [...this.live];
    const votes = voters.filter((s) => this.skipVotes.has(s)).length;
    const need = Math.floor(voters.length / 2) + 1;
    this.broadcast({ type: 'skipVotes', votes, need });
    this.onSkipVote(votes, need);
    if (votes >= need) this.introOver();
  }

  /** Host: the pre-match show is over (vote passed, or the host's own show finished): end it everywhere. */
  introOver(): void {
    if (!this.isHost || !this.start || this.introDone) return;
    this.introDone = true;
    this.broadcast({ type: 'skipGo' });
    this.onSkipGo();
  }

  /** How many agreed frames are already waiting past tick `t`: a client that fell behind runs them off quickly. */
  behind(t: number): number { return Math.max(0, this.latest - t); }

  /** The agreed frame for tick `t`, or undefined while still waiting on someone. Consumed on read. */
  take(t: number): NetFrame | undefined {
    if (!this.start) return undefined;
    if (t < this.start.delay) return EMPTY;
    const f = this.frames.get(t);
    if (f) this.frames.delete(t);
    return f;
  }

  private receive(seat: number, t: number, cmd: InputCommand, call?: TeamCall): void {
    this.heard.set(seat, performance.now());
    const margin = t - this.nextFinal;
    // Early enough means before the host's own screen plays that tick, not just before it is agreed:
    // measured against the agreed frames, a host stuck waiting on someone would never catch up.
    if (seat !== this.seat) this.report(seat, t - this.screenTick() - 1);
    // Commands for ticks already played (a client still catching up) do not count as being back.
    if (margin < 0) return;
    if (!this.live.has(seat)) {
      // Dropped, now sending fresh commands again (a rejoin, or a tab back from the background).
      if (!this.start?.seats[seat]?.peer) return;
      this.live.add(seat);
      this.backOut.push(seat);
    }
    this.lagging.delete(seat);
    let row = this.pending.get(t);
    if (!row) { row = new Map(); this.pending.set(t, row); }
    row.set(seat, { cmd, call });
    this.finalize();
  }

  /** Host: tell a guest how early its commands land, so it can tune its lead. Late ones are reported at once. */
  private report(seat: number, margin: number): void {
    const s = this.slack.get(seat) ?? { min: Infinity, min2: Infinity, n: 0, lateAt: 0 };
    if (margin < s.min) { s.min2 = s.min; s.min = margin; } else s.min2 = Math.min(s.min2, margin);
    s.n += 1;
    const now = performance.now();
    const late = margin < 0 && now - s.lateAt > 250;
    if (s.n >= SLACK_EVERY || late) {
      const token = this.start?.seats[seat]?.peer;
      // The second earliest of the batch: one delayed packet is not the connection's real margin.
      const m = late ? margin : s.min2;
      for (const [id, t] of this.tokens) if (t === token) this.conns.get(id)?.send({ type: 'slack', m } satisfies Msg);
      if (late) s.lateAt = now;
      s.min = s.min2 = Infinity;
      s.n = 0;
    }
    this.slack.set(seat, s);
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
      const inputs: (InputCommand | null)[] = this.start.seats.map((_, s) => row?.get(s)?.cmd ?? null);
      const calls: NetCall[] = row ? [...row].flatMap(([seat, v]) => (v.call ? [{ seat, order: v.call }] : [])) : [];
      const f: NetFrame = { inputs, calls, drops: this.dropsOut };
      if (this.backOut.length) f.back = this.backOut;
      this.dropsOut = [];
      this.backOut = [];
      this.broadcast({ type: 'frame', t: this.nextFinal, f, p: this.screenTick() });
      this.frames.set(this.nextFinal, f);
      this.history[this.nextFinal] = f;
      this.latest = this.nextFinal;
      this.pending.delete(this.nextFinal);
      this.nextFinal += 1;
      // With no humans left the host is the only one stepping: one frame per call is plenty.
      if (!this.live.size) return;
    }
  }

  private drop(seat: number): void {
    this.live.delete(seat);
    this.lagging.delete(seat);
    this.dropsOut.push(seat);
    this.finalize();
  }

  private checkSilent(): void {
    const now = performance.now();
    for (const s of [...this.live]) {
      if (s === this.seat) continue;
      if (now - (this.heard.get(s) ?? now) > DROP_AFTER_MS) {
        // Away too long: the AI takes the bender until they send commands again.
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
