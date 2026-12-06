// ─────────────────────────────────────────────────────────────────────────────
// src/server.ts — Point d'entrée du serveur
// ─────────────────────────────────────────────────────────────────────────────
// Séparé de app.ts pour permettre les tests sans démarrer le port HTTP.
// ─────────────────────────────────────────────────────────────────────────────

import "dotenv/config"; // Charger .env AVANT tout import qui lit process.env
import { env } from "./config/env.js";
import { app } from "./app.js";
import { prisma, disconnectPrisma } from "./lib/prisma.js";
import { disconnectDocsDatabase } from "./lib/docs-database.js";

const PORT = env.PORT;

// ── Démarrage ─────────────────────────────────────────────────────────────────

async function bootstrap(): Promise<void> {
  try {
    // La base API est indispensable. La base documentaire est vérifiée par ses
    // propres routes et ne doit pas empêcher la connexion des joueurs.
    await prisma.$queryRaw`SELECT 1`;
    console.log("Base API connectée");

    const server = app.listen(PORT, () => {
      console.log(`🚀 Heritia API running on port ${PORT}`);
      console.log(`   Environment: ${env.NODE_ENV}`);
      console.log(`   API prefix:  ${env.API_PREFIX}`);
      console.log(`   Health:      http://localhost:${PORT}/health`);
    });
    server.on("error", (error) => {
      console.error("Échec du serveur HTTP", error);
      process.exit(1);
    });

    // Terminer une seule fois, même si plusieurs signaux arrivent ensemble.
    let stopping = false;
    const shutdown = (signal: string) => {
      if (stopping) return;
      stopping = true;
      console.log(`Arrêt API demandé : ${signal}`);
      const timeout = setTimeout(() => {
        console.error("Délai d'arrêt API dépassé");
        process.exit(1);
      }, 10_000);
      server.close((httpError) => {
        void Promise.allSettled([
          disconnectPrisma(),
          disconnectDocsDatabase(),
        ]).then((results) => {
          clearTimeout(timeout);
          const failed = Boolean(httpError) || results.some((result) => result.status === "rejected");
          console.log(failed ? "Arrêt API avec erreur" : "Connexions API fermées");
          process.exit(failed ? 1 : 0);
        });
      });
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  } catch (error) {
    const code = error instanceof Error && "code" in error
      ? String((error as Error & { code?: unknown }).code)
      : undefined;
    console.error("Démarrage API impossible", { kind: error instanceof Error ? error.name : "UnknownError", code });
    process.exit(1);
  }
}

bootstrap();
