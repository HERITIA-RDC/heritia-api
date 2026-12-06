import assert from "node:assert/strict";
import crypto from "node:crypto";
import { app } from "../dist/app.js";
import { disconnectPrisma, prisma } from "../dist/lib/prisma.js";
import { AuthService } from "../dist/modules/auth/auth.service.js";
import { listPublishedExpeditions } from "../dist/modules/content/docs-expedition.repository.js";
import { listResourcesPublic } from "../dist/modules/content/docs-resource.repository.js";
import { disconnectDocsDatabase } from "../dist/lib/docs-database.js";
import { createNotificationRecord } from "../dist/modules/admin/notification-record.js";
import { listInstitutionPlayers } from "../dist/modules/player/player.service.js";

if (process.env.RUN_PLAYER_PERSONAL_SMOKE !== "1") {
  throw new Error("Définir RUN_PLAYER_PERSONAL_SMOKE=1 pour ce test d'intégration local.");
}

const nonce = crypto.randomUUID().slice(0, 12);
const user = await prisma.user.create({
  data: {
    email: `personal-${nonce}@example.test`,
    emailVerified: true,
    profile: { create: { username: `personal_${nonce}`, displayName: "Test HERITIA" } },
    playerProfile: {
      create: { type: "INDEPENDENT", mode: "PLAYER", firstName: "Test", lastName: "HERITIA" },
    },
  },
});
const server = app.listen(0);
const port = server.address().port;
const base = `http://127.0.0.1:${port}/api/v1/players/me`;

try {
  const session = await AuthService.issueSession(user.id, { userAgent: "player-personal-smoke" });
  const headers = { Authorization: `Bearer ${session.accessToken}` };
  const request = async (path, method = "GET", body) => {
    const response = await fetch(base + path, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json();
    assert.equal(response.ok, true, `${method} ${path}: ${JSON.stringify(payload)}`);
    return payload.data;
  };

  await request("/profile", "PATCH", { firstName: "Nouvel", bio: "Une présentation." });
  const profile = await request("/profile");
  assert.equal(profile.firstName, "Nouvel");
  assert.equal(profile.bio, "Une présentation.");

  await request("/appearance", "PATCH", {
    profileAvatarId: "avatar-02", guardianAvatarId: "avatar-16",
  });
  const appearance = await request("/profile");
  assert.equal(appearance.profileAvatarId, "avatar-02");
  assert.equal(appearance.guardianAvatarId, "avatar-16");
  assert.equal(appearance.activeProfileImage, "HERITIA");
  const identityResponse = await fetch(`http://127.0.0.1:${port}/api/v1/player-auth/me`, { headers });
  const identity = await identityResponse.json();
  assert.equal(identityResponse.status, 200);
  assert.equal(identity.data.guardianAvatarId, "avatar-16");
  const invalidAvatar = await fetch(base + "/appearance", {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ guardianAvatarId: "avatar-99" }),
  });
  assert.equal(invalidAvatar.status, 400);

  await request("/preferences", "PATCH", {
    notificationSoundEnabled: false, reduceMotion: true,
  });
  const preferences = await request("/preferences");
  assert.equal(preferences.notificationSoundEnabled, false);
  assert.equal(preferences.reduceMotion, true);
  await request("/preferences", "PATCH", {
    notificationMessageEnabled: false,
    notificationInstitutionEnabled: false,
  });
  const notification = {
    targetUserId: user.id,
    actor: "Test",
    action: "Test",
    resource: "Test",
    workspaceId: "test",
    workspaceName: "Test",
    detail: "Test",
  };
  assert.equal(await createNotificationRecord(prisma, {
    ...notification, category: "MESSAGE",
  }), false);
  assert.equal(await createNotificationRecord(prisma, {
    ...notification, category: "INSTITUTION",
  }), false);

  const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZsAAAAASUVORK5CYII=",
    "base64",
  );
  const form = new FormData();
  form.set("photo", new File([image], "portrait.png", { type: "image/png" }));
  const photoResponse = await fetch(base + "/photo", {
    method: "POST", headers, body: form,
  });
  const photoPayload = await photoResponse.json();
  assert.equal(photoResponse.ok, true, JSON.stringify(photoPayload));
  assert.match(photoPayload.data.photoUrl, /^\/media\/player-photos\//);
  assert.equal(photoPayload.data.activeProfileImage, "PHOTO");
  const photoRemoved = await request("/photo", "DELETE");
  assert.equal(photoRemoved.photoUrl, null);
  assert.equal(photoRemoved.activeProfileImage, "HERITIA");

  const [expeditions, articles] = await Promise.all([
    listPublishedExpeditions(), listResourcesPublic("articles"),
  ]);
  const resource = articles[0]
    ? { resourceKind: "articles", resourceId: String(articles[0].id) }
    : expeditions[0]
      ? { resourceKind: "expedition", resourceId: String(expeditions[0].id) }
      : null;
  if (resource) {
    const favorite = await request("/favorites", "POST", resource);
    assert.equal(favorite.resourceId, resource.resourceId);
    const favorites = await request("/favorites");
    assert.ok(favorites.items.some((item) => item.id === favorite.id));
    await request(`/favorites/${favorite.id}`, "DELETE");
  } else {
    console.log("Favoris : aucun contenu publié pour un essai d'ajout.");
  }

  const expedition = expeditions.find((item) => (
    Array.isArray(item.steps) && item.steps.length > 0
    && !item.prerequisites?.previousExpedition
  ));
  if (expedition) {
    const start = { type: "start", expeditionId: String(expedition.id) };
    await request("/journey/events", "POST", start);
    await request("/journey/events", "POST", start);
    const step = {
      type: "step", expeditionId: String(expedition.id),
      stepId: String(expedition.steps[0].id),
    };
    await request("/journey/events", "POST", step);
    const journey = await request("/journey");
    assert.equal(journey.startedIds.filter((id) => id === start.expeditionId).length, 1);
    assert.ok(journey.completedStepIds.includes(step.stepId));
    const overview = await request("");
    assert.equal(overview.statistics.expeditionsStarted, 1);
    assert.equal(overview.statistics.activitiesCompleted, 1);
    const institutionalView = (await listInstitutionPlayers())
      .find((item) => item.id === user.id);
    assert.equal(
      institutionalView?.activeExpeditions,
      Math.max(0, 1 - overview.statistics.expeditionsCompleted),
    );
    assert.equal(
      institutionalView?.expeditionsCompleted,
      overview.statistics.expeditionsCompleted,
    );
  } else {
    console.log("Parcours : aucune expédition publiée disponible pour un essai d'étape.");
  }
  const quizHistory = await request("/quiz-attempts");
  assert.deepEqual(quizHistory.items, []);
  assert.equal(quizHistory.summary.quizAttempts, 0);

  const sessions = await request("/sessions");
  assert.ok(sessions.items.some((item) => item.userAgent === "player-personal-smoke"));
  const current = sessions.items.find((item) => item.userAgent === "player-personal-smoke");
  assert.equal(current.isCurrent, true);
  await request(`/sessions/${current.id}`, "DELETE");
  const revoked = await fetch(base + "/profile", { headers });
  assert.equal(revoked.status, 401);

  console.log("Player personal API smoke: profile, avatars, preferences, photo, favorites, journey, quiz history, sessions OK");
} finally {
  await new Promise((resolve) => server.close(resolve));
  await prisma.user.delete({ where: { id: user.id } });
  await disconnectPrisma();
  await disconnectDocsDatabase();
}
