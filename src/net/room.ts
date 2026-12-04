/**
 * The browser's link to the Chi League game server: one WebSocket per tab.
 *
 * The server hosts every online match. It holds the seats, the seed and the
 * bots, runs the sim itself, and broadcasts the agreed frame for each tick.
 * This client sends its own command for a tick a little ahead of the server's
 * clock (the lead adapts from the server's "how early are you landing"
 * reports), plays ahead on prediction, and the match view rolls back onto each
 * agreed frame. A tab that drops or refreshes reconnects and is replayed the
 * match so far, then gets its bender back from the AI.
 *
 * Besides matches it carries custom rooms (invite codes), the ranked and
 * unranked queues, and parties. The match-facing API (submit, take, ahead...)
 * is the one the peer-to-peer version had, so match-view needs no transport code.
 */
import { normalizeLoadout, type ElementId, type Loadout } from '@/data/elements';
import type { InputCommand } from '@/input/command';
import type { TeamCall } from '@/league/match';
import { readOnlinePresets, saveOnlinePresets, type OnlinePresets } from './online-loadout';
import { socketUrl } from './account';
import {
  CLOSE, SEATS,
  type ClientMsg, type LobbyPlayer, type LobbyState, type MatchMode, type MatchResult, type MatchStart, type NetFrame,
  type PartyState, type ProfileView, type QueueMode, type QueueState, type ServerMsg,
} from './protocol';

export { SEATS };
export type { LobbyPlayer, LobbyState, MatchStart, NetFrame, SeatPlan, NetCall } from './protocol';

/** Floor for how far ahead this client schedules its commands. */
const DELAY = 6;
/** Start a little further ahead; the server's feedback tunes it from there. */
const START_LEAD = DELAY + 4;
/** Lead ceiling, ~0.5 s: past this the link is too poor to play on anyway. */
const MAX_LEAD = 30;
/** How far, ~1/3 s, to keep running on while frames are held up before assuming the server stopped. */
const MAX_STALL = 20;

const EMPTY: NetFrame = { inputs: [], calls: [], drops: [] };
/** JSON round trip, so the local copy of a command matches the one every peer receives bit for bit. */
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const emptyLobby = (): LobbyState => ({ code: '', hostId: '', players: [], customMoves: true });

export class Room {
  /** Lobby changes in a custom room. */
  onLobby: (s: LobbyState) => void = () => undefined;
  /** A match begins; `rejoined` when coming back into one already running (or resynced onto the server's). */
  onStart: (s: MatchStart, rejoined: boolean) => void = () => undefined;
  /** The match is over and the server sent everyone back. */
  onLobbyBack: () => void = () => undefined;
  /** The connection is gone. `retry` when it is worth reconnecting. */
  onClose: (reason: string, retry: boolean) => void = () => undefined;
  onDesync: (tick: number) => void = () => undefined;
  onSkipVote: (votes: number, need: number) => void = () => undefined;
  onSkipGo: () => void = () => undefined;
  onQueue: (q: QueueState | null, cooldownUntil?: number) => void = () => undefined;
  onParty: (p: PartyState | null) => void = () => undefined;
  /** The server's verdict on the match just played, and the player's profile after it. */
  onResult: (r: MatchResult, profile: ProfileView) => void = () => undefined;
  onRefuse: (reason: string) => void = () => undefined;

  state: LobbyState = emptyLobby();
  /** This player's id on the server ("u12"): the `peer` of their seat. */
  token = '';
  name = '';
  profile!: ProfileView;
  /** The server hosts every match; no browser is ever the hub. */
  readonly isHost = false;
  mode: MatchMode | null = null;
  queueState: QueueState | null = null;
  party: PartyState | null = null;
  lastResult: { result: MatchResult; profile: ProfileView } | null = null;

  private readonly presets = readOnlinePresets();
  private closed = false;
  /** Messages held until the screen has its handlers in place. */
  private held: ServerMsg[] | null = [];

  // Match state.
  private start: MatchStart | null = null;
  private readonly frames = new Map<number, NetFrame>();
  private latest = -1;
  /** The server's clock at its last frame, and when that frame came in. */
  private hostTick = -1;
  private hostAt = 0;
  private lead = START_LEAD;
  private lastSent = -1;
  private heldCall: TeamCall | undefined;
  private introSent = false;

  private constructor(private readonly ws: WebSocket) {}

  get myId(): string { return this.token; }
  get me(): LobbyPlayer | undefined { return this.state.players.find((p) => p.id === this.token); }
  /** This player owns the custom room: they change its settings and start it. */
  get isOwner(): boolean { return !!this.state.code && this.state.hostId === this.token; }
  presetFor(element: ElementId): Loadout | undefined { return this.presets[element]; }
  get allPresets(): OnlinePresets { return this.presets; }

  // ---------------------------------------------------------- connecting --

