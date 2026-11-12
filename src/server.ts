// ─────────────────────────────────────────────────────────────────────────────
// src/server.ts — Point d'entrée du serveur
// ─────────────────────────────────────────────────────────────────────────────
// Séparé de app.ts pour permettre les tests sans démarrer le port HTTP.
// ─────────────────────────────────────────────────────────────────────────────

import "dotenv/config"; // Charger .env AVANT tout import qui lit process.env
import { env } from "./config/env.js";
import { app } from "./app.js";
import { prisma, disconnectPrisma } from "./lib/prisma.js";
import {
  checkDocsDatabase,
  disconnectDocsDatabase,
} from "./lib/docs-database.js";

const PORT = env.PORT;

// ── Démarrage ─────────────────────────────────────────────────────────────────

async function bootstrap(): Promise<void> {
  try {
    // Vérifier la connexion DB avant d'accepter du trafic
    await Promise.all([
      prisma.$queryRaw`SELECT 1`,
      checkDocsDatabase(),
    ]);
    console.log("Bases API et documentaire connectées");

    const server = app.listen(PORT, () => {
      console.log(`🚀 Heritia API running on port ${PORT}`);
      console.log(`   Environment: ${env.NODE_ENV}`);
      console.log(`   API prefix:  ${env.API_PREFIX}`);
      console.log(`   Health:      http://localhost:${PORT}/health`);
    });

    // ── Graceful Shutdown ─────────────────────────────────────────────────────
    // En prod Docker, SIGTERM est envoyé par l'orchestrateur (Kubernetes, etc.)
    // avant d'arrêter le container. On termine proprement les requêtes en cours.
    const shutdown = async (signal: string) => {
      console.log(`\n${signal} received — shutting down gracefully...`);

      // Arrêter d'accepter de nouvelles connexions
      server.close(async () => {
        console.log("HTTP server closed");

        // Fermer la connexion DB proprement
        await Promise.all([
          disconnectPrisma(),
          disconnectDocsDatabase(),
        ]);
        console.log("Connexions aux bases fermées");

        process.exit(0);
      });

      // Forcer l'arrêt après 10s si des connexions trainent
      setTimeout(() => {
        console.error("Force shutdown after timeout");
        process.exit(1);
      }, 10_000);
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT")); // Ctrl+C en dev
  } catch (error) {
    console.error("❌ Failed to start server:", error);
    process.exit(1);
  }
}

bootstrap();
