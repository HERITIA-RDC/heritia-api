# ─────────────────────────────────────────────────────────────────────────────
# Dockerfile — API Heritia
# ─────────────────────────────────────────────────────────────────────────────
#
# STAGES:
#   1. deps    — dépendances de production uniquement
#   2. builder — génère Prisma client + compile TypeScript → dist/
#   3. runner  — image finale (node dist/server.js)
#
# Pourquoi ça fonctionne maintenant :
#   src/generated/ n'est PAS exclu du tsconfig.json.
#   tsc compile donc le client Prisma (.ts → .js) dans dist/generated/.
#   Node.js trouve dist/generated/prisma/internal/class.js normalement.
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: Dépendances prod ─────────────────────────────────────────────────
FROM node:20-alpine AS deps

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev


# ── Stage 2: Build ────────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json    ./
COPY prisma7.config.ts ./
COPY prisma/           ./prisma/
COPY src/              ./src/

# Génère le client Prisma v7 dans src/generated/prisma/
RUN node node_modules/prisma/build/index.js generate

# tsc compile src/ → dist/ (src/generated/ inclus → dist/generated/ avec vrais .js)
RUN npm run build


# ── Stage 3: Runner ───────────────────────────────────────────────────────────
FROM node:20-alpine AS runner

RUN addgroup -S heritia && adduser -S heritia -G heritia

WORKDIR /app

COPY --from=deps    /app/node_modules ./node_modules
COPY --from=builder /app/dist         ./dist

ENV NODE_ENV=production
ENV PORT=3000

RUN chown -R heritia:heritia /app
USER heritia

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "--experimental-specifier-resolution=node", "dist/server.js"]
