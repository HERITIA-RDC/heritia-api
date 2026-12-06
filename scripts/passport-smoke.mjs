import "dotenv/config";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";

process.env.NODE_ENV = "test";
const require = createRequire(import.meta.url);
const { prisma, disconnectPrisma } = require("../dist/lib/prisma.js");
const { ensureCulturalPassport } = require("../dist/modules/player/passport.service.js");
const { listInstitutionPlayers } = require("../dist/modules/player/player.service.js");
const { assertPermission } = require("../dist/middlewares/requirePermission.js");
const runId = crypto.randomUUID().slice(0, 12);
const userIds = [];
const institutionIds = [];
const ownedSequences = [];
const testInitials = ["HA", "ZY", "ZX"];
let playerIndex = 0;

async function makePlayer(firstName, lastName) {
  const id = crypto.randomUUID();
  const index = playerIndex++;
  userIds.push(id);
  await prisma.user.create({
    data: {
      id,
      email: `passport-${runId}-${index}@test.heritia.invalid`,
      emailVerified: true,
      playerProfile: { create: { type: "INDEPENDENT", mode: "PLAYER", firstName, lastName } },
    },
  });
  return id;
}

try {
  for (const initials of testInitials) {
    assert.equal(
      await prisma.culturalPassportSequence.findUnique({ where: { initials } }),
      null,
      `La série ${initials} existe déjà dans cette base ; essai annulé.`,
    );
  }
  ownedSequences.push("HA");
  const [a, b] = await Promise.all([
    makePlayer("Hubert", "Akonkwa"),
    makePlayer("Henri", "Akonkwa"),
  ]);
  const [first, second] = await Promise.all([
    ensureCulturalPassport(a),
    ensureCulturalPassport(b),
  ]);
  assert.deepEqual(
    new Set([first.passportNumber, second.passportNumber]),
    new Set(["HA0001-H", "HA0002-H"]),
  );
  assert((await Promise.all([ensureCulturalPassport(a), ensureCulturalPassport(a)]))
    .every((passport) => passport.passportNumber === first.passportNumber));

  ownedSequences.push("ZY");
  const c = await makePlayer("Zoé", "Yves");
  assert.equal((await ensureCulturalPassport(c)).passportNumber, "ZY0001-H");

  await assert.rejects(
    assertPermission({ user: { sub: a, roles: [] } }, "players.read"),
    (error) => error.code === "INSUFFICIENT_PERMISSION",
  );
  await assertPermission({ user: { sub: a, roles: ["ADMIN"] } }, "players.read");
  for (const index of [1, 2]) {
    const institution = await prisma.adminInstitution.create({
      data: {
        accessType: "SCHOOL_ADMIN",
        name: `École test ${runId} ${index}`,
        description: "Établissement temporaire du test passeport",
        country: "CD",
        city: "Goma",
        address: "Adresse test",
        officialEmail: `institution-${runId}-${index}@test.heritia.invalid`,
        phone: "+243000000000",
        status: "VERIFIED",
        representativeUserId: c,
      },
    });
    institutionIds.push(institution.id);
  }
  await prisma.playerAffiliation.createMany({ data: [
    { playerUserId: a, institutionId: institutionIds[0], declaredInstitutionName: "École test 1", status: "VERIFIED" },
    { playerUserId: b, institutionId: institutionIds[1], declaredInstitutionName: "École test 2", status: "VERIFIED" },
  ] });
  assert.equal((await listInstitutionPlayers([institutionIds[0]], a)).length, 1);
  assert.equal((await listInstitutionPlayers([institutionIds[0]], b)).length, 0);

  await prisma.user.update({ where: { id: a }, data: { status: "DELETED", deletedAt: new Date() } });
  const replacement = await makePlayer("Hugo", "Akonkwa");
  assert.equal((await ensureCulturalPassport(replacement)).passportNumber, "HA0003-H");

  await prisma.culturalPassportSequence.create({ data: { initials: "ZX", lastNumber: 9998 } });
  ownedSequences.push("ZX");
  const d = await makePlayer("Zara", "Xu");
  const e = await makePlayer("Zoe", "Xavier");
  assert.equal((await ensureCulturalPassport(d)).passportNumber, "ZX9999-H");
  assert((await prisma.culturalPassportSequence.findUniqueOrThrow({ where: { initials: "ZX" } })).exhaustedAt);
  await assert.rejects(ensureCulturalPassport(e), (error) => error.code === "PASSPORT_SEQUENCE_EXHAUSTED");
  const alerts = await prisma.adminRecord.findMany({
    where: {
      domain: "notifications",
      workspaceId: "heritia-platform",
      data: { path: ["resourceId"], equals: "ZX" },
    },
  });
  assert.equal(alerts.length, 1);
  process.stdout.write("Passeports : concurrence, idempotence, séries, permissions, périmètre, suppression logique, épuisement et alerte OK.\n");
} finally {
  if (ownedSequences.includes("ZX")) {
    await prisma.adminRecord.deleteMany({
      where: {
        domain: "notifications",
        workspaceId: "heritia-platform",
        data: { path: ["resourceId"], equals: "ZX" },
      },
    });
  }
  await prisma.culturalPassport.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.playerAffiliation.deleteMany({ where: { institutionId: { in: institutionIds } } });
  await prisma.adminInstitution.deleteMany({ where: { id: { in: institutionIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.culturalPassportSequence.deleteMany({ where: { initials: { in: ownedSequences } } });
  await disconnectPrisma();
}
