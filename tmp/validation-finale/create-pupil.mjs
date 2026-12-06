import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const bcrypt = require("bcryptjs");
const { prisma } = require("../../dist/lib/prisma.js");
const { env } = require("../../dist/config/env.js");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "")), "../..");
const credentialPath = path.join(root, ".env.validation-finale.local");
const email = "gabriel-mwamba-test@example.test";
const username = "gabriel-mwamba-test";

try {
  const previous = fs.existsSync(credentialPath) ? fs.readFileSync(credentialPath, "utf8") : "";
  const secrets = dotenv.parse(previous);
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  let userId = existing?.id;
  if (existing) {
    if (!secrets.PUPIL_PASSWORD) throw new Error("Compte test existant sans secret local ; arrêt sans modification.");
    console.log(JSON.stringify({ existingUserId: existing.id }));
  } else {
    const password = secrets.PUPIL_PASSWORD ?? `Test-${crypto.randomBytes(20).toString("base64url")}!`;
    if (!secrets.PUPIL_PASSWORD) fs.appendFileSync(credentialPath, `PUPIL_PASSWORD=${password}\n`);
    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        profile: { create: {
          username,
          displayName: "Gabriel Mwamba",
          country: "République démocratique du Congo",
          locale: "fr",
        } },
        credentials: { create: { type: "PASSWORD", passwordHash: await bcrypt.hash(password, env.BCRYPT_ROUNDS) } },
        playerProfile: { create: {
          type: "INDEPENDENT",
          mode: "EXPLORER",
          firstName: "Gabriel",
          lastName: "Mwamba",
          country: "République démocratique du Congo",
        } },
      },
      select: { id: true },
    });
    console.log(JSON.stringify({ createdUserId: user.id, emailVerified: true, passwordHashed: true }));
    userId = user.id;
  }
  const learner = await prisma.role.upsert({
    where: { name: "LEARNER" },
    update: {},
    create: { name: "LEARNER", description: "Utilisateur HERITIA Web" },
  });
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId, roleId: learner.id } },
    update: {},
    create: { userId, roleId: learner.id },
  });
  console.log(JSON.stringify({ userId, learnerRoleAssigned: true }));
} finally {
  await prisma.$disconnect();
}
