import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { RequestHandler } from "express";

/** Journalise le résultat sans URL brute, corps, identité ni jeton. */
export const observeRequest: RequestHandler = (req, res, next) => {
  const requestId = randomUUID();
  const startedAt = performance.now();
  res.locals.requestId = requestId;
  res.setHeader("X-Request-ID", requestId);

  res.on("finish", () => {
    const route = req.route?.path;
    console.log(JSON.stringify({
      at: new Date().toISOString(),
      event: "http_request",
      requestId,
      method: req.method,
      route: typeof route === "string" ? `${req.baseUrl}${route}` : "unmatched",
      status: res.statusCode,
      durationMs: Math.round(performance.now() - startedAt),
    }));
  });
  next();
};
