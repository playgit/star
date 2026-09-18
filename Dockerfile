# syntax=docker/dockerfile:1

# ---- deps: install node_modules (compiles better-sqlite3 for linux) ----
FROM node:22-slim AS deps
WORKDIR /app
# Build toolchain for the better-sqlite3 native addon.
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# node:22-slim ships npm 10.9.x, which chokes on bundleDependencies of optional
# packages (@tailwindcss/oxide-wasm32-wasi -> @emnapi/*) during `npm ci`.
RUN npm install -g npm@11 && npm ci

# ---- build: produce the standalone server bundle ----
FROM node:22-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build
# Smoke-test sqlite-vec: the linux binary loads under this glibc, and the tracing include in
# next.config.ts copied the platform package into the standalone bundle. Without it the
# server starts fine and semantic search silently turns itself off.
RUN node -e "const D=require('better-sqlite3'),v=require('sqlite-vec');const db=new D(':memory:');v.load(db);console.log('sqlite-vec',db.prepare('select vec_version() v').get().v)" \
  && test -f .next/standalone/node_modules/sqlite-vec-linux-$(node -p process.arch)/vec0.so

# ---- runner: minimal image, no build toolchain ----
FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    STAR_DB_PATH=/app/data/star.db \
    STAR_READONLY=1
# The DB itself is NOT baked in — it is bind-mounted at /app/data (shipped from
# the laptop via scripts/push-db.sh).
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["node", "server.js"]
