# ─────────────────────────────────────────────────────────────────────────────
# Dockerfile — API Heritia
# ─────────────────────────────────────────────────────────────────────────────
#
# Stratégie (Prisma v7 + CJS) :
#   1. prisma generate → src/generated/prisma/ (fichiers .ts Prisma v7)
#   2. tsc compile src/ (src/generated/ inclus) → dist/src/
#
# CJS n'utilise pas import.meta.url — tsc peut compiler les fichiers Prisma
# sans problème. dist/src/generated/ est produit directement par tsc.
#
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: Builder ──────────────────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma        ./prisma
COPY prisma.config.ts ./

# env() dans prisma.config.ts valide que DATABASE_URL existe au chargement
# → placeholder requis au build-time (la vraie URL est injectée au runtime)
ENV DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder"

# Génère le client dans src/generated/prisma/
RUN npx prisma generate --config prisma.config.ts

COPY tsconfig.json ./
COPY src           ./src

# tsc compile src/ + src/generated/ → dist/src/
RUN npx tsc

# L'image d'exécution ne conserve que les dépendances nécessaires en production.
RUN npm prune --omit=dev


# ── Stage 2: Runner ───────────────────────────────────────────────────────────
FROM node:22-alpine AS runner

WORKDIR /app

RUN addgroup -g 1001 -S heritia && \
    adduser -S heritia -u 1001 -G heritia && \
    mkdir -p /app/media /app/storage/admin-access /app/storage/player-documents && \
    chown -R heritia:heritia /app/media /app/storage

COPY --from=builder --chown=heritia:heritia /app/node_modules  ./node_modules
COPY --from=builder --chown=heritia:heritia /app/dist          ./dist
COPY --from=builder --chown=heritia:heritia /app/prisma        ./prisma
COPY --from=builder --chown=heritia:heritia /app/package*.json ./

USER heritia

EXPOSE 3001

ENV NODE_ENV=production
ENV PORT=3001

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3001/ready || exit 1

CMD ["node", "dist/server.js"]
