/**
 * Who is connected and what they are doing: custom rooms (invite codes, AI
 * fill), the ranked and unranked queues with parties, and the matches running.
 * One socket per account; a newer one replaces the old (a refresh, a second tab).
 */
import { WebSocket } from 'ws';
import { PLAYABLE_ELEMENTS, type ElementId, type Loadout } from '@/data/elements';
import { CLOSE, SEATS, type ClientMsg, type LobbyState, type MatchMode, type MatchStart, type PartyState, type QueueMode, type QueueState, type SeatPlan, type ServerMsg } from '@/net/protocol';
import type { Auth } from './auth';
import { CONFIG } from './config';
import type { Store, UserRow } from './db';
import { GameHost, seatId, type Link, type MatchSummary } from './game';
import { resultFor, settle } from './ranked';
import { TokenBucket } from './ratelimit';
import { isElement, sanitizeLoadout } from './validate';

const DELAY = 6;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code5 = (): string => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const randomElement = (): ElementId => PLAYABLE_ELEMENTS[Math.floor(Math.random() * PLAYABLE_ELEMENTS.length)];
/** Seconds after full time before players are sent back to the lobby or the menu. */
const RESULT_HOLD_MS = 4000;

export class Client implements Link {
  room: CustomRoom | null = null;
  party: Party | null = null;
  ticket: Ticket | null = null;
  game: GameHost | null = null;
  element: ElementId = 'fire';
  loadout: Loadout | undefined;
  /** Lobby and queue messages: plenty for a person clicking, not for a script. */
  readonly bucket = new TokenBucket(20, 40);
  bad = 0;

  constructor(readonly ws: WebSocket, public user: UserRow) {}

  get userId(): number { return this.user.id; }
  get id(): string { return seatId(this.user.id); }
  get name(): string { return this.user.name; }

  send(m: ServerMsg): void { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  kick(reason: string): void { this.send({ type: 'kicked', reason }); this.ws.close(CLOSE.abuse, reason.slice(0, 100)); }
}

// ------------------------------------------------------------------ rooms --

interface Member { userId: number; id: string; name: string; seat: number; element: ElementId; loadout?: Loadout; away?: boolean }

export class CustomRoom {
  readonly members: Member[] = [];
  noAi = false;
  game: GameHost | null = null;

  constructor(readonly code: string, public owner: number) {}

  state(): LobbyState {
    const owner = this.members.find((m) => m.userId === this.owner);
    return {
      code: this.code,
      hostId: owner?.id ?? '',
      players: this.members.map((m) => ({ id: m.id, token: m.id, name: m.name, seat: m.seat, element: m.element, loadout: m.loadout, away: m.away })),
      noAi: this.noAi,
      customMoves: true,
    };
  }

  freeSeat(): number | null {
    const taken = new Set(this.members.map((p) => p.seat));
    for (const s of [0, 3, 1, 4, 2, 5]) if (!taken.has(s)) return s;
    return null;
  }

  get blocker(): string | null {
    if (!this.noAi) return null;
    const home = this.members.filter((p) => p.seat < 3).length;
    return home && this.members.length - home ? null : 'With AI off, each side needs at least one player.';
  }
}

// ----------------------------------------------------------------- queue --

interface Entry { userId: number; name: string; element: ElementId; loadout?: Loadout; mmr: number }
export interface Ticket { mode: QueueMode; entries: Entry[]; since: number; mmr: number }

export class Party {
  readonly members: number[] = [];
  constructor(readonly code: string, public leader: number) {}
}

// ------------------------------------------------------------------- hub --

export class Hub {
  readonly clients = new Map<number, Client>();
  readonly rooms = new Map<string, CustomRoom>();
  readonly parties = new Map<string, Party>();
  readonly games = new Set<GameHost>();
  private queue: Ticket[] = [];
  private readonly matcher: ReturnType<typeof setInterval>;
  /** Fired after a match is settled (tests listen here). */
  onSettled: (summary: MatchSummary, matchId: number) => void = () => undefined;

  constructor(private readonly store: Store, private readonly auth: Auth) {
    this.matcher = setInterval(() => this.matchmake(), 1000);
  }

