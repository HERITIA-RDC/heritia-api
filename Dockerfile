# ─────────────────────────────────────────────────────────────────────────────
# Dockerfile — API Heritia
# ─────────────────────────────────────────────────────────────────────────────
#
# Pattern identique au product-catalog-service (Prisma v7 validé en prod) :
#   • module: commonjs — résout les imports sans extension nativement
#   • generated/ à la racine — copié dans le runner
#   • node dist/server.js — pas de tsx ni de flag expérimental
#
# STAGES:
#   1. builder — génère Prisma client + compile TypeScript
#   2. runner  — image finale légère
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: Builder ──────────────────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma  ./prisma
COPY prisma7.config.ts ./

# DATABASE_URL factice — prisma generate n'a pas besoin d'une vraie DB
ENV DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder"

RUN node node_modules/prisma/build/index.js generate

COPY tsconfig.json ./
COPY src ./src

RUN npm run build


# ── Stage 2: Runner ───────────────────────────────────────────────────────────
FROM node:22-alpine AS runner

WORKDIR /app

RUN addgroup -g 1001 -S heritia && \
    adduser -S heritia -u 1001 -G heritia

COPY --from=builder --chown=heritia:heritia /app/node_modules ./node_modules
COPY --from=builder --chown=heritia:heritia /app/dist        ./dist
COPY --from=builder --chown=heritia:heritia /app/generated   ./generated
COPY --from=builder --chown=heritia:heritia /app/prisma      ./prisma
COPY --from=builder --chown=heritia:heritia /app/package*.json ./

USER heritia

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/server.js"]
