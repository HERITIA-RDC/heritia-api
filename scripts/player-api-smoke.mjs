import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { rm } from "node:fs/promises";
import path from "node:path";

if (process.env.RUN_PLAYER_API_SMOKE !== "1") {
  throw new Error("Set RUN_PLAYER_API_SMOKE=1 to run this local database integration check.");
}

const inbox = [];
const webhook = http.createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  inbox.push(JSON.parse(body));
  response.writeHead(204).end();
});
await new Promise((resolve) => webhook.listen(0, "127.0.0.1", resolve));
process.env.PLAYER_EMAIL_WEBHOOK_URL = `http://127.0.0.1:${webhook.address().port}`;
process.env.NODE_ENV = "test";

const [{ app }, { prisma }, { generateAccessToken }, { env }] = await Promise.all([
  import("../dist/app.js"),
  import("../dist/lib/prisma.js"),
  import("../dist/lib/jwt.js"),
  import("../dist/config/env.js"),
]);
const api = http.createServer(app);
await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${api.address().port}${env.API_PREFIX}`;

let registrationId;
let userId;
let affiliationId;
let institutionId;
const messageIds = [];
const extraRegistrations = [];
const extraUsers = [];
const extraAffiliations = [];
const suffix = crypto.randomBytes(5).toString("hex");
const email = `player-smoke-${suffix}@example.invalid`;
const username = `player_smoke_${suffix}`;
const password = "Test-Player-2026!";
const messageSubject = `Essai institutionnel ${suffix}`;
const bulkTitle = `Annonce test ${suffix}`;

async function request(method, endpoint, body, token) {
  const response = await fetch(base + endpoint, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(`${method} ${endpoint}: ${response.status} ${JSON.stringify(result)}`);
  }
  return result.data;
}

try {
  const school = await prisma.adminInstitution.findFirst({
    where: { name: "École Gardien de la Mémoire Congolaise", status: "VERIFIED" },
    select: { id: true, name: true },
  });
  assert.ok(school, "The verified school must exist in the local database");
  institutionId = school.id;
  const schoolAdmin = await prisma.adminAccessAccount.findFirst({
    where: { institutionId: school.id, status: "ACTIVE" },
    include: { user: { include: { roles: { include: { role: true } } } } },
  });
  assert.ok(schoolAdmin, "An active school administrator must exist");
  const adminToken = generateAccessToken({
    sub: schoolAdmin.userId,
    email: schoolAdmin.user.email,
    roles: schoolAdmin.user.roles.map(({ role }) => role.name),
  });

  const form = new FormData();
  form.append("registration", new Blob([JSON.stringify({
    firstName: "Test", lastName: "Joueur", username, email,
    birthDate: "2012-06-01", sex: "prefer-not-to-say", country: "CD",
    profileType: "pupil", institutionRegistrationMode: "REGISTERED",
    institutionId: school.id, institutionName: school.name,
    educationLevel: "Secondaire", className: "Test", studentNumber: suffix,
    password,
  })], { type: "application/json" }));
  form.append("ENROLLMENT_PROOF", new Blob(["%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"], {
    type: "application/pdf",
  }), "test-proof.pdf");
  const challenge = await request("POST", "/player-auth/registrations", form);
  registrationId = challenge.registrationId;
  assert.equal(await prisma.user.count({ where: { email } }), 0);
  const code = inbox.at(-1)?.text?.match(/\b\d{6}\b/)?.[0];
  assert.ok(code, "The local webhook must receive an OTP");
  const session = await request("POST", `/player-auth/registrations/${registrationId}/verify`, { code });
  userId = session.user.id;
  const playerToken = session.accessToken;
  const overview = await request("GET", "/players/me", undefined, playerToken);
  affiliationId = overview.affiliation.id;
  assert.equal(overview.affiliation.institution.id, school.id);
  assert.equal(overview.affiliation.status, "DECLARED");
  assert.equal(overview.emailVerificationStatus, "VERIFIED");

  const players = await request("GET", `/admin/players?workspaceId=${school.id}`, undefined, adminToken);
  assert.ok(players.items.some((player) => player.id === userId));
  const detail = await request("GET", `/admin/players/${userId}`, undefined, adminToken);
  const documentId = detail.documents[0]?.id;
  assert.ok(documentId);
  await request("POST", `/admin/players/${userId}/documents/${documentId}/review`, { status: "VERIFIED" }, adminToken);
  await request("POST", `/admin/players/${userId}/affiliation/review`, { action: "VERIFY" }, adminToken);
  const verified = await request("GET", "/players/me", undefined, playerToken);
  assert.equal(verified.affiliation.status, "VERIFIED");

  const sent = await request("POST", "/players/me/messages", {
    subject: messageSubject, body: "Bonjour depuis le joueur", institutionId: school.id,
  }, playerToken);
  messageIds.push(sent.id);
  const adminMessages = await request("GET", "/admin/messages", undefined, adminToken);
  assert.ok(adminMessages.items.some((message) => message.id === sent.id));
  const reply = await request("POST", "/admin/messages", {
    actor: { workspaceId: school.id },
    threadId: sent.threadId, parentMessageId: sent.id,
    recipientIds: [userId], subject: messageSubject, body: "Bonjour depuis l'école",
  }, adminToken);
  messageIds.push(reply.id);
  const conversations = await request("GET", "/players/me/messages", undefined, playerToken);
  const thread = conversations.items.find((item) => item.threadId === sent.threadId);
  assert.equal(thread?.messages.length, 2);
  assert.ok(thread.participants.some((participant) => participant.id === schoolAdmin.userId));
  assert.equal(thread.unreadCount, 1);
  await request("POST", `/players/me/messages/${reply.id}/read`, {}, playerToken);
  const read = await request("GET", "/players/me/messages", undefined, playerToken);
  assert.equal(read.items.find((item) => item.threadId === sent.threadId).unreadCount, 0);

  const stats = await request("GET", `/admin/player-statistics?workspaceId=${school.id}`, undefined, adminToken);
  assert.ok(stats.verifiedPlayers >= 1);

  const independentEmail = `independent-smoke-${suffix}@example.invalid`;
  const independentForm = new FormData();
  independentForm.append("registration", new Blob([JSON.stringify({
    firstName: "Test", lastName: "Indépendant", username: `independent_${suffix}`,
    email: independentEmail, birthDate: "2001-06-01",
    sex: "prefer-not-to-say", country: "CD", profileType: "independent", password,
  })], { type: "application/json" }));
  const independentChallenge = await request("POST", "/player-auth/registrations", independentForm);
  extraRegistrations.push(independentChallenge.registrationId);
  const independentCode = inbox.at(-1)?.text?.match(/\b\d{6}\b/)?.[0];
  assert.ok(independentCode);
  const independentSession = await request("POST", `/player-auth/registrations/${independentChallenge.registrationId}/verify`, {
    code: independentCode,
  });
  extraUsers.push(independentSession.user.id);
  const independentToken = independentSession.accessToken;
  const explorer = await request("GET", "/players/me", undefined, independentToken);
  assert.equal(explorer.playerMode, "EXPLORER");
  assert.equal(explorer.affiliation.status, "NONE");
  const forbiddenDetail = await fetch(`${base}/admin/players/${independentSession.user.id}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(forbiddenDetail.status, 404);
  const activated = await request("POST", "/players/me/player-mode", { mode: "PLAYER" }, independentToken);
  assert.equal(activated.playerMode, "PLAYER");

  const resetChallenge = await request("POST", "/auth/password/forgot", { email: independentEmail });
  const resetCode = inbox.at(-1)?.text?.match(/\b\d{6}\b/)?.[0];
  assert.ok(resetCode);
  const { resetGrant } = await request("POST", "/auth/password/verify", {
    resetId: resetChallenge.resetId, code: resetCode,
  });
  const nextPassword = "Test-Player-2026-New!";
  await request("POST", "/auth/password/reset", {
    resetGrant, newPassword: nextPassword, confirmPassword: nextPassword,
  });
  const relogin = await request("POST", "/auth/login", {
    email: independentEmail, password: nextPassword,
  });
  assert.equal(relogin.user.id, independentSession.user.id);
  assert.equal(relogin.user.playerMode, "PLAYER");

  const affiliationForm = new FormData();
  affiliationForm.append("affiliation", new Blob([JSON.stringify({
    profileType: "pupil", institutionRegistrationMode: "REGISTERED",
    institutionId: school.id, institutionName: school.name,
    educationLevel: "Secondaire", className: "Test", studentNumber: `${suffix}-2`,
  })], { type: "application/json" }));
  affiliationForm.append("ENROLLMENT_PROOF", new Blob(["%PDF-1.4\n%%EOF\n"], {
    type: "application/pdf",
  }), "later-proof.pdf");
  const later = await request("POST", "/players/me/affiliations", affiliationForm, relogin.accessToken);
  extraAffiliations.push(later.affiliation.id);
  assert.equal(later.affiliation.institution.id, school.id);
  assert.equal(later.playerMode, "PLAYER");
  const visible = await request("GET", "/admin/players", undefined, adminToken);
  assert.ok(visible.items.some((player) => player.id === independentSession.user.id));
  const bulk = await request("POST", "/admin/player-notifications", {
    actor: { workspaceId: school.id }, audience: "CLASS", className: "Test",
    title: bulkTitle, detail: "Annonce de groupe",
  }, adminToken);
  assert.equal(bulk.sentCount, 2);
  const playerNotifications = await request("GET", "/players/me/notifications", undefined, playerToken);
  const bulkNotification = playerNotifications.items.find((notification) => notification.title === bulkTitle);
  assert.ok(bulkNotification);
  const readNotification = await request("PATCH", `/players/me/notifications/${bulkNotification.id}`, {
    read: true,
  }, playerToken);
  assert.equal(readNotification.title, bulkTitle);
  assert.equal(readNotification.detail, "Annonce de groupe");
  assert.equal(readNotification.read, true);
  console.log("PASS school registration, OTP, reviews, messaging, independent activation, reset, later affiliation, scope, statistics");
} finally {
  const createdUsers = [userId, ...extraUsers].filter(Boolean);
  const storedDocuments = createdUsers.length ? await prisma.playerDocument.findMany({
    where: { affiliation: { playerUserId: { in: createdUsers } } },
    select: { storageKey: true },
  }) : [];
  if (createdUsers.length) {
    const records = await prisma.adminRecord.findMany({
      where: { domain: "notifications", workspaceId: institutionId },
      select: { id: true, data: true },
    });
    const related = records.filter((record) => {
      const resourceId = record.data?.resourceId;
      return resourceId === affiliationId || extraAffiliations.includes(resourceId)
        || messageIds.includes(resourceId) || record.data?.action === bulkTitle;
    }).map(({ id }) => id);
    await prisma.adminRecord.deleteMany({ where: { id: { in: related } } });
    await prisma.adminRecord.deleteMany({ where: { id: { in: messageIds } } });
    await prisma.adminRecord.deleteMany({ where: { ownerUserId: { in: createdUsers } } });
    const activity = await prisma.adminRecord.findMany({
      where: { domain: "activity", workspaceId: institutionId },
      select: { id: true, data: true },
    });
    const activityIds = activity.filter((record) =>
      messageIds.includes(record.data?.resourceId)
      || record.data?.resourceLabel === `${bulkTitle} (2)`
    ).map(({ id }) => id);
    await prisma.adminRecord.deleteMany({ where: { id: { in: activityIds } } });
  }
  const createdRegistrations = [registrationId, ...extraRegistrations].filter(Boolean);
  if (createdRegistrations.length) {
    await prisma.playerRegistration.deleteMany({ where: { id: { in: createdRegistrations } } });
  }
  for (const id of createdUsers) await prisma.user.delete({ where: { id } });
  const storageIds = [...new Set([
    ...createdRegistrations,
    ...storedDocuments.map(({ storageKey }) => storageKey.split("/")[0]),
  ])];
  for (const id of storageIds) {
    if (!id || !/^[a-zA-Z0-9-]+$/.test(id)) continue;
    const root = path.resolve(env.PLAYER_DOCUMENT_STORAGE_DIR);
    const target = path.resolve(root, id);
    if (!target.startsWith(`${root}${path.sep}`)) continue;
    await rm(target, { recursive: true, force: true });
  }
  assert.equal(await prisma.user.count({
    where: { email: { in: [email, `independent-smoke-${suffix}@example.invalid`] } },
  }), 0);
  assert.equal(await prisma.playerRegistration.count({
    where: { id: { in: createdRegistrations } },
  }), 0);
  await new Promise((resolve) => api.close(resolve));
  await new Promise((resolve) => webhook.close(resolve));
  await prisma.$disconnect();
}
