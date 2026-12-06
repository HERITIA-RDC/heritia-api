import "dotenv/config";
import { prisma } from "../lib/prisma.js";

async function audit() {
  const [legacyLearners, unverifiedPlayers, institutionalWithoutAffiliation,
    verifiedWithUnreviewedDocuments, unregisteredInstitutions,
    affiliationsWithoutActiveAdmin] = await Promise.all([
    prisma.user.findMany({
      where: {
        deletedAt: null,
        playerProfile: null,
        roles: { some: { role: { name: "LEARNER" } } },
      },
      select: { id: true, emailVerified: true },
    }),
    prisma.playerProfile.findMany({
      where: { user: { emailVerified: false, deletedAt: null } },
      select: { userId: true },
    }),
    prisma.playerProfile.findMany({
      where: {
        type: { in: ["PUPIL", "STUDENT"] },
        affiliations: { none: { status: { not: "REVOKED" } } },
      },
      select: { userId: true },
    }),
    prisma.playerAffiliation.findMany({
      where: {
        status: "VERIFIED",
        documents: { some: { status: { not: "VERIFIED" } } },
      },
      select: { id: true },
    }),
    prisma.playerAffiliation.findMany({
      where: { institutionId: null, status: "DECLARED" },
      select: { id: true },
    }),
    prisma.playerAffiliation.findMany({
      where: {
        institutionId: { not: null },
        status: "DECLARED",
        institution: { is: { accounts: { none: { status: "ACTIVE" } } } },
      },
      select: { id: true },
    }),
  ]);
  console.log(JSON.stringify({
    legacyLearners,
    unverifiedPlayers: unverifiedPlayers.map((item) => item.userId),
    institutionalWithoutAffiliation: institutionalWithoutAffiliation.map((item) => item.userId),
    verifiedWithUnreviewedDocuments: verifiedWithUnreviewedDocuments.map((item) => item.id),
    unregisteredInstitutions: unregisteredInstitutions.map((item) => item.id),
    affiliationsWithoutActiveAdmin: affiliationsWithoutActiveAdmin.map((item) => item.id),
  }, null, 2));
}

audit()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Audit impossible.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
