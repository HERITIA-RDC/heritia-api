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
  if (!response.ok) throw new Error(`${route}: ${response.status} ${payload.error?.code} ${payload.error?.message}`);
  return payload.data;
}
const school = await call("/auth/login", null, { identifier: "ecole-gardien-test.heritia.org", password: local.SCHOOL_PASSWORD });
const pupil = await call("/auth/login", null, { identifier: "gabriel-mwamba-test@example.test", password: local.PUPIL_PASSWORD });
const messages = (await call("/admin/messages", school.accessToken)).items;
const pupilMessage = messages.find((item) => item.senderId === pupil.user.id && item.recipientIds.includes(school.user.id));
if (!pupilMessage) throw new Error("Aucun message élève vers école disponible pour le test.");
const subject = "TEST VALIDATION FINALE réponse école au message élève via Admin";
const previous = messages.find((item) => item.subject === subject);
const reply = previous ?? await call("/admin/messages", school.accessToken, {
  actor: { workspaceId: pupilMessage.workspaceId },
  recipientIds: [pupil.user.id],
  threadId: pupilMessage.threadId,
  parentMessageId: pupilMessage.id,
  subject,
  body: "Réponse de validation de l'école au message de l'élève.",
  priority: "NORMAL",
});
const schoolAfter = (await call("/admin/messages", school.accessToken)).items;
const pupilAfter = (await call("/players/me/messages", pupil.accessToken)).items;
const notifications = (await call("/players/me/notifications", pupil.accessToken)).items;
const schoolHasReply = schoolAfter.some((item) => item.id === reply.id);
const pupilHasReply = pupilAfter.some((thread) => thread.messages.some((item) => item.id === reply.id));
const pupilNotified = notifications.some((item) => item.resourceId === reply.id);
console.log(JSON.stringify({
  schoolHasReply,
  pupilHasReply,
  pupilNotified,
  sameThread: reply.threadId === pupilMessage.threadId,
  parentLinked: reply.parentMessageId === pupilMessage.id,
  existing: Boolean(previous),
}));
if (!schoolHasReply || !pupilHasReply || !pupilNotified || reply.threadId !== pupilMessage.threadId) process.exitCode = 1;