  close(): void {
    clearInterval(this.matcher);
    for (const g of this.games) g.stop();
    for (const c of this.clients.values()) c.ws.close();
  }

  // ------------------------------------------------------- connections --

  /** A socket's first message must be a hello with a live session token. */
  connect(ws: WebSocket): void {
    let client: Client | null = null;
    const timeout = setTimeout(() => { if (!client) ws.close(CLOSE.auth, 'No hello.'); }, 5000);
    ws.on('message', (data, binary) => {
      if (binary) { ws.close(CLOSE.abuse, 'Text only.'); return; }
      let msg: ClientMsg;
      try { msg = JSON.parse(data.toString()) as ClientMsg; } catch { if (client) this.misbehave(client); else ws.close(CLOSE.abuse, 'Bad JSON.'); return; }
      if (typeof msg !== 'object' || msg === null || typeof msg.type !== 'string') { if (client) this.misbehave(client); return; }
      if (!client) {
        if (msg.type !== 'hello') { ws.close(CLOSE.auth, 'Say hello first.'); return; }
        const user = this.auth.check(msg.token);
        if (!user) { ws.close(CLOSE.auth, 'Please log in again.'); return; }
        clearTimeout(timeout);
        client = this.welcome(ws, user);
        return;
      }
      this.handle(client, msg);
    });
    ws.on('close', () => { clearTimeout(timeout); if (client) this.gone(client); });
    ws.on('error', () => undefined);
  }

  private welcome(ws: WebSocket, user: UserRow): Client {
    const old = this.clients.get(user.id);
    const c = new Client(ws, user);
    if (old) {
      // The new socket takes over everything the old one had.
      c.room = old.room; c.party = old.party; c.ticket = old.ticket; c.game = old.game; c.element = old.element; c.loadout = old.loadout;
      old.room = old.party = null; old.ticket = null; old.game = null;
      old.ws.close(CLOSE.replaced, 'Signed in somewhere else.');
    }
    this.clients.set(user.id, c);
    // A player who dropped out of a match (or a room mid-match) is still seated there.
    c.game ??= [...this.games].find((g) => !g.done && g.seatOf(user.id) >= 0) ?? null;
    c.room ??= [...this.rooms.values()].find((r) => r.members.some((m) => m.userId === user.id)) ?? null;
    c.send({ type: 'welcome', you: { id: c.id, name: user.name }, profile: this.store.profile(user) });
    // Back into whatever was going on.
    if (c.game && !c.game.done) c.game.attach(c);
    if (c.room) { this.markAway(c.room, c.userId, false); this.publish(c.room); }
    if (c.party) this.publishParty(c.party);
    if (c.ticket) c.send({ type: 'queue', state: this.queueState(c.ticket) });
    return c;
  }

  private gone(c: Client): void {
    if (this.clients.get(c.userId) !== c) return; // replaced by a newer socket
    this.clients.delete(c.userId);
    if (c.game && !c.game.done) c.game.detach(c);
    if (c.ticket) this.unqueue(c.ticket);
    if (c.party) this.leaveParty(c);
    if (c.room) {
      if (c.room.game) { this.markAway(c.room, c.userId, true); this.publish(c.room); }
      else this.leaveRoom(c);
    }
  }

  private misbehave(c: Client): void {
    c.bad += 1;
    if (c.bad >= 200) c.kick('Too many invalid messages.');
  }

  private handle(c: Client, msg: ClientMsg): void {
    // Match traffic goes straight to the match, which has its own limits.
    if (msg.type === 'in' || msg.type === 'hash' || msg.type === 'skip' || msg.type === 'introDone') {
      if (c.game && !c.game.done) c.game.receive(c, msg as unknown as { type: string });
      return;
    }
    if (!c.bucket.take()) { this.misbehave(c); return; }
    switch (msg.type) {
      case 'room.create': return this.createRoom(c);
      case 'room.join': return this.joinRoom(c, msg.code);
      case 'room.leave': this.leaveRoom(c); return;
      case 'pick': return this.pick(c, msg.seat, msg.element, msg.loadout);
      case 'loadout': return this.setLoadout(c, msg.element, msg.loadout);
      case 'noAi': if (c.room && c.room.owner === c.userId && !c.room.game) { c.room.noAi = !!msg.on; this.publish(c.room); } return;
      case 'begin': return this.beginRoom(c);
      case 'queue': return this.enqueue(c, msg.mode, msg.element, msg.loadout);
      case 'unqueue': if (c.ticket) this.unqueue(c.ticket); return;
      case 'party.create': return this.createParty(c, msg.element, msg.loadout);
      case 'party.join': return this.joinParty(c, msg.code, msg.element, msg.loadout);
      case 'party.pick': return this.partyPick(c, msg.element, msg.loadout);
      case 'party.leave': this.leaveParty(c); return;
      default: this.misbehave(c);
    }
  }

