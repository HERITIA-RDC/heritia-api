// ─────────────────────────────────────────────────────────────────────────────
// src/middlewares/errorHandler.ts — Middleware de gestion centralisée des erreurs
// ─────────────────────────────────────────────────────────────────────────────
// Doit être le DERNIER middleware dans app.ts (après toutes les routes).
// Capture toutes les erreurs non gérées et les transforme en réponse JSON.
// ─────────────────────────────────────────────────────────────────────────────

import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/errors.js";
import { sendError } from "../utils/response.js";
import { env } from "../config/env.js";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err?.type === "entity.too.large") {
    sendError(res, "Le fichier dépasse la taille autorisée.", "MEDIA_TOO_LARGE", 413);
    return;
  }
  // ── 1. Erreurs Zod (validation des inputs) ────────────────────────────────
  if (err instanceof ZodError) {
    const messages = err.issues.map((issue) =>
      `${issue.path.join(".")}: ${issue.message}`,
    );
    sendError(res, messages.join(", "), "VALIDATION_ERROR", 400);
    return;
  }

  // ── 2. Erreurs métier connues (AppError et sous-classes) ──────────────────
  if (err instanceof AppError) {
    sendError(res, err.message, err.code, err.statusCode);
    return;
  }

  // ── 3. Erreur inattendue — log complet en dev, message générique en prod ──
  console.error("[Unhandled Error]", err);

  sendError(
    res,
    env.NODE_ENV === "development"
      ? (err as Error).message  // stack visible en dev
      : "An unexpected error occurred",
    "INTERNAL_ERROR",
    500,
  );
};
