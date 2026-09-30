// ─────────────────────────────────────────────────────────────────────────────
// prisma7.config.ts — Configuration Prisma v7
// ─────────────────────────────────────────────────────────────────────────────
// Prisma v7 : l'URL de connexion n'est plus dans schema.prisma.
// Ce fichier la fournit au CLI (migrate, generate, studio) via `datasource.url`.
// Le runtime (PrismaClient) la reçoit via le Driver Adapter dans src/lib/prisma.ts.
// ─────────────────────────────────────────────────────────────────────────────
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