  private busy(c: Client): string | null {
    if (c.game && !c.game.done) return 'You are in a match.';
    if (c.ticket) return 'Leave the queue first.';
    return null;
  }

  // ------------------------------------------------------------- rooms --

  private createRoom(c: Client): void {
    const why = this.busy(c) ?? (c.party ? 'Leave your party first.' : null);
    if (why) { c.send({ type: 'refuse', reason: why }); return; }
    if (c.room) this.leaveRoom(c);
    let code = code5();
    while (this.rooms.has(code)) code = code5();
    const room = new CustomRoom(code, c.userId);
    this.rooms.set(code, room);
    room.members.push({ userId: c.userId, id: c.id, name: c.name, seat: 0, element: c.element, loadout: c.loadout });
    c.room = room;
    this.publish(room);
  }

  private joinRoom(c: Client, raw: unknown): void {
    const code = String(raw ?? '').trim().toUpperCase().slice(0, 8);
    const room = this.rooms.get(code);
    if (!room) { c.send({ type: 'refuse', reason: `No room called ${code}.` }); return; }
    if (c.room === room) { this.publish(room); return; }
    const why = this.busy(c) ?? (c.party ? 'Leave your party first.' : null);
    if (why) { c.send({ type: 'refuse', reason: why }); return; }
    if (room.game) {
      // Mid-match: only someone who has a seat in it gets back in.
      if (room.game.seatOf(c.userId) < 0) { c.send({ type: 'refuse', reason: 'That room is in the middle of a match. Try again in a minute.' }); return; }
      if (c.room) this.leaveRoom(c);
      c.room = room;
      c.game = room.game;
      this.markAway(room, c.userId, false);
      room.game.attach(c);
      this.publish(room);
      return;
    }
    const seat = room.freeSeat();
    if (seat === null) { c.send({ type: 'refuse', reason: 'That room is full (6 players).' }); return; }
    if (c.room) this.leaveRoom(c);
    const element = PLAYABLE_ELEMENTS[seat % PLAYABLE_ELEMENTS.length];
    room.members.push({ userId: c.userId, id: c.id, name: c.name, seat, element, loadout: c.element === element ? c.loadout : undefined });
    c.room = room;
    this.publish(room);
  }

  private leaveRoom(c: Client): void {
    const room = c.room;
    if (!room) return;
    c.room = null;
    if (room.game && !room.game.done) {
      // Leaving mid-match: the AI keeps the bender.
      if (c.game === room.game) { room.game.detach(c); c.game = null; }
      this.markAway(room, c.userId, true);
      this.publish(room);
      return;
    }
    room.members.splice(room.members.findIndex((m) => m.userId === c.userId), 1);
    if (!room.members.length) { this.rooms.delete(room.code); return; }
    if (room.owner === c.userId) room.owner = room.members[0].userId;
    this.publish(room);
  }

  private markAway(room: CustomRoom, userId: number, away: boolean): void {
    const m = room.members.find((x) => x.userId === userId);
    if (m) m.away = away || undefined;
  }

  private publish(room: CustomRoom): void {
    const state = room.state();
    for (const m of room.members) { const cl = this.clients.get(m.userId); if (cl?.room === room) cl.send({ type: 'lobby', state }); }
  }

  private pick(c: Client, seat: unknown, element: unknown, loadout: unknown): void {
    const room = c.room;
    if (!room || room.game || !isElement(element)) return;
    const me = room.members.find((m) => m.userId === c.userId);
    if (!me) return;
    if (Number.isInteger(seat) && (seat as number) >= 0 && (seat as number) < SEATS && !room.members.some((m) => m !== me && m.seat === seat)) me.seat = seat as number;
    if (element !== me.element) { me.element = element; me.loadout = sanitizeLoadout(element, loadout); }
    c.element = me.element;
    c.loadout = me.loadout;
    this.publish(room);
  }

