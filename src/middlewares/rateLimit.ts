import type { NextFunction, Request, Response } from "express";
import { TooManyRequestsError } from "../utils/errors.js";

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

/**
 * Limiteur local adapté aux routes publiques peu fréquentées. En production
 * multi-instance, il pourra être remplacé par un compteur Redis sans modifier
 * les contrôleurs.
 */
export function rateLimit(options: {
  limit: number;
  windowMs: number;
  scope: string;
}) {
  const entries = new Map<string, RateLimitEntry>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (entries.size > 10_000) {
      for (const [key, entry] of entries) {
        if (entry.resetAt <= now) entries.delete(key);
      }
    }

    const key = `${options.scope}:${req.ip || req.socket.remoteAddress || "unknown"}`;
    const current = entries.get(key);
    const entry = !current || current.resetAt <= now
      ? { count: 0, resetAt: now + options.windowMs }
      : current;
    entry.count += 1;
    entries.set(key, entry);

    res.setHeader("RateLimit-Limit", String(options.limit));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, options.limit - entry.count)));
    res.setHeader("RateLimit-Reset", String(Math.ceil(entry.resetAt / 1_000)));

    if (entry.count > options.limit) {
      next(new TooManyRequestsError(
        "Trop de tentatives. Réessayez après la fin de la période indiquée.",
      ));
      return;
    }
    next();
  };
}
