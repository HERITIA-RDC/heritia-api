import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { prisma } = require("../../dist/lib/prisma.js");
const directory = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ""));
const credentialPath = path.resolve(directory, "../../.env.validation-finale.local");
const name = "École Gardien de la Mémoire Congolaise — Test";
const email = "ecole-gardien-test@example.test";
const identifier = "ecole-gardien-test.heritia.org";

try {
  const existing = await prisma.adminInstitution.findFirst({
    where: { OR: [{ name }, { officialEmail: email }] },
    select: { id: true, name: true, status: true },
  });
  if (existing) {
    console.log(JSON.stringify({ existing }));
    process.exitCode = 0;
  } else {
    const previous = fs.existsSync(credentialPath)
      ? fs.readFileSync(credentialPath, "utf8")
      : "";
    const stored = previous.match(/^SCHOOL_PASSWORD=(.+)$/m)?.[1];
    const password = stored ?? `Test-${crypto.randomBytes(20).toString("base64url")}!`;
    if (!stored) {
      fs.writeFileSync(credentialPath, `SCHOOL_PASSWORD=${password}\n`, {
        encoding: "utf8",
        flag: previous ? "a" : "wx",
      });
    }

    const fields = {
      accessType: "SCHOOL_ADMIN",
      administrativeIdentifier: identifier,
      password,
      confirmPassword: password,
      organizationName: name,
      description: "Établissement scolaire fictif pour la validation fonctionnelle du parcours HERITIA, de son administration et de son espace joueur.",
      country: "République démocratique du Congo",
      city: "Goma",
      address: "12 avenue de la Mémoire (adresse fictive)",
      officialEmail: email,
      phone: "+243 999 000 001",
      representativeFirstName: "Amina",
      representativeLastName: "Mwamba-Test",
    };
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    const documents = [
      ["school-registration", "Certificat d'enregistrement ou d'agrément"],
      ["school-operation-authorization", "Autorisation de fonctionnement"],
      ["school-representative-letter", "Lettre de désignation du représentant"],
    ];
    form.append("documentManifest", JSON.stringify(documents.map(([requirementId, documentName]) => ({
      requirementId,
      name: documentName,
      required: true,
      field: `documents.${requirementId}`,
    }))));
    for (const [requirementId] of documents) {
      const fileName = `${requirementId}.png`;
      form.append(`documents.${requirementId}`, new Blob([fs.readFileSync(path.join(directory, fileName))], { type: "image/png" }), fileName);
    }
    const response = await fetch("http://127.0.0.1:3002/api/v1/admin-access/registrations/institution", {
      method: "POST",
      body: form,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(JSON.stringify({ status: response.status, code: result.error?.code, message: result.error?.message }));
    console.log(JSON.stringify({
      registrationStatus: response.status,
      applicationId: result.data?.id,
      status: result.data?.status,
      documentCount: result.data?.documents?.length,
    }));
  }
} finally {
  await prisma.$disconnect();
}
