# ─────────────────────────────────────────────────────────────────────────────
# Dockerfile — API Heritia
# ─────────────────────────────────────────────────────────────────────────────
#
# STAGES:
#   1. deps    — dépendances de production uniquement
#   2. builder — compile TypeScript + génère le client Prisma v7
#   3. runner  — image finale légère (sans devDeps, sans src/)
#
# Build: docker build -t heritia-api .
# Run:   docker run -p 3000:3000 --env-file .env heritia-api
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: Dépendances prod ─────────────────────────────────────────────────
FROM node:20-alpine AS deps

WORKDIR /app

# Copier uniquement les manifestes — si package.json ne change pas,
# cette layer est réutilisée depuis le cache Docker (builds plus rapides)
COPY package.json package-lock.json* ./

RUN npm ci --omit=dev


# ── Stage 2: Build ────────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# devDeps incluses ici pour tsc + prisma CLI
COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json ./
COPY prisma7.config.ts ./
COPY prisma/ ./prisma/
COPY src/ ./src/

# Génère le client Prisma v7 dans src/generated/prisma/
RUN node node_modules/prisma/build/index.js generate

# Compile TypeScript → dist/
# Le script build copie aussi src/generated/ → dist/generated/ après tsc
# (le client Prisma v7 génère des imports sans .js qui cassent Node ESM si recompilés)
RUN npm run build


# ── Stage 3: Runner ───────────────────────────────────────────────────────────
FROM node:20-alpine AS runner

# Ne pas tourner en root
RUN addgroup -S heritia && adduser -S heritia -G heritia

WORKDIR /app

# Uniquement ce qui est nécessaire en prod :
#   • node_modules prod (sans devDeps)
#   • code compilé
#   • dossier prisma/ NON inclus — les migrations sont gérées par Dockerfile.migrate
COPY --from=deps    /app/node_modules ./node_modules
COPY --from=builder /app/dist         ./dist

ENV NODE_ENV=production
ENV PORT=3000

RUN chown -R heritia:heritia /app
USER heritia

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/server.js"]
