import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "")), "../..");
const local = dotenv.parse(fs.readFileSync(path.join(root, ".env.validation-finale.local")));
const bootstrap = dotenv.parse(fs.readFileSync(path.join(root, ".env.bootstrap")));
const base = "http://127.0.0.1:3002/api/v1";

async function api(route, method = "GET", token, body) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`${method} ${route}: ${response.status} ${result.error?.code}: ${result.error?.message}`);
  return result.data;
}

const credentials = {
  super: [bootstrap.HERITIA_SUPER_ADMIN_IDENTIFIER, bootstrap.HERITIA_SUPER_ADMIN_PASSWORD],
  central: [bootstrap.HERITIA_ADMIN_IDENTIFIER, bootstrap.HERITIA_ADMIN_PASSWORD],
  school: ["ecole-gardien-test.heritia.org", local.SCHOOL_PASSWORD],
  learner: ["gabriel-mwamba-test@example.test", local.PUPIL_PASSWORD],
};
const sessions = {};
for (const [label, [identifier, password]] of Object.entries(credentials)) {
  sessions[label] = await api("/auth/login", "POST", null, { identifier, password });
}

async function messageList(label) {
  const route = label === "learner" ? "/players/me/messages" : "/admin/messages";
  return api(route, "GET", sessions[label].accessToken);
}

const pairs = [
  ["super", "central"], ["central", "super"],
  ["super", "school"], ["school", "super"],
  ["central", "school"], ["school", "central"],
  ["school", "learner"],
];

for (const [from, to] of pairs) {
  const subject = `TEST VALIDATION FINALE ${from} vers ${to}`;
  const sender = sessions[from];
  const previous = (await messageList(from)).items.find((item) => item.subject === subject);
  const record = previous ?? await api("/admin/messages", "POST", sender.accessToken, {
    recipientIds: [sessions[to].user.id],
    subject,
    body: `Message de test du compte ${from} au compte ${to} pour vérifier la messagerie HERITIA.`,
  });
  const recipientList = await messageList(to);
  const received = to === "learner"
    ? recipientList.items.some((thread) => thread.messages.some((message) => message.id === record.id))
    : recipientList.items.some((message) => message.id === record.id);
  if (!received) throw new Error(`Message ${from} -> ${to} absent chez le destinataire.`);
  const notifications = await api(to === "learner" ? "/players/me/notifications" : "/admin/notifications", "GET", sessions[to].accessToken);
  const notified = notifications.items.some((item) => item.resourceId === record.id);
  if (!notified) throw new Error(`Notification ${from} -> ${to} absente chez le destinataire.`);
  console.log(JSON.stringify({ from, to, id: record.id, sent: true, received, notified, persisted: Boolean(previous) }));
}

const learnerSubject = "TEST VALIDATION FINALE learner vers school";
const studentThreads = (await messageList("learner")).items;
const previousStudent = studentThreads.flatMap((thread) => thread.messages).find((message) => message.subject === learnerSubject);
const schoolMessage = (await messageList("school")).items.find((message) => message.subject === "TEST VALIDATION FINALE school vers learner");
const studentRecord = previousStudent ?? await api("/players/me/messages", "POST", sessions.learner.accessToken, {
  threadId: schoolMessage.threadId,
  parentMessageId: schoolMessage.id,
  subject: learnerSubject,
  body: "Réponse de test de l'élève à son école pour vérifier la conversation persistante.",
});
const schoolReceived = (await messageList("school")).items.some((message) => message.id === studentRecord.id);
if (!schoolReceived) throw new Error("La réponse élève -> école est absente chez l'école.");
const schoolNotifications = await api("/admin/notifications", "GET", sessions.school.accessToken);
const schoolNotified = schoolNotifications.items.some((item) => item.resourceId === studentRecord.id);
if (!schoolNotified) throw new Error("La notification élève -> école est absente.");
console.log(JSON.stringify({ from: "learner", to: "school", id: studentRecord.id, sent: true, received: schoolReceived, notified: schoolNotified, threadId: studentRecord.threadId, persisted: Boolean(previousStudent) }));
