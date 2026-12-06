// ─────────────────────────────────────────────────────────────────────────────
// src/middlewares/authenticate.ts — Middleware d'authentification JWT
// ─────────────────────────────────────────────────────────────────────────────

import type { Request, Response, NextFunction } from "express";
import { verifyAccessToken, type AccessTokenPayload } from "../lib/jwt.js";
import { ForbiddenError, UnauthorizedError } from "../utils/errors.js";
import { prisma } from "../lib/prisma.js";

// ── Augmentation du type Request d'Express ───────────────────────────────────
// Permet d'accéder à req.user dans les routes protégées sans cast
declare global {
  namespace Express {
    interface Request {
      user?: AccessTokenPayload;
    }
  }
}

/**
 * Middleware de vérification du Bearer token.
 * Attache req.user si valide, sinon 401.
 *
 * Usage: router.get("/me", authenticate, controller.getMe)
 */
export function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    throw new UnauthorizedError("Missing or invalid Authorization header");
  }

  const token = authHeader.slice(7); // "Bearer ".length === 7

  try {
    const payload = verifyAccessToken(token);
    void Promise.all([
      prisma.user.findUnique({
        where: { id: payload.sub },
        select: { status: true, deletedAt: true },
      }),
      prisma.adminAccessAccount.findUnique({
        where: { userId: payload.sub },
        select: { status: true },
      }),
      payload.sessionId
        ? prisma.session.findUnique({
            where: { id: payload.sessionId },
            select: { userId: true, revokedAt: true, expiresAt: true },
          })
        : Promise.resolve(null),
    ]).then(([user, adminAccount, session]) => {
      if (!user || user.deletedAt || user.status !== "ACTIVE") {
        throw new UnauthorizedError("Account inactive", "ACCOUNT_INACTIVE");
      }
      if (adminAccount?.status === "SUSPENDED") {
        throw new UnauthorizedError("Account suspended", "ACCOUNT_SUSPENDED");
      }
      if (adminAccount?.status === "REJECTED") {
        const ownStatus = req.method === "GET"
          && req.originalUrl.split("?")[0]?.endsWith("/admin-access/me/application");
        const ownNotifications = req.originalUrl.split("?")[0]?.includes("/admin-access/me/notifications")
          && (req.method === "GET" || req.method === "PATCH");
        if (!ownStatus && !ownNotifications) {
          throw new UnauthorizedError("Account rejected", "ACCOUNT_REJECTED");
        }
      }
      if (payload.sessionId && (
        !session || session.userId !== payload.sub
        || session.revokedAt || session.expiresAt <= new Date()
      )) {
        throw new UnauthorizedError("Session expirée ou révoquée.", "SESSION_INVALID");
      }
      req.user = payload;
      next();
    }).catch(next);
  } catch {
    // Ne pas exposer les détails de l'erreur JWT au client
    throw new UnauthorizedError("Invalid or expired token", "TOKEN_INVALID");
  }
}

/**
 * Middleware de vérification des rôles (utiliser après `authenticate`).
 *
 * Usage: router.delete("/users/:id", authenticate, requireRole("ADMIN"), controller.deleteUser)
 */
export function requireRole(...allowedRoles: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new UnauthorizedError();
    }

    const hasRole = req.user.roles.some((role) => allowedRoles.includes(role));

    if (!hasRole) {
      throw new ForbiddenError(
        `Required role: ${allowedRoles.join(" or ")}`,
        "INSUFFICIENT_ROLE",
      );
    }

    next();
  };
}
