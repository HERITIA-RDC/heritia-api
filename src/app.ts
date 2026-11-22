// ─────────────────────────────────────────────────────────────────────────────
// src/app.ts — Configuration de l'application Express
// ─────────────────────────────────────────────────────────────────────────────
// Séparation app.ts / server.ts : permet de tester l'app sans démarrer le serveur.
// ─────────────────────────────────────────────────────────────────────────────

import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";

import { env, getAllowedOrigins } from "./config/env.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { publicContentRouter } from "./modules/content/public-content.routes.js";
import { adminAccessRouter } from "./modules/admin-access/admin-access.routes.js";
import { mediaDirectory } from "./modules/content/media.routes.js";
import { sendError } from "./utils/response.js";

const app = express();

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
        callback(new Error(`CORS: Origin ${origin} not allowed`));
      }
    },
    credentials: true, // nécessaire pour les cookies si utilisés plus tard
  }),
);

// ── Parsing ───────────────────────────────────────────────────────────────────
app.use(express.json({ limit: "5mb" }));

// ── Logging ───────────────────────────────────────────────────────────────────
// "combined" en prod (format Apache), "dev" en développement (coloré)
app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev"));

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

// ── Routes API ────────────────────────────────────────────────────────────────
const API = env.API_PREFIX; // "/api/v1"

app.use(`${API}/auth`, authRouter);
app.use(`${API}/admin`, adminRouter);
app.use(`${API}/content`, publicContentRouter);
app.use(`${API}/admin-access`, adminAccessRouter);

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
