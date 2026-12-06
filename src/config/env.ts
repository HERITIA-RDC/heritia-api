// ─────────────────────────────────────────────────────────────────────────────
// src/config/env.ts — Validation des variables d'environnement au démarrage
// ─────────────────────────────────────────────────────────────────────────────
// Utilise Zod pour valider les env vars dès le boot.
// Si une variable requise manque → l'app crash immédiatement avec un message clair.
// Mieux vaut un crash au démarrage qu'un bug en runtime à minuit.
// ─────────────────────────────────────────────────────────────────────────────

import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  // Application
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(3001),
  API_PREFIX: z.string().default("/api/v1"),

  // Database
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid PostgreSQL URL"),
  HERITIA_DOCS_DATABASE_URL: z
    .string()
    .url("HERITIA_DOCS_DATABASE_URL must be a valid PostgreSQL URL"),

  // JWT
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),

  // CORS
  ALLOWED_ORIGINS: z.string().default("http://localhost:3001"),

  // Bcrypt
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),

  // Stockage privé des justificatifs administratifs
  ADMIN_ACCESS_DOCUMENT_STORAGE_DIR: z
    .string()
    .default("storage/admin-access"),
  PUBLIC_API_URL: z.string().url().optional(),
  PLAYER_EMAIL_WEBHOOK_URL: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().url().optional(),
  ),
  PLAYER_EMAIL_WEBHOOK_TOKEN: z.string().optional(),
  ADMIN_EMAIL_WEBHOOK_URL: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().url().optional(),
  ),
  ADMIN_EMAIL_WEBHOOK_TOKEN: z.string().optional(),
  ADMIN_PASSWORD_RESET_BASE_URL: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().url().optional(),
  ),
  PLAYER_DOCUMENT_STORAGE_DIR: z.string().default("storage/player-documents"),
});

// Parse et valide — crash si invalide
const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment variables:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

// Helper CORS — transforme "origin1,origin2" en tableau
export const getAllowedOrigins = (): string[] =>
  env.ALLOWED_ORIGINS.split(",").map((o) => o.trim());
