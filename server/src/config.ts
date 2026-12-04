/** Everything the server reads from its environment, in one place. */
const num = (name: string, fallback: number): number => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && process.env[name] !== '' && process.env[name] !== undefined ? v : fallback;
};

export const CONFIG = {
  port: num('PORT', 8787),
  /** SQLite file. On Fly.io this lives on the mounted volume (/data). ":memory:" for tests. */
  dbPath: process.env.DB_PATH ?? './data/chi-league.db',
  /** Browser origins allowed to call the HTTP API, comma separated; "*" allows any. */
  origins: (process.env.ALLOWED_ORIGINS ?? '*').split(',').map((s) => s.trim()).filter(Boolean),
  /** Seconds a ranked or unranked search waits for humans before bots take the empty seats. */
  botFillSeconds: num('BOT_FILL_SECONDS', 30),
  /** Test only: the match clock runs this many times faster than real time. */
  simSpeed: num('SIM_SPEED', 1),
  /** How long a session token stays valid. */
  sessionDays: num('SESSION_DAYS', 30),
  /** A leaver or AFK player may not queue again for this long. */
  leaverCooldownMinutes: num('LEAVER_COOLDOWN_MINUTES', 5),
  /** Seconds of idle input (while alive and the round is live) before a seat counts as AFK. */
  afkSeconds: num('AFK_SECONDS', 40),
  /** New accounts allowed per address per hour. */
  signupsPerHour: num('SIGNUPS_PER_HOUR', 5),
  /** Trust X-Forwarded-For / Fly-Client-IP for rate limits (true behind Fly's proxy). */
  trustProxy: process.env.TRUST_PROXY === '1' || !!process.env.FLY_APP_NAME,
} as const;
