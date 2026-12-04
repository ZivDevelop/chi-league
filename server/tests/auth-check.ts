/** Accounts: hashing, sign-up rules, login, sessions and rate limits. */
import { Auth, hashPassword, verifyPassword } from '../src/auth';
import { Store } from '../src/db';
import { done, ok, rejects } from './check';

const store = new Store(':memory:');
const auth = new Auth(store);

const h = await hashPassword('correct horse');
ok(h.startsWith('scrypt$') && !h.includes('correct horse'), 'hash is scrypt and hides the password');
ok(await verifyPassword('correct horse', h), 'right password verifies');
ok(!(await verifyPassword('correct horsf', h)), 'wrong password fails');
ok(h !== (await hashPassword('correct horse')), 'salted: same password, different hash');
ok(!(await verifyPassword('x', 'md5$abc')), 'unknown hash kind fails');

await rejects(auth.register('ab', 'longenough', '1.1.1.1'), /3–16/, 'short name refused');
await rejects(auth.register('bad name!', 'longenough', '1.1.1.1'), /3–16/, 'odd characters refused');
await rejects(auth.register('Kya', 'short', '1.1.1.2'), /8–128/, 'short password refused');
await rejects(auth.register('Kyaaa', 'kyaaa', '1.1.1.2'), /8–128|name/, 'password = name refused');
const reg = await auth.register('Kya', 'waterfall99', '1.1.1.3');
ok(reg.token.length >= 40 && reg.user.name === 'Kya', 'register returns a token');
await rejects(auth.register('kya', 'whatever123', '1.1.1.4'), /taken/, 'names are unique ignoring case');

ok(auth.check(reg.token)?.id === reg.user.id, 'token resolves to the account');
ok(!auth.check('x'.repeat(43)), 'made-up token refused');
ok(!auth.check(42), 'non-string token refused');
const row = store.db.prepare('SELECT hash FROM sessions').get() as { hash: string };
ok(row.hash !== reg.token && row.hash.length === 64, 'only a token hash is stored');

const log = await auth.login('KYA', 'waterfall99', '2.2.2.2');
ok(log.user.id === reg.user.id, 'login is case-insensitive on the name');
await rejects(auth.login('Kya', 'wrongwrong', '2.2.2.2'), /Wrong name or password/, 'wrong password');
await rejects(auth.login('Nobody', 'wrongwrong', '2.2.2.2'), /Wrong name or password/, 'unknown name gives the same answer');

auth.logout(log.token);
ok(!auth.check(log.token), 'logout kills the session');
ok(!!auth.check(reg.token), 'other sessions survive');

store.db.prepare('UPDATE sessions SET expires = 0').run();
ok(!auth.check(reg.token), 'expired session refused');

// Ten failed logins on one name, from anywhere: the eleventh is throttled even with the right password.
for (let i = 0; i < 10; i++) await auth.login('Kya', 'nopenope1', `9.9.9.${i}`).catch(() => undefined);
await rejects(auth.login('Kya', 'waterfall99', '9.9.9.200'), /Too many/, 'per-name login throttle');
// Sign-ups: five an hour per address.
for (let i = 0; i < 5; i++) await auth.register(`Spam${i}`, 'password12', '7.7.7.7').catch(() => undefined);
await rejects(auth.register('Spam9', 'password12', '7.7.7.7'), /Too many/, 'per-address sign-up throttle');

done('auth-check');
