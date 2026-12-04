/**
 * End to end over real WebSockets against a local server (clock sped up):
 *  1. Six headless clients register, queue ranked together and play a full
 *     match. One of them also runs the sim from the server's frames and reports
 *     hashes, which must never disagree. The result is recorded and RR moves.
 *  2. One client queues alone: after the bot-fill wait, five bots join, and the
 *     match is worth a quarter of the usual RR.
 */
export {};
process.env.SIM_SPEED ??= '10';
process.env.BOT_FILL_SECONDS ??= '2';
process.env.SIGNUPS_PER_HOUR ??= '100';

const { WebSocket } = await import('ws');
const { startServer } = await import('../src/index');
const { buildOnlineMatch, worldHash } = await import('@/net/online-match');
const { createRng, random } = await import('@/sim/rng');
const { ok, done } = await import('./check');
type ServerMsg = import('@/net/protocol').ServerMsg;
type MatchResult = import('@/net/protocol').MatchResult;
type NetFrame = import('@/net/protocol').NetFrame;

const server = await startServer({ port: 0, dbPath: ':memory:' });
const base = `http://127.0.0.1:${server.port}`;
const t0 = Date.now();

const post = async (path: string, body: unknown): Promise<{ token: string; profile: { id: number } }> => {
  const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json() as { token: string; profile: { id: number }; error?: string };
  if (!r.ok) throw new Error(j.error);
  return j;
};

class BotClient {
  ws!: InstanceType<typeof WebSocket>;
  result: MatchResult | null = null;
  desyncs = 0;
  hashes = 0;
  seat = -1;
  started = 0;
  private readonly rng = createRng(Math.floor(Math.random() * 1e9));
  private match: ReturnType<typeof buildOnlineMatch>['match'] | null = null;
  private readonly frames = new Map<number, NetFrame>();
  private applied = 0;
  private me = '';
  done!: Promise<MatchResult>;

  constructor(readonly name: string, readonly token: string, readonly verify: boolean) {}

  connect(): Promise<void> {
    this.ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    let resolveDone: (r: MatchResult) => void;
    this.done = new Promise((r) => { resolveDone = r; });
    return new Promise((resolve, reject) => {
      this.ws.on('open', () => this.send({ type: 'hello', token: this.token }));
      this.ws.on('error', reject);
      this.ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg;
        if (m.type === 'welcome') { this.me = m.you.id; resolve(); }
        else if (m.type === 'start') {
          this.started += 1;
          this.seat = m.start.seats.findIndex((s) => s.peer === this.me);
          if (this.verify) this.match = buildOnlineMatch(m.start).match;
          for (let t = 0; t < m.start.delay; t++) this.frames.set(t, { inputs: [], calls: [], drops: [] });
          this.send({ type: 'introDone' });
        } else if (m.type === 'frame') {
          const cmd = { moveX: random(this.rng) * 2 - 1, moveZ: random(this.rng) * 2 - 1, aimYaw: random(this.rng) * 6.28, buttons: random(this.rng) < 0.08 ? 1 << Math.floor(random(this.rng) * 4) : 0 };
          this.send({ type: 'in', t: m.t + 8, cmd });
          if (this.match) { this.frames.set(m.t, m.f); this.advance(); }
        } else if (m.type === 'desync') this.desyncs += 1;
        else if (m.type === 'result') { this.result = m.result; resolveDone(m.result); }
        else if (m.type === 'refuse') console.log(`  ${this.name} refused: ${m.reason}`);
      });
    });
  }

  /** Mirror of match-view applyFrame, for the hash check. */
  private advance(): void {
    const m = this.match!;
    for (let f = this.frames.get(this.applied); f; f = this.frames.get(this.applied)) {
      this.frames.delete(this.applied);
      for (const s of f.drops) m.dropToBot(s);
      for (const s of f.back ?? []) m.restoreHuman(s);
      for (const c of f.calls) m.call(m.world.fighters[c.seat].team ?? 0, c.order);
      m.tickWith(f.inputs);
      this.applied += 1;
      if (this.applied % 120 === 0) { this.hashes += 1; this.send({ type: 'hash', t: this.applied, h: worldHash(m.world) }); }
    }
  }

  send(m: unknown): void { this.ws.send(JSON.stringify(m)); }
}