  private setLoadout(c: Client, element: unknown, loadout: unknown): void {
    if (!isElement(element)) return;
    const clean = sanitizeLoadout(element, loadout);
    if (!clean) return;
    c.element = element;
    c.loadout = clean;
    const room = c.room;
    const me = room?.members.find((m) => m.userId === c.userId);
    if (room && me && !room.game && me.element === element) { me.loadout = clean; this.publish(room); }
  }

  private beginRoom(c: Client): void {
    const room = c.room;
    if (!room || room.owner !== c.userId || room.game || room.blocker) return;
    const seats: (SeatPlan | null)[] = Array.from({ length: SEATS }, (_, s) => {
      const p = room.members.find((m) => m.seat === s);
      const team = (s < 3 ? 0 : 1) as 0 | 1;
      if (p) return { element: p.element, name: p.name, peer: p.id, team, loadout: p.loadout };
      return room.noAi ? null : { element: randomElement(), name: null, peer: null, team };
    });
    const plan = seats.filter((s): s is SeatPlan => s !== null);
    const users = plan.map((s) => room.members.find((m) => m.id === s.peer)?.userId ?? null);
    const game = this.launch('custom', plan, users, () => room.state());
    room.game = game;
  }

  // ------------------------------------------------------------- queue --

  private queueState(t: Ticket): QueueState {
    return { mode: t.mode, since: t.since, partySize: t.entries.length, searching: this.queue.filter((q) => q.mode === t.mode).reduce((n, q) => n + q.entries.length, 0) };
  }

  private enqueue(c: Client, mode: unknown, element: unknown, loadout: unknown): void {
    if (mode !== 'ranked' && mode !== 'unranked') return;
    if (!isElement(element)) return;
    const why = this.busy(c) ?? (c.room ? 'Leave the room first.' : null);
    if (why) { c.send({ type: 'refuse', reason: why }); return; }
    if (c.party && c.party.leader !== c.userId) { c.send({ type: 'refuse', reason: 'Only the party leader can start the search.' }); return; }
    c.element = element;
    c.loadout = sanitizeLoadout(element, loadout);
    const members = c.party ? c.party.members.map((id) => this.clients.get(id)).filter((x): x is Client => !!x) : [c];
    const now = Date.now();
    for (const m of members) {
      const u = this.store.user(m.userId);
      if (!u) return;
      m.user = u;
      if (u.cooldown_until > now) {
        const who = m === c ? 'You left a match' : `${m.name} left a match`;
        c.send({ type: 'refuse', reason: `${who} and can search again in ${Math.ceil((u.cooldown_until - now) / 60000)} min.` });
        c.send({ type: 'queue', state: null, cooldownUntil: u.cooldown_until });
        return;
      }
      if (m.game && !m.game.done) { c.send({ type: 'refuse', reason: `${m.name} is still in a match.` }); return; }
    }
    const entries: Entry[] = members.map((m) => ({ userId: m.userId, name: m.name, element: m.element, loadout: m.loadout, mmr: m.user.mmr }));
    const ticket: Ticket = { mode, entries, since: now, mmr: entries.reduce((s, e) => s + e.mmr, 0) / entries.length };
    this.queue.push(ticket);
    for (const m of members) { m.ticket = ticket; }
    this.tellTicket(ticket);
    this.matchmake();
  }

  private tellTicket(t: Ticket, state: QueueState | null = this.queueState(t)): void {
    for (const e of t.entries) this.clients.get(e.userId)?.send({ type: 'queue', state });
  }

  private unqueue(t: Ticket): void {
    this.queue = this.queue.filter((q) => q !== t);
    for (const e of t.entries) { const cl = this.clients.get(e.userId); if (cl?.ticket === t) cl.ticket = null; }
    this.tellTicket(t, null);
  }

