// ─────────────────────────────────────────────────────────────────────────────
// src/lib/prisma.ts — Singleton Prisma Client (Prisma v7)
// ─────────────────────────────────────────────────────────────────────────────
//
// PRISMA v7 : le Driver Adapter est OBLIGATOIRE.
// On utilise @prisma/adapter-pg avec le pool de connexions pg pour la prod.
//
// Pattern singleton : évite de créer plusieurs instances en dev avec tsx watch
// (hot-reload crée de nouvelles instances à chaque changement sinon).
// ─────────────────────────────────────────────────────────────────────────────

import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient } from "../generated/prisma/client";

// ── Création du pool de connexions PostgreSQL ─────────────────────────────────
// pg.Pool gère les connexions réutilisables — essentiel en prod Docker
const pool = new pg.Pool({
  connectionString: process.env["DATABASE_URL"],
  // Limites adaptées à une API REST (ajuster selon la charge)
  max: 10,              // max connexions simultanées
  idleTimeoutMillis: 30_000,  // fermer les connexions inactives après 30s
  connectionTimeoutMillis: 5_000, // timeout si pas de connexion dispo
});

// Un pool pg émet ses erreurs de connexions inactives hors des requêtes.
// Sans écouteur, EventEmitter arrête le processus Node.
pool.on("error", (error) => {
  const code = error instanceof Error && "code" in error
    ? String((error as Error & { code?: unknown }).code)
    : undefined;
  console.error("Connexion PostgreSQL API interrompue", { code });
});

// ── Driver Adapter Prisma v7 ──────────────────────────────────────────────────
const adapter = new PrismaPg(pool);

// ── Singleton global (pattern recommandé pour dev avec hot-reload) ────────────
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
    log:
      process.env["NODE_ENV"] === "development"
        ? ["query", "warn", "error"] // log SQL en dev pour debug
        : ["warn", "error"],          // log minimal en prod
  });

// Réutiliser l'instance entre les hot-reloads en dev
if (process.env["NODE_ENV"] !== "production") {
  globalForPrisma.prisma = prisma;
}

// ── Gestion propre de la fermeture ───────────────────────────────────────────
// Appelé depuis server.ts lors du graceful shutdown
export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
  await pool.end();
}
