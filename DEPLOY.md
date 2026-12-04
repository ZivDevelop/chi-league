# Deploying the Chi League game server

The game (the browser client) stays on GitHub Pages. Online play goes through
the game server in `server/`, which you host on [Fly.io](https://fly.io). It
runs every online match, holds the accounts and the ranked ladder, and keeps
them in a SQLite file on a Fly volume.

You do these steps yourself; nothing here creates accounts or deploys for you.

## 1. One-time setup

1. Make a Fly.io account and install `flyctl`:
   ```powershell
   iwr https://fly.io/install.ps1 -useb | iex
   ```
2. Log in:
   ```powershell
   fly auth login
   ```
3. From the repository root (where `fly.toml` is), create the app without deploying yet. Keep the existing `fly.toml` when it asks:
   ```powershell
   fly launch --no-deploy --copy-config
   ```
   Pick an app name. If it differs from `chi-league-server`, it is written into `fly.toml`.
4. Create the volume for the database, in the same region as the app (`primary_region` in `fly.toml`):
   ```powershell
   fly volumes create chi_league_data --region ams --size 1
   ```
5. In `fly.toml`, set `ALLOWED_ORIGINS` to the address the game is served from, for example `https://your-name.github.io`. To allow several, separate them with commas.

## 2. Deploy

```powershell
fly deploy
```

Check it is up: `https://<app-name>.fly.dev/api/health` should answer `{"ok":true,...}`.

Keep the server to **one machine**. Matches and queues live in that machine's memory, and the SQLite file is on its volume. `fly.toml` already keeps one machine running. Don't `fly scale count` above 1.

## 3. Point the game at the server

1. On GitHub, open the repository's **Settings → Secrets and variables → Actions → Variables** and add `VITE_SERVER_URL` = `https://<app-name>.fly.dev`.
2. Push to `main`, or run the **Deploy to GitHub Pages** workflow by hand. The build bakes the address in.

A build without `VITE_SERVER_URL` still works offline. **Play Online** then says that online play isn't set up.

For the local launcher copy (`Chi League\game\`), build with the variable set:
```powershell
$env:VITE_SERVER_URL = "https://<app-name>.fly.dev"; npm run build
```

## Running things

- **Logs:**
  ```powershell
  fly logs
  ```
- **New ranked season.** This archives everyone's finish, resets visible ranks and starts placements again:
  ```powershell
  fly ssh console -C "sh -c 'cd /app/server && node_modules/.bin/tsx src/season-cli.ts'"
  ```
- **Back up the database:**
  ```powershell
  fly ssh sftp get /data/chi-league.db chi-league-backup.db
  ```
- **Review flags** (inhuman aim snaps, repeated invalid input, AFK). They are kept in the `flags` table:
  ```powershell
  fly ssh console -C "sh -c 'cd /app/server && node -e \"const D=require(\\\"better-sqlite3\\\");console.table(new D(\\\"/data/chi-league.db\\\").prepare(\\\"select * from flags order by id desc limit 50\\\").all())\"'"
  ```

## Settings (environment variables)

| Variable | Default | What it does |
|---|---|---|
| `PORT` | 8787 (8080 in Docker) | HTTP and WebSocket port |
| `DB_PATH` | `./data/chi-league.db` | SQLite file |
| `ALLOWED_ORIGINS` | `*` | Browser origins allowed to call the API |
| `BOT_FILL_SECONDS` | 30 | Queue wait before bots fill empty seats |
| `LEAVER_COOLDOWN_MINUTES` | 5 | Queue ban after leaving or going AFK |
| `AFK_SECONDS` | 40 | Idle input while alive in a live round before a player counts as AFK |
| `SESSION_DAYS` | 30 | How long a login lasts |
| `SIGNUPS_PER_HOUR` | 5 | New accounts per IP address per hour |

Rank names are placeholders (Tier 1 … Tier 7, Top 500). Rename them in `TIERS` / `TOP_500` in `src/net/ranks.ts`, then redeploy both the server and the game.

## Local development

```powershell
npm --prefix server install
```
```powershell
npm run server
```
```powershell
npm run dev
```

The dev client talks to `http://localhost:8787` by default. Run the server checks:
```powershell
npm --prefix server test
```
```powershell
npm --prefix server run test:load
```