  /** Open the socket and log in with the saved session. Resolves once the server says welcome. */
  static connect(sessionToken: string): Promise<Room> {
    const url = socketUrl();
    if (!url) return Promise.reject(new Error('Online play is not set up for this copy of the game.'));
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try { ws = new WebSocket(url); } catch { reject(new Error('Could not reach the game server.')); return; }
      const room = new Room(ws);
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; ws.close(); reject(new Error('The game server did not answer.')); } }, 10000);
      ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', token: sessionToken } satisfies ClientMsg));
      ws.onmessage = (ev) => {
        let m: ServerMsg;
        try { m = JSON.parse(String(ev.data)) as ServerMsg; } catch { return; }
        if (!settled && m.type === 'welcome') {
          settled = true;
          clearTimeout(timer);
          room.token = m.you.id;
          room.name = m.you.name;
          room.profile = m.profile;
          resolve(room);
          return;
        }
        if (room.held) room.held.push(m); else room.dispatch(m);
      };
      ws.onclose = (ev) => {
        clearTimeout(timer);
        const auth = ev.code === CLOSE.auth;
        const reason = auth ? 'Please log in again.' : ev.code === CLOSE.replaced ? 'You signed in from another tab.' : ev.code === CLOSE.abuse ? `Disconnected: ${ev.reason || 'invalid messages'}.` : 'Lost connection to the game server.';
        if (!settled) { settled = true; reject(new Error(auth ? reason : 'Could not reach the game server. Check your connection.')); return; }
        room.shut(reason, !auth && ev.code !== CLOSE.replaced && ev.code !== CLOSE.abuse);
      };
      ws.onerror = () => undefined;
    });
  }

  /** The screen's handlers are set: deliver what arrived while it got ready. */
  ready(): void {
    const q = this.held;
    this.held = null;
    for (const m of q ?? []) this.dispatch(m);
  }

  leave(): void {
    if (this.closed) return;
    this.closed = true;
    this.ws.onclose = null;
    this.ws.close(1000);
  }

  private shut(reason: string, retry: boolean): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose(reason, retry);
  }

  get open(): boolean { return !this.closed; }

  private send(m: ClientMsg): void {
    if (!this.closed && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private dispatch(m: ServerMsg): void {
    switch (m.type) {
      case 'lobby': this.state = m.state; if (!this.start) this.onLobby(m.state); return;
      case 'roomGone': this.state = emptyLobby(); return;
      case 'start': this.mode = m.mode; this.beginMatch(m.start, false); return;
      case 'rejoin':
        if (m.from === 0) { this.mode = m.mode; if (m.state.code) this.state = m.state; this.beginMatch(m.start, true); }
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
        if (m.m < 1) this.lead = Math.min(MAX_LEAD, this.lead + Math.min(3, 1 - m.m));
        else if (m.m > 5) this.lead = Math.max(DELAY, this.lead - 1);
        return;
      case 'desync': this.onDesync(m.t); return;
      case 'skipVotes': this.onSkipVote(m.votes, m.need); return;
      case 'skipGo': this.onSkipGo(); return;
      case 'lobbyBack': this.endMatch(); this.onLobbyBack(); if (this.state.code) this.onLobby(this.state); return;
      case 'result': this.lastResult = { result: m.result, profile: m.profile }; this.profile = m.profile; this.onResult(m.result, m.profile); return;
      case 'queue': this.queueState = m.state; this.onQueue(m.state, m.cooldownUntil); return;
      case 'party': this.party = m.state; this.onParty(m.state); return;
      case 'refuse': this.onRefuse(m.reason); return;
      case 'kicked': this.onRefuse(m.reason); return;
      default:
    }
  }

  // -------------------------------------------------------------- rooms --

  /** Make a custom room, or join one by code. Resolves with its lobby, rejects with the server's reason. */
  createRoom(): Promise<LobbyState> { return this.awaitLobby({ type: 'room.create' }); }
  joinRoom(code: string): Promise<LobbyState> { return this.awaitLobby({ type: 'room.join', code: code.trim().toUpperCase() }); }

  private awaitLobby(m: ClientMsg): Promise<LobbyState> {
    return new Promise((resolve, reject) => {
      const lobby = this.onLobby, refuse = this.onRefuse, start = this.onStart;
      const done = () => { this.onLobby = lobby; this.onRefuse = refuse; this.onStart = start; clearTimeout(timer); };
      const timer = setTimeout(() => { done(); reject(new Error('The server did not answer.')); }, 10000);
      this.onLobby = (s) => { done(); resolve(s); this.onLobby(s); };
      this.onRefuse = (reason) => { done(); reject(new Error(reason)); };
      // Joining a room whose match we are seated in goes straight back into the match.
      this.onStart = (s, rejoined) => { done(); resolve(this.state); start(s, rejoined); };
      this.send(m);
    });
  }

  leaveRoom(): void { this.send({ type: 'room.leave' }); this.state = emptyLobby(); }

  /** Move to a free seat and/or change element. */
  pick(seat: number, element: ElementId): void { this.send({ type: 'pick', seat, element, loadout: this.presets[element] }); }

  equipMoves(element: ElementId, draft: Loadout): void {
    if (this.start) return;
    const loadout = normalizeLoadout(element, draft);
    this.presets[element] = loadout;
    saveOnlinePresets(this.presets);
    this.send({ type: 'loadout', element, loadout });
  }

  setNoAi(on: boolean): void { if (this.isOwner) this.send({ type: 'noAi', on }); }

  /** Why the owner can't start yet, if anything. */
  get blocker(): string | null {
    if (!this.state.noAi) return null;
    const home = this.state.players.filter((p) => p.seat < 3).length;
    return home && this.state.players.length - home ? null : 'With AI off, each side needs at least one player.';
  }

  begin(): void { if (this.isOwner) this.send({ type: 'begin' }); }

  /** The server sends everyone back after full time; nothing for a client to do. */
  backToLobby(): void { /* server-driven */ }

  // -------------------------------------------------------- queue, party --

  queue(mode: QueueMode, element: ElementId): void { this.send({ type: 'queue', mode, element, loadout: this.presets[element] }); }
  unqueue(): void { this.send({ type: 'unqueue' }); }
  partyCreate(element: ElementId): void { this.send({ type: 'party.create', element, loadout: this.presets[element] }); }
  partyJoin(code: string, element: ElementId): void { this.send({ type: 'party.join', code: code.trim().toUpperCase(), element, loadout: this.presets[element] }); }
  partyPick(element: ElementId): void { this.send({ type: 'party.pick', element, loadout: this.presets[element] }); }
  partyLeave(): void { this.send({ type: 'party.leave' }); }
  /** Remember a loadout for the queue screens (rooms send it with the pick). */
  savePreset(element: ElementId, draft: Loadout): Loadout {
    const loadout = normalizeLoadout(element, draft);
    this.presets[element] = loadout;
    saveOnlinePresets(this.presets);
    return loadout;
  }

  // -------------------------------------------------------------- match --

  get match(): MatchStart | null { return this.start; }
  get inMatch(): boolean { return !!this.start; }
  /** The local player's seat in the running match. */
  get seat(): number { return this.start ? this.start.seats.findIndex((s) => s.peer === this.token) : -1; }

  private beginMatch(start: MatchStart, rejoined: boolean): void {
    this.start = start;
    this.frames.clear();
    this.latest = -1;
    this.hostTick = -1;
    this.lead = START_LEAD;
    this.lastSent = -1;
    this.heldCall = undefined;
    this.introSent = false;
    this.onStart(start, rejoined);
  }

  private endMatch(): void {
    this.start = null;
    this.latest = -1;
    this.frames.clear();
  }

  /** Send the local player's command (and any team call) for tick `t`, the tick being predicted right now. */
  submit(t: number, cmd: InputCommand, call?: TeamCall): void {
    if (this.seat < 0) return;
    if (call) this.heldCall = call;
    if (t <= this.lastSent) return;
    const c = wire(cmd);
    // After a stall, repeat this command over a short gap so no tick goes missing.
    for (let k = this.lastSent < 0 ? t : Math.max(this.lastSent + 1, t - 30); k <= t; k++) {
      const withCall = k === t ? this.heldCall : undefined;
      this.send(withCall ? { type: 'in', t: k, cmd: c, call: withCall } : { type: 'in', t: k, cmd: c });
    }
    this.heldCall = undefined;
    this.lastSent = t;
  }

  /**
   * How many ticks past the newest agreed frame to predict: the lead the
   * server's feedback tunes, plus however far its clock has moved on while its
   * frames are in transit.
   */
  get ahead(): number {
    const host = this.hostTick + Math.min(MAX_STALL, (performance.now() - this.hostAt) / (1000 / 60));
    return host - this.latest + this.lead;
  }

  /** The newest agreed frame heard of. */
  get newest(): number { return this.latest; }

  /** Other players' commands are only known once agreed; prediction repeats their last one. */
  peek(_t: number, _seat: number): InputCommand | undefined { return undefined; }

  voteSkip(): void { this.send({ type: 'skip' }); }

  /** This screen's pre-match show ran out; the server starts the clock once everyone's has (or the vote passes). */
  introOver(): void {
    if (this.introSent || !this.start) return;
    this.introSent = true;
    this.send({ type: 'introDone' });
  }

  behind(t: number): number { return Math.max(0, this.latest - t); }

  /** The agreed frame for tick `t`, or undefined while still waiting. Consumed on read. */
  take(t: number): NetFrame | undefined {
    if (!this.start) return undefined;
    if (t < this.start.delay) return EMPTY;
    const f = this.frames.get(t);
    if (f) this.frames.delete(t);
    return f;
  }

  /** Report a checksum of the local world at tick `t`; the server compares it with its own. */
  hash(t: number, h: number): void { this.send({ type: 'hash', t, h }); }
}