  /**
   * Oldest search first: gather searches close enough in rating (the window
   * widens the longer it waits) until six humans; after the bot-fill wait, go
   * with whoever is there and let bots take the rest.
   */
  matchmake(): void {
    const now = Date.now();
    for (const mode of ['ranked', 'unranked'] as const) {
      for (;;) {
        const pool = this.queue.filter((q) => q.mode === mode).sort((a, b) => a.since - b.since);
        if (!pool.length) break;
        const anchor = pool[0];
        const waited = (now - anchor.since) / 1000;
        const window = mode === 'ranked' ? 150 + 15 * waited : Infinity;
        const pick: Ticket[] = [anchor];
        for (const t of pool.slice(1)) {
          if (Math.abs(t.mmr - anchor.mmr) > window) continue;
          if (split([...pick, t])) pick.push(t);
          if (pick.reduce((n, p) => n + p.entries.length, 0) === SEATS) break;
        }
        const humans = pick.reduce((n, p) => n + p.entries.length, 0);
        if (humans < SEATS && waited < CONFIG.botFillSeconds) break;
        this.startQueued(mode, pick);
      }
      for (const t of this.queue) if (t.mode === mode) this.tellTicket(t);
    }
  }

  private startQueued(mode: QueueMode, pick: Ticket[]): void {
    this.queue = this.queue.filter((q) => !pick.includes(q));
    const teams = split(pick)!;
    const seats: SeatPlan[] = [];
    const users: (number | null)[] = [];
    for (const team of [0, 1] as const) {
      const entries = teams[team].flatMap((t) => t.entries);
      for (let k = 0; k < 3; k++) {
        const e = entries[k];
        if (e) { seats.push({ element: e.element, name: e.name, peer: seatId(e.userId), team, loadout: e.loadout }); users.push(e.userId); }
        else { seats.push({ element: randomElement(), name: null, peer: null, team }); users.push(null); }
      }
    }
    for (const t of pick) for (const e of t.entries) { const cl = this.clients.get(e.userId); if (cl) { cl.ticket = null; cl.send({ type: 'queue', state: null }); } }
    const lobby: LobbyState = { code: '', hostId: '', players: [], customMoves: true };
    this.launch(mode, seats, users, () => lobby);
  }

  // ----------------------------------------------------------- parties --

  private publishParty(p: Party): void {
    const state: PartyState = {
      code: p.code,
      leader: seatId(p.leader),
      members: p.members.map((id) => { const cl = this.clients.get(id); return { id: seatId(id), name: cl?.name ?? '?', element: cl?.element ?? 'fire', loadout: cl?.loadout }; }),
    };
    for (const id of p.members) this.clients.get(id)?.send({ type: 'party', state });
  }

  private createParty(c: Client, element: unknown, loadout: unknown): void {
    const why = this.busy(c) ?? (c.room ? 'Leave the room first.' : null);
    if (why) { c.send({ type: 'refuse', reason: why }); return; }
    if (c.party) this.leaveParty(c);
    if (isElement(element)) { c.element = element; c.loadout = sanitizeLoadout(element, loadout); }
    let code = code5();
    while (this.parties.has(code)) code = code5();
    const p = new Party(code, c.userId);
    p.members.push(c.userId);
    this.parties.set(code, p);
    c.party = p;
    this.publishParty(p);
  }

  private joinParty(c: Client, raw: unknown, element: unknown, loadout: unknown): void {
    const code = String(raw ?? '').trim().toUpperCase().slice(0, 8);
    const p = this.parties.get(code);
    if (!p) { c.send({ type: 'refuse', reason: `No party called ${code}.` }); return; }
    if (c.party === p) { this.publishParty(p); return; }
    const why = this.busy(c) ?? (c.room ? 'Leave the room first.' : null);
    if (why) { c.send({ type: 'refuse', reason: why }); return; }
    if (p.members.length >= 3) { c.send({ type: 'refuse', reason: 'That party is full (3 players).' }); return; }
    const leader = this.clients.get(p.leader);
    if (leader?.ticket) { c.send({ type: 'refuse', reason: 'That party is already searching.' }); return; }
    if (c.party) this.leaveParty(c);
    if (isElement(element)) { c.element = element; c.loadout = sanitizeLoadout(element, loadout); }
    p.members.push(c.userId);
    c.party = p;
    this.publishParty(p);
  }

