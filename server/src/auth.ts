/**
 * Username + password accounts. Passwords are hashed with scrypt and a random
 * salt; sessions are opaque random tokens, and only their SHA-256 is stored, so
 * a leaked database holds no usable login.
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { CONFIG } from './config';
import type { Store, UserRow } from './db';
import { WindowLimiter } from './ratelimit';
import { NAME_RE, PASSWORD_MAX, PASSWORD_MIN } from './validate';

const scrypt = (pw: string, salt: Buffer, len: number, opts: ScryptOptions): Promise<Buffer> =>
  new Promise((resolve, reject) => scryptCb(pw, salt, len, opts, (err, key) => (err ? reject(err) : resolve(key))));

/** scrypt cost: N=2^15, r=8, p=1 (about 32 MB and a few tens of ms a hash). */
const PARAMS = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
const KEY_LEN = 64;

/** Stored as "scrypt$N$r$p$salt$hash", so the cost can be raised later without breaking old hashes. */
export const hashPassword = async (pw: string): Promise<string> => {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, KEY_LEN, PARAMS);
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), key.toString('base64')].join('$');
};

export const verifyPassword = async (pw: string, stored: string): Promise<boolean> => {
  const [kind, N, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), want.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: PARAMS.maxmem });
  return got.length === want.length && timingSafeEqual(got, want);
};

const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');

export class AuthError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** A dummy hash to verify against when the name is unknown, so a miss takes as long as a wrong password. */
let decoy: Promise<string> | null = null;

export class Auth {
  /** Per IP: login attempts, and sign-ups. Per name: failed logins (stops a spread-out guess at one account). */
  private readonly loginIp = new WindowLimiter(20, 10 * 60_000);
  private readonly loginName = new WindowLimiter(10, 10 * 60_000);
  private readonly signupIp = new WindowLimiter(CONFIG.signupsPerHour, 60 * 60_000);

  constructor(private readonly store: Store) {}

  async register(name: string, password: string, ip: string): Promise<{ token: string; user: UserRow }> {
    if (!this.signupIp.take(ip)) throw new AuthError('Too many new accounts from here. Try again later.', 429);
    if (typeof name !== 'string' || !NAME_RE.test(name)) throw new AuthError('Names are 3–16 letters, numbers or _.');
    if (typeof password !== 'string' || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      throw new AuthError(`Passwords are ${PASSWORD_MIN}–${PASSWORD_MAX} characters.`);
    }
    if (password.toLowerCase() === name.toLowerCase()) throw new AuthError('Your password cannot be your name.');
    if (this.store.userByName(name)) throw new AuthError('That name is taken.', 409);
    const pass = await hashPassword(password);
    let user: UserRow;
    try { user = this.store.createUser(name, pass); } catch { throw new AuthError('That name is taken.', 409); }
    return { token: this.issue(user.id), user };
  }

  async login(name: string, password: string, ip: string): Promise<{ token: string; user: UserRow }> {
    if (typeof name !== 'string' || typeof password !== 'string' || password.length > PASSWORD_MAX) throw new AuthError('Wrong name or password.', 401);
    const key = name.toLowerCase();
    if (!this.loginIp.take(ip) || !this.loginName.take(key)) throw new AuthError('Too many tries. Wait a few minutes.', 429);
    const user = this.store.userByName(name);
    const ok = user ? await verifyPassword(password, user.pass) : await verifyPassword(password, await (decoy ??= hashPassword('decoy-password')));
    if (!user || !ok) throw new AuthError('Wrong name or password.', 401);
    this.loginName.clear(key);
    return { token: this.issue(user.id), user };
  }

  private issue(userId: number): string {
    const token = randomBytes(32).toString('base64url');
    this.store.addSession(tokenHash(token), userId, Date.now() + CONFIG.sessionDays * 86_400_000);
    return token;
  }

  /** The account a token belongs to, if the session is live. */
  check(token: unknown): UserRow | undefined {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return undefined;
    const s = this.store.session(tokenHash(token));
    if (!s) return undefined;
    if (s.expires < Date.now()) { this.store.dropSession(tokenHash(token)); return undefined; }
    return this.store.user(s.user_id);
  }

  logout(token: string): void { this.store.dropSession(tokenHash(token)); }
}
