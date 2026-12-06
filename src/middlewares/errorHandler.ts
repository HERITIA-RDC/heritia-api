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

  const dependencyCode = err instanceof Error && "code" in err
    ? String((err as Error & { code?: unknown }).code)
    : undefined;
  if (dependencyCode && [
    "P1001", "P1002", "P1008", "P1017", "P2024",
    "ECONNREFUSED", "ETIMEDOUT", "57P01", "08006",
  ].includes(dependencyCode)) {
    console.error(JSON.stringify({
      at: new Date().toISOString(),
      event: "dependency_unavailable",
      requestId: res.locals.requestId,
      dependency: "postgresql_api",
      code: dependencyCode,
    }));
    sendError(res, "Le service est temporairement indisponible. Réessayez plus tard.", "DATABASE_UNAVAILABLE", 503);
    return;
  }

  // ── 3. Erreur inattendue — log complet en dev, message générique en prod ──
  const error = err as Error & { code?: string };
  console.error(JSON.stringify({
    at: new Date().toISOString(),
    event: "request_error",
    requestId: res.locals.requestId,
    kind: error?.name ?? "UnknownError",
    code: error?.code,
    location: error?.stack?.split("\n").slice(1, 3).map((line) => line.trim()),
  }));

  sendError(
    res,
    env.NODE_ENV === "development"
      ? (err as Error).message  // stack visible en dev
      : "An unexpected error occurred",
    "INTERNAL_ERROR",
    500,
  );
};