  private partyPick(c: Client, element: unknown, loadout: unknown): void {
    if (!isElement(element)) return;
    c.element = element;
    c.loadout = sanitizeLoadout(element, loadout);
    if (c.party) this.publishParty(c.party);
  }

  private leaveParty(c: Client): void {
    const p = c.party;
    if (!p) return;
    c.party = null;
    // A party that changes shape stops searching.
    const leader = this.clients.get(p.leader);
    if (leader?.ticket) this.unqueue(leader.ticket);
    p.members.splice(p.members.indexOf(c.userId), 1);
    c.send({ type: 'party', state: null });
    if (!p.members.length) { this.parties.delete(p.code); return; }
    if (p.leader === c.userId) p.leader = p.members[0];
    this.publishParty(p);
  }

  // ----------------------------------------------------------- matches --

  private launch(mode: MatchMode, seats: SeatPlan[], users: (number | null)[], lobby: () => LobbyState): GameHost {
    const start: MatchStart = { seed: Math.floor(Math.random() * 2 ** 31), delay: DELAY, seats };
    const game = new GameHost({
      start, mode, users, lobby,
      speed: CONFIG.simSpeed,
      afkSeconds: CONFIG.afkSeconds,
      onDone: (g, summary) => this.finished(g, summary),
    });
    this.games.add(game);
    for (const id of users) {
      if (id === null) continue;
      const cl = this.clients.get(id);
      if (!cl) continue;
      cl.game = game;
      game.attach(cl);
    }
    return game;
  }

  private finished(game: GameHost, summary: MatchSummary): void {
    let settled;
    try { settled = settle(this.store, summary, CONFIG.leaverCooldownMinutes * 60_000); } catch (e) { console.error('settle failed', e); }
    if (settled) {
      for (const [userId, mine] of settled.perUser) {
        const cl = this.clients.get(userId);
        if (cl) { cl.user = this.store.user(userId) ?? cl.user; cl.send({ type: 'result', result: resultFor(settled.result, mine.seat), profile: mine.profile }); }
      }
      this.onSettled(summary, settled.matchId);
    }
    setTimeout(() => {
      this.games.delete(game);
      game.tell({ type: 'lobbyBack' });
      for (const s of game.seats) {
        if (s.user === null) continue;
        const cl = this.clients.get(s.user);
        if (cl?.game === game) cl.game = null;
      }
      const room = [...this.rooms.values()].find((r) => r.game === game);
      if (room) {
        room.game = null;
        // Whoever never came back gives their seat up.
        for (const m of [...room.members]) {
          const cl = this.clients.get(m.userId);
          if (m.away || !cl || cl.room !== room) room.members.splice(room.members.indexOf(m), 1);
        }
        if (!room.members.length) this.rooms.delete(room.code);
        else { if (!room.members.some((m) => m.userId === room.owner)) room.owner = room.members[0].userId; this.publish(room); }
      }
    }, RESULT_HOLD_MS / Math.max(1, CONFIG.simSpeed));
  }

  stats(): { online: number; games: number; searching: number; rooms: number } {
    return { online: this.clients.size, games: this.games.size, searching: this.queue.reduce((n, q) => n + q.entries.length, 0), rooms: this.rooms.size };
  }
}

/**
 * Two sides of at most three humans each, every party kept together, as even
 * in rating as possible (bots count as 1500). Null when no split fits.
 */
export const split = (tickets: Ticket[]): [Ticket[], Ticket[]] | null => {
  let best: [Ticket[], Ticket[]] | null = null;
  let bestGap = Infinity;
  const n = tickets.length;
  for (let mask = 0; mask < 1 << n; mask++) {
    const a: Ticket[] = [];
    const b: Ticket[] = [];
    tickets.forEach((t, i) => ((mask >> i) & 1 ? b : a).push(t));
    const size = (side: Ticket[]) => side.reduce((s, t) => s + t.entries.length, 0);
    if (size(a) > 3 || size(b) > 3) continue;
    const sum = (side: Ticket[]) => side.reduce((s, t) => s + t.entries.reduce((x, e) => x + e.mmr, 0), 0) + (3 - size(side)) * 1500;
    const gap = Math.abs(sum(a) - sum(b));
    if (gap < bestGap) { bestGap = gap; best = [a, b]; }
  }
  return best;
};
