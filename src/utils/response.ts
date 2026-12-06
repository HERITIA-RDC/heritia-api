// ─────────────────────────────────────────────────────────────────────────────
// src/utils/response.ts — Format de réponse API uniforme
// ─────────────────────────────────────────────────────────────────────────────
// Toutes les réponses suivent la même structure pour faciliter le parsing côté client.
// ─────────────────────────────────────────────────────────────────────────────

import type { Response } from "express";

interface ApiSuccess<T> {
  success: true;
  data: T;
  message?: string;
}

interface ApiError {
  success: false;
  error: {
    message: string;
    code?: string;
    requestId?: string;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

/**
 * Envoie une réponse de succès formatée.
 * @example sendSuccess(res, { user }, "User created", 201)
 */
export function sendSuccess<T>(
  res: Response,
  data: T,
  message?: string,
  statusCode = 200,
): void {
  const body: ApiSuccess<T> = { success: true, data };
  if (message) body.message = message;
  res.status(statusCode).json(body);
}

/**
 * Envoie une réponse d'erreur formatée.
 * @example sendError(res, "Email already exists", "EMAIL_CONFLICT", 409)
 */
export function sendError(
  res: Response,
  message: string,
  code?: string,
  statusCode = 500,
): void {
  const body: ApiError = {
    success: false,
    error: { message, ...(code && { code }), ...(res.locals.requestId && { requestId: res.locals.requestId }) },
  };
  res.status(statusCode).json(body);
}
