import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "")), "../..");
const local = dotenv.parse(fs.readFileSync(path.join(root, ".env.validation-finale.local")));
const bootstrap = dotenv.parse(fs.readFileSync(path.join(root, ".env.bootstrap")));
const base = "http://127.0.0.1:3002/api/v1";

async function call(route, token, body) {
  const response = await fetch(`${base}${route}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`${route}: ${response.status} ${payload.error?.code} ${payload.error?.message}`);
  return payload.data;
}

const pupil = await call("/auth/login", null, { identifier: "gabriel-mwamba-test@example.test", password: local.PUPIL_PASSWORD });
const superAdmin = await call("/auth/login", null, { identifier: bootstrap.HERITIA_SUPER_ADMIN_IDENTIFIER, password: bootstrap.HERITIA_SUPER_ADMIN_PASSWORD });
const expeditionId = "expedition-88b21162-ba51-435d-b9af-2b38ba0a14bc";
const expedition = await call(`/content/expeditions/${expeditionId}`);
const events = await call("/players/me/journey", pupil.accessToken);
if (!events.startedIds.includes(expeditionId)) {
  await call("/players/me/journey/events", pupil.accessToken, { type: "start", expeditionId });
}
for (const step of expedition.steps) {
  if (!events.completedStepIds.includes(step.id)) {
    await call("/players/me/journey/events", pupil.accessToken, {
      type: "step", expeditionId, stepId: step.id,
      ...(step.quiz ? { answer: "Oui, ce parcours est un contenu fictif de test." } : {}),
    });
  }
}
const [journey, overview, players] = await Promise.all([
  call("/players/me/journey", pupil.accessToken),
  call("/players/me", pupil.accessToken),
  call("/admin/players", superAdmin.accessToken),
]);
const player = players.items?.find((item) => item.userId === pupil.user.id) ?? players.find?.((item) => item.userId === pupil.user.id);
const answer = journey.events.find((event) => event.expeditionId === expeditionId && event.stepId === expedition.steps.find((step) => step.quiz)?.id)?.answer;
console.log(JSON.stringify({
  expeditionId,
  completedSteps: expedition.steps.filter((step) => journey.completedStepIds.includes(step.id)).length,
  answer,
  pupil: { passport: overview.culturalPassport?.passportNumber, statistics: overview.statistics },
  admin: player ? { passport: player.culturalPassport, badges: player.badges, score: player.totalScore, expeditionsCompleted: player.expeditionsCompleted } : null,
}));
