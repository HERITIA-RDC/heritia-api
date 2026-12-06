import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "")), "../..");
const local = dotenv.parse(fs.readFileSync(path.join(root, ".env.validation-finale.local")));
const base = "http://127.0.0.1:3002/api/v1";

async function call(route, token, body) {
  const response = await fetch(`${base}${route}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`${route}: ${response.status} ${payload.error?.code}`);
  return payload.data;
}

const session = await call("/auth/login", null, {
  identifier: "gabriel-mwamba-test@example.test",
  password: local.PUPIL_PASSWORD,
});
const [overview, journey] = await Promise.all([
  call("/players/me", session.accessToken),
  call("/players/me/journey", session.accessToken),
]);
console.log(JSON.stringify({
  passport: overview.culturalPassport?.passportNumber,
  playerMode: overview.playerMode,
  statistics: overview.statistics,
  journey: {
    started: journey.startedIds,
    completedSteps: journey.completedStepIds,
    events: journey.events.length,
  },
}));
