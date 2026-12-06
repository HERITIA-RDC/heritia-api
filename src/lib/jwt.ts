// ─────────────────────────────────────────────────────────────────────────────
// src/lib/jwt.ts — Helpers JWT (access + refresh tokens)
// ─────────────────────────────────────────────────────────────────────────────

import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AccessTokenPayload {
  sub: string;   // userId
  email: string;
  roles: string[];
  sessionId?: string;
}

export interface RefreshTokenPayload {
  sub: string;   // userId
  sessionId: string;
}

// ── Génération ────────────────────────────────────────────────────────────────

/**
 * Génère un access token JWT (courte durée — 15m par défaut).
 * Contient les infos nécessaires pour autoriser sans DB lookup.
 */
export function generateAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    issuer: "heritia-api",
    audience: "heritia-client",
  } as jwt.SignOptions);
}

/**
 * Génère un refresh token JWT (longue durée — 7j par défaut).
 * Stocké en DB via Session pour permettre la révocation.
 */
export function generateRefreshToken(payload: RefreshTokenPayload): string {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN,
    issuer: "heritia-api",
    audience: "heritia-client",
  } as jwt.SignOptions);
}

// ── Vérification ──────────────────────────────────────────────────────────────

/**
 * Vérifie et decode un access token.
 * Lève une erreur si expiré ou invalide.
 */
export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: "heritia-api",
    audience: "heritia-client",
  }) as AccessTokenPayload;
}

/**
 * Vérifie et decode un refresh token.
 * Lève une erreur si expiré ou invalide.
 */
export function verifyRefreshToken(token: string): RefreshTokenPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET, {
    issuer: "heritia-api",
    audience: "heritia-client",
  }) as RefreshTokenPayload;
}

/**
 * Calcule la date d'expiration d'un refresh token à partir de l'env var.
 * Utilisé pour définir `expiresAt` en DB lors de la création de Session.
 */
export function getRefreshTokenExpiry(): Date {
  const raw = env.JWT_REFRESH_EXPIRES_IN; // ex: "7d", "30d"
  const match = raw.match(/^(\d+)([dhms])$/);

  if (!match) throw new Error(`Invalid JWT_REFRESH_EXPIRES_IN format: ${raw}`);

  const [, value, unit] = match;
  const ms: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };

  return new Date(Date.now() + Number(value) * (ms[unit ?? "d"] ?? ms["d"]!));
}