const timeout = <T>(p: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timed out: ${what}`)), ms))]);

// ------------------------------------------------------------ six humans --
const names = ['Aang1', 'Kat2', 'Sok3', 'Top4', 'Zuk5', 'Suk6'];
const bots: BotClient[] = [];
for (const [i, n] of names.entries()) {
  const r = await post('/api/register', { name: n, password: `pass-${n}-word` });
  // Already placed, so this match moves visible RR (placements are covered by rating-check).
  const u = server.store.user(r.profile.id)!;
  server.store.saveStanding({ ...u, placements: 5, level: 9, rr: 50 });
  bots.push(new BotClient(n, r.token, i === 0));
}
await Promise.all(bots.map((b) => b.connect()));
for (const b of bots) b.send({ type: 'queue', mode: 'ranked', element: ['fire', 'water', 'earth', 'air'][bots.indexOf(b) % 4] });
const results = await timeout(Promise.all(bots.map((b) => b.done)), 180_000, 'six-player match');
const r6 = results[0];
console.log(`  6 humans: winner ${r6.winner}, score ${r6.score.join('-')}, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
ok(bots.every((b) => b.started === 1), 'every client got the match start');
ok(new Set(bots.map((b) => b.seat)).size === 6 && bots.every((b) => b.seat >= 0), 'six humans in six seats');
ok(r6.players.every((p) => p.human), 'no bots needed');
ok(r6.rrScale === 1, 'full RR with six humans');
ok(bots[0].hashes > 20 && bots[0].desyncs === 0, `client sim matched the server (${bots[0].hashes} hashes compared)`);
const rows = server.store.db.prepare('SELECT * FROM match_players WHERE match_id = ?').all(r6.matchId) as { user_id: number; rr_delta: number; won: number; team: number }[];
ok(rows.length === 6 && server.store.db.prepare('SELECT humans FROM matches WHERE id = ?').get(r6.matchId) !== undefined, 'match recorded with six player lines');
for (const b of bots) {
  const mine = b.result!.players.find((p) => p.seat === b.seat)!;
  const others = b.result!.players.filter((p) => p.seat !== b.seat);
  ok(mine.rrDelta !== undefined && others.every((p) => p.rrDelta === undefined), `${b.name} sees only their own RR`);
  if (r6.winner !== null) ok(mine.team === r6.winner ? mine.rrDelta! > 0 : mine.rrDelta! < 0, `${b.name}: RR ${mine.rrDelta} matches the result`);
}
const after = names.map((n) => server.store.userByName(n)!);
ok(after.every((u) => u.level * 100 + u.rr !== 9 * 100 + 50 || r6.winner === null), 'visible RR changed in the database');
ok(after.every((u) => u.wins + u.losses === (r6.winner === null ? 0 : 1)), 'win/loss recorded');
for (const b of bots) b.ws.close();

// --------------------------------------------------------- bot fill (1 human) --
const solo = await post('/api/register', { name: 'Lonely', password: 'lonely-pass' });
const su = server.store.user(solo.profile.id)!;
server.store.saveStanding({ ...su, placements: 5, level: 9, rr: 50 });
const one = new BotClient('Lonely', solo.token, true);
await one.connect();
const q0 = Date.now();
one.send({ type: 'queue', mode: 'ranked', element: 'water' });
const r1 = await timeout(one.done, 180_000, 'bot-fill match');
console.log(`  bot fill: match after ${'~'}${process.env.BOT_FILL_SECONDS}s wait, winner ${r1.winner}, ${((Date.now() - q0) / 1000).toFixed(1)}s total`);
ok(r1.players.filter((p) => p.human).length === 1 && r1.players.length === 6, 'five bots filled the seats');
ok(r1.rrScale === 0.25, 'quarter RR with one human');
const mine1 = r1.players.find((p) => p.seat === one.seat)!;
ok(Math.abs(mine1.rrDelta ?? 99) <= 10, `small RR change (${mine1.rrDelta})`);
ok(one.desyncs === 0, 'no desync in the bot match');
one.ws.close();

await server.close();
done('load-check');
process.exit(0);
