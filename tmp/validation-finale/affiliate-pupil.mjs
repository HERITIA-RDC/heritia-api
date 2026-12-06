import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const { prisma } = require("../../dist/lib/prisma.js");
const directory = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ""));
const root = path.resolve(directory, "../..");
const secrets = dotenv.parse(fs.readFileSync(path.join(root, ".env.validation-finale.local")));
const email = "gabriel-mwamba-test@example.test";
const schoolEmail = "ecole-gardien-test@example.test";

async function api(route, method, body, token, json = true) {
  const response = await fetch(`http://127.0.0.1:3002/api/v1${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(json ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: json ? JSON.stringify(body) : body } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(JSON.stringify({ route, status: response.status, error: result.error }));
  return result.data;
}

try {
  const institution = await prisma.adminInstitution.findFirstOrThrow({
    where: { officialEmail: schoolEmail },
    select: { id: true, name: true, status: true },
  });
  if (institution.status !== "VERIFIED") throw new Error("École de test non vérifiée.");
  const session = await api("/player-auth/login", "POST", { email, password: secrets.PUPIL_PASSWORD });
  let affiliation = await prisma.playerAffiliation.findFirst({ where: {
    player: { user: { email } },
    status: { not: "REVOKED" },
  } });
  if (!affiliation) {
    const details = {
      profileType: "pupil",
      institutionRegistrationMode: "REGISTERED",
      institutionId: institution.id,
      institutionName: institution.name,
      institutionCity: "Goma",
      educationLevel: "Secondaire",
      className: "6e A - Test",
      academicYear: "2026-2027",
      studentNumber: "GM-TEST-001",
    };
    const form = new FormData();
    form.append("affiliation", new Blob([JSON.stringify(details)], { type: "application/json" }), "affiliation.json");
    form.append("ENROLLMENT_PROOF", new Blob([fs.readFileSync(path.join(directory, "pupil-enrollment-proof.png"))], { type: "image/png" }), "pupil-enrollment-proof.png");
    await api("/players/me/affiliations", "POST", form, session.accessToken, false);
    affiliation = await prisma.playerAffiliation.findFirstOrThrow({ where: {
      player: { user: { email } },
      status: { not: "REVOKED" },
    } });
  }
  const player = await prisma.user.findUniqueOrThrow({
    where: { email },
    include: { playerProfile: true, culturalPassport: true },
  });
  const documents = await prisma.playerDocument.findMany({ where: { affiliationId: affiliation.id } });
  console.log(JSON.stringify({
    playerId: player.id,
    institutionId: affiliation.institutionId,
    affiliationId: affiliation.id,
    affiliationStatus: affiliation.status,
    playerType: player.playerProfile?.type,
    playerMode: player.playerProfile?.mode,
    passportNumber: player.culturalPassport?.passportNumber,
    documents: documents.map(({ kind, status }) => ({ kind, status })),
    loginSucceeded: true,
  }));
} finally {
  await prisma.$disconnect();
}
