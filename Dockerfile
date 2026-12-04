# Chi League game server (server/). The server runs the game's own sim, so the
# image carries src/ too. Build from the repository root: `fly deploy`.
FROM node:24-slim AS deps
WORKDIR /app
# Build tools, in case better-sqlite3 has no prebuilt binary for this platform.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev

FROM node:24-slim
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/server/node_modules ./server/node_modules
COPY tsconfig.json package.json ./
COPY src ./src
COPY server ./server
WORKDIR /app/server
ENV NODE_ENV=production PORT=8080 DB_PATH=/data/chi-league.db
EXPOSE 8080
CMD ["node_modules/.bin/tsx", "src/index.ts"]
