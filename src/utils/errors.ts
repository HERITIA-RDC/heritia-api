// ─────────────────────────────────────────────────────────────────────────────
// src/utils/errors.ts — Erreurs HTTP personnalisées
// ─────────────────────────────────────────────────────────────────────────────
// Centraliser les erreurs évite les status codes hardcodés partout dans le code.
// ─────────────────────────────────────────────────────────────────────────────

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly message: string,
    public readonly code?: string, // code machine pour le client front-end
  ) {
    super(message);
    this.name = "AppError";
    // Nécessaire pour que instanceof fonctionne correctement avec TypeScript
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ── Erreurs communes ──────────────────────────────────────────────────────────

export class BadRequestError extends AppError {
  constructor(message = "Bad request", code?: string) {
    super(400, message, code);
    this.name = "BadRequestError";
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized", code?: string) {
    super(401, message, code ?? "UNAUTHORIZED");
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", code?: string) {
    super(403, message, code ?? "FORBIDDEN");
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends AppError {
  constructor(resource = "Resource", code?: string) {
    super(404, `${resource} not found`, code ?? "NOT_FOUND");
    this.name = "NotFoundError";
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict", code?: string) {
    super(409, message, code ?? "CONFLICT");
    this.name = "ConflictError";
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = "Payload too large", code = "PAYLOAD_TOO_LARGE") {
    super(413, message, code);
    this.name = "PayloadTooLargeError";
  }
}

export class UnprocessableEntityError extends AppError {
  constructor(message = "Unprocessable entity", code = "UNPROCESSABLE_ENTITY") {
    super(422, message, code);
    this.name = "UnprocessableEntityError";
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = "Too many requests", code = "RATE_LIMIT_EXCEEDED") {
    super(429, message, code);
    this.name = "TooManyRequestsError";
  }
}

export class InternalServerError extends AppError {
  constructor(message = "Internal server error") {
    super(500, message, "INTERNAL_ERROR");
    this.name = "InternalServerError";
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Service unavailable", code = "SERVICE_UNAVAILABLE") {
    super(503, message, code);
    this.name = "ServiceUnavailableError";
  }
}
