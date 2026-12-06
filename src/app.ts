// ─────────────────────────────────────────────────────────────────────────────
// src/app.ts — Configuration de l'application Express
// ─────────────────────────────────────────────────────────────────────────────
// Séparation app.ts / server.ts : permet de tester l'app sans démarrer le serveur.
// ─────────────────────────────────────────────────────────────────────────────

import express from "express";
import helmet from "helmet";
import cors from "cors";

import { env, getAllowedOrigins } from "./config/env.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { publicContentRouter } from "./modules/content/public-content.routes.js";
import { adminAccessRouter } from "./modules/admin-access/admin-access.routes.js";
import { mediaDirectory } from "./modules/content/media.routes.js";
import { sendError } from "./utils/response.js";
import { playerAuthRouter, playerRouter } from "./modules/player/player.routes.js";
import { playerPasswordRouter } from "./modules/player/player-password.routes.js";
import { ForbiddenError } from "./utils/errors.js";
import { prisma } from "./lib/prisma.js";
import { observeRequest } from "./middlewares/request-observability.js";

const app = express();
app.use(observeRequest);

// ── Sécurité ──────────────────────────────────────────────────────────────────
// Helmet configure les headers HTTP de sécurité (CSP, XSS, etc.)
app.use(helmet());

// CORS — origines autorisées depuis l'env
app.use(
  cors({
    origin: (origin, callback) => {
      // Autoriser les requêtes sans origin (Postman, curl, etc.) en dev
      if (!origin && env.NODE_ENV === "development") {
        return callback(null, true);
      }
      if (!origin || getAllowedOrigins().includes(origin)) {
        callback(null, true);
      } else {
        callback(new ForbiddenError(`Origine ${origin} non autorisée.`, "CORS_ORIGIN_FORBIDDEN"));
      }
    },
    credentials: true, // nécessaire pour les cookies si utilisés plus tard
  }),
);

// ── Parsing ───────────────────────────────────────────────────────────────────
app.use(express.json({ limit: "5mb" }));

app.use("/media", express.static(mediaDirectory, {
  index: false,
  dotfiles: "deny",
  maxAge: "1y",
  immutable: true,
  setHeaders(res) {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
  },
}));

// ── Health check ──────────────────────────────────────────────────────────────
// Utilisé par Docker HEALTHCHECK et les load balancers
app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
  });
});

// La disponibilité dépend de la base principale, utilisée par l'authentification.
// La base documentaire reste isolée de ce contrôle.
app.get("/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: "ready" });
  } catch (error) {
    const code = error instanceof Error && "code" in error
      ? String((error as Error & { code?: unknown }).code)
      : undefined;
    console.error(JSON.stringify({ event: "readiness_failed", code }));
    res.status(503).json({ status: "unavailable" });
  }
});

// ── Routes API ────────────────────────────────────────────────────────────────
const API = env.API_PREFIX; // "/api/v1"

app.use(`${API}/auth`, authRouter);
app.use(`${API}/admin`, adminRouter);
app.use(`${API}/content`, publicContentRouter);
app.use(`${API}/admin-access`, adminAccessRouter);
app.use(`${API}/player-auth`, playerAuthRouter);
app.use(`${API}/players`, playerRouter);
app.use(`${API}/auth/password`, playerPasswordRouter);
app.use(`${API}/player-auth/password`, playerPasswordRouter);

// D'autres modules seront montés ici au fur et à mesure :
// app.use(`${API}/heritage`, heritageRouter);
// app.use(`${API}/geography`, geographyRouter);
// app.use(`${API}/community`, communityRouter);

// ── 404 — Route non trouvée ───────────────────────────────────────────────────
app.use((_req, res) => {
  sendError(res, "Route not found", "NOT_FOUND", 404);
});

// ── Gestion centralisée des erreurs ──────────────────────────────────────────
// DOIT être le dernier middleware
app.use(errorHandler);

export { app };
