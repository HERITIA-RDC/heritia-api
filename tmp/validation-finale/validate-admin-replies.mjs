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
const credentials = {
  school: ["ecole-gardien-test.heritia.org", local.SCHOOL_PASSWORD],
  central: [bootstrap.HERITIA_ADMIN_IDENTIFIER, bootstrap.HERITIA_ADMIN_PASSWORD],
  pupil: ["gabriel-mwamba-test@example.test", local.PUPIL_PASSWORD],
};
const sessions = {};
for (const [key, [identifier, password]] of Object.entries(credentials)) {
  sessions[key] = await call("/auth/login", null, { identifier, password });
}
const token = (key) => sessions[key].accessToken;
const list = async (key) => (await call(key === "pupil" ? "/players/me/messages" : "/admin/messages", token(key))).items;
const schoolCentral = (await list("school")).find((item) => item.senderId === sessions.school.user.id && item.recipientIds.includes(sessions.central.user.id));
if (!schoolCentral) throw new Error("Fil école → admin central absent.");
const centralSubject = "TEST VALIDATION FINALE réponse central dans fil école";
const centralReply = (await list("central")).find((item) => item.subject === centralSubject) ?? await call("/admin/messages", token("central"), {
  actor: { workspaceId: "heritia-platform" },
  recipientIds: [sessions.school.user.id],
  threadId: schoolCentral.threadId,
  parentMessageId: schoolCentral.id,
  subject: centralSubject,
  body: "Réponse du compte central dans le fil ouvert par l'école.",
});
const schoolSubject = "TEST VALIDATION FINALE réponse école dans fil central";
const schoolReply = (await list("school")).find((item) => item.subject === schoolSubject) ?? await call("/admin/messages", token("school"), {
  actor: { workspaceId: schoolCentral.workspaceId },
  recipientIds: [sessions.central.user.id],
  threadId: schoolCentral.threadId,
  parentMessageId: centralReply.id,
  subject: schoolSubject,
  body: "Réponse de l'école au compte central dans le même fil.",
});
const schoolPupil = (await list("school")).find((item) => item.senderId === sessions.school.user.id && item.recipientIds.includes(sessions.pupil.user.id));
if (!schoolPupil) throw new Error("Fil école → élève absent.");
const newPupilSubject = "TEST VALIDATION FINALE nouvel envoi école vers élève via sélection";
const newPupil = (await list("school")).find((item) => item.subject === newPupilSubject) ?? await call("/admin/messages", token("school"), {
  actor: { workspaceId: schoolPupil.workspaceId },
  recipientIds: [sessions.pupil.user.id],
  subject: newPupilSubject,
  body: "Nouvel envoi de l'école à son élève affilié via la messagerie Admin.",
});
const [centralMessages, schoolMessages, pupilThreads, centralNotifications, schoolNotifications, pupilNotifications] = await Promise.all([
  list("central"), list("school"), list("pupil"),
  call("/admin/notifications", token("central")),
  call("/admin/notifications", token("school")),
  call("/players/me/notifications", token("pupil")),
]);
const pupilMessageIds = new Set(pupilThreads.flatMap((thread) => thread.messages.map((item) => item.id)));
const result = {
  centralReplyInSchoolWorkspace: centralReply.workspaceId === schoolCentral.workspaceId,
  centralReplySameThread: centralReply.threadId === schoolCentral.threadId,
  centralSentVisible: centralMessages.some((item) => item.id === centralReply.id),
  schoolReceivedCentral: schoolMessages.some((item) => item.id === centralReply.id),
  schoolReplySameThread: schoolReply.threadId === schoolCentral.threadId,
  centralReceivedSchool: centralMessages.some((item) => item.id === schoolReply.id),
  newPupilReceived: pupilMessageIds.has(newPupil.id),
  centralNotified: centralNotifications.items.some((item) => item.resourceId === schoolReply.id),
  schoolNotified: schoolNotifications.items.some((item) => item.resourceId === centralReply.id),
  pupilNotified: pupilNotifications.items.some((item) => item.resourceId === newPupil.id),
};
console.log(JSON.stringify(result));
if (Object.values(result).some((value) => !value)) process.exitCode = 1;
