/**
 * Chi League game server: an HTTP API for accounts, profiles and the
 * leaderboard, and a WebSocket endpoint (/ws) for rooms, queues and matches.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer } from 'ws';
import { Auth, AuthError } from './auth';
import { CONFIG } from './config';
import { Store } from './db';
import { Hub } from './hub';

export interface Running { http: Server; hub: Hub; store: Store; auth: Auth; port: number; close(): Promise<void> }

const MAX_BODY = 4096;

const clientIp = (req: IncomingMessage): string => {
  if (CONFIG.trustProxy) {
    const fly = req.headers['fly-client-ip'];
    if (typeof fly === 'string' && fly) return fly;
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? '?';
};

const readBody = (req: IncomingMessage): Promise<Record<string, unknown>> => new Promise((resolve, reject) => {
  let size = 0;
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => {
    size += c.length;
    if (size > MAX_BODY) { reject(new AuthError('Request too large.', 413)); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    try {
      const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as unknown;
      resolve(typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
    } catch { reject(new AuthError('Bad JSON.')); }
  });
  req.on('error', reject);
});

const bearer = (req: IncomingMessage): string | undefined => {
  const h = req.headers.authorization;
  return typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7) : undefined;
};

export const startServer = (opts: { port?: number; dbPath?: string } = {}): Promise<Running> => {
  const store = new Store(opts.dbPath ?? CONFIG.dbPath);
  const auth = new Auth(store);
  const hub = new Hub(store, auth);
  const sweeper = setInterval(() => store.sweepSessions(), 3600_000);

  const cors = (req: IncomingMessage, res: ServerResponse): void => {
    const origin = req.headers.origin;
    if (CONFIG.origins.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
    else if (origin && CONFIG.origins.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  };

  const send = (res: ServerResponse, status: number, body: unknown): void => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  const route = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;
    if (req.method === 'GET' && (path === '/' || path === '/api/health')) { send(res, 200, { ok: true, ...hub.stats(), season: store.season }); return; }
    if (req.method === 'POST' && (path === '/api/register' || path === '/api/login')) {
      const body = await readBody(req);
      const name = String(body.name ?? '').trim();
      const password = String(body.password ?? '');
      const { token, user } = path === '/api/register' ? await auth.register(name, password, clientIp(req)) : await auth.login(name, password, clientIp(req));
      send(res, 200, { token, profile: store.profile(user) });
      return;
    }
    if (req.method === 'POST' && path === '/api/logout') {
      const t = bearer(req);
      if (t) auth.logout(t);
      send(res, 200, { ok: true });
      return;
    }
    if (req.method === 'GET' && path === '/api/me') {
      const u = auth.check(bearer(req));
      if (!u) { send(res, 401, { error: 'Please log in again.' }); return; }
      send(res, 200, { profile: store.profile(u), recent: store.recentMatches(u.id), seasons: store.history(u.id) });
      return;
    }
    if (req.method === 'GET' && path === '/api/leaderboard') {
      const offset = Math.max(0, Math.min(10_000, Math.floor(Number(url.searchParams.get('offset')) || 0)));
      send(res, 200, { season: store.season, entries: store.leaderboard(100, offset), offset });
      return;
    }
    const prof = /^\/api\/profile\/([A-Za-z0-9_]{3,16})$/.exec(path);
    if (req.method === 'GET' && prof) {
      const u = store.userByName(prof[1]);
      if (!u) { send(res, 404, { error: 'No such player.' }); return; }
      send(res, 200, { profile: store.profile(u), recent: store.recentMatches(u.id), seasons: store.history(u.id) });
      return;
    }
    send(res, 404, { error: 'Not found.' });
  };

  const http = createServer((req, res) => {
    cors(req, res);
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    route(req, res).catch((e: unknown) => {
      if (e instanceof AuthError) send(res, e.status, { error: e.message });
      else { console.error(e); send(res, 500, { error: 'Server error.' }); }
    });
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 64 * 1024 });
  wss.on('connection', (ws) => hub.connect(ws));

  return new Promise((resolve) => {
    http.listen(opts.port ?? CONFIG.port, () => {
      const addr = http.address();
      const port = typeof addr === 'object' && addr ? addr.port : CONFIG.port;
      resolve({
        http, hub, store, auth, port,
        close: () => new Promise<void>((done) => {
          clearInterval(sweeper);
          hub.close();
          wss.close();
          http.close(() => { store.close(); done(); });
          http.closeAllConnections();
        }),
      });
    });
  });
};

// Run directly (npm start), not when a test imports this file.
const direct = process.argv[1] && /index\.[tj]s$/.test(process.argv[1]);
if (direct) {
  void startServer().then((r) => {
    console.log(`Chi League server on :${r.port} (db ${CONFIG.dbPath}, season ${r.store.season}${CONFIG.simSpeed !== 1 ? `, sim x${CONFIG.simSpeed}` : ''})`);
    const stop = () => { void r.close().then(() => process.exit(0)); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
}
