# ─────────────────────────────────────────────────────────────────────────────
# Dockerfile — API Heritia
# ─────────────────────────────────────────────────────────────────────────────
#
# Stratégie (Prisma v7 + CJS) :
#   1. prisma generate → src/generated/prisma/ (fichiers .ts originaux Prisma)
#   2. tsc compile src/ → dist/src/   (src/generated/ EXCLU de tsc)
#   3. runner copie dist/src/ + src/generated/ → dist/src/generated/ séparément
#
# Au runtime : dist/src/lib/prisma.js importe ./generated/prisma/client
# → Node.js charge /app/dist/src/generated/prisma/client.ts (fichiers originaux)
# → Pas de import.meta.url corrompu par tsc
#
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: Builder ──────────────────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma        ./prisma
COPY prisma.config.ts ./

ENV DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder"

# Génère le client dans src/generated/prisma/
RUN npx prisma generate --config prisma.config.ts

COPY tsconfig.json ./
COPY src           ./src

# tsc compile src/ → dist/src/  (src/generated/ exclu via tsconfig)
RUN npm run build


# ── Stage 2: Runner ───────────────────────────────────────────────────────────
FROM node:22-alpine AS runner

WORKDIR /app

RUN addgroup -g 1001 -S heritia && \
    adduser -S heritia -u 1001 -G heritia

COPY --from=builder --chown=heritia:heritia /app/node_modules              ./node_modules
COPY --from=builder --chown=heritia:heritia /app/dist                      ./dist
# Copie les fichiers .ts originaux Prisma (non compilés) dans dist/src/generated/
# pour que require("./generated/prisma/client") depuis dist/src/lib/prisma.js les trouve
COPY --from=builder --chown=heritia:heritia /app/src/generated             ./dist/src/generated
COPY --from=builder --chown=heritia:heritia /app/prisma                    ./prisma
COPY --from=builder --chown=heritia:heritia /app/package*.json             ./

USER heritia

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/src/server.js"]
