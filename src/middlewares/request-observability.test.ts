import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import express from "express";
import { observeRequest } from "./request-observability.js";
import { sendError } from "../utils/response.js";
import { errorHandler } from "./errorHandler.js";

const app = express();
app.use(observeRequest);
app.get("/private/:id", (_req, res) => {
  sendError(res, "Service indisponible", "SERVICE_UNAVAILABLE", 503);
});
app.get("/database-failure", (_req, _res, next) => {
  next(Object.assign(new Error("Connexion refusée"), { code: "P1001" }));
});
app.use(errorHandler);
test("les erreurs portent un identifiant de corrélation sans journaliser les secrets de l'URL", async () => {
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const logs: string[] = [];
  const original = console.log;
  console.log = (value) => logs.push(String(value));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(`http://127.0.0.1:${address.port}/private/123?token=secret-a-ne-pas-journaliser`);
    const body = await response.json() as { error: { requestId: string } };
    assert.equal(response.status, 503);
    assert.equal(body.error.requestId, response.headers.get("X-Request-ID"));
    const record = logs.map((line) => JSON.parse(line)).find((entry) => entry.requestId === body.error.requestId);
    assert.equal(record.route, "/private/:id");
    assert.equal(record.status, 503);
    assert.ok(record.durationMs >= 0);
    assert.equal(JSON.stringify(record).includes("secret-a-ne-pas-journaliser"), false);
  } finally {
    console.log = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("une interruption Prisma renvoie 503 avec un identifiant de corrélation", async () => {
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(`http://127.0.0.1:${address.port}/database-failure`);
    const body = await response.json() as { error: { code: string; requestId: string } };
    assert.equal(response.status, 503);
    assert.equal(body.error.code, "DATABASE_UNAVAILABLE");
    assert.equal(body.error.requestId, response.headers.get("X-Request-ID"));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
