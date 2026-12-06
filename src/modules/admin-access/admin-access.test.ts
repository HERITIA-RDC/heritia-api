import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  ADMIN_ACCESS_CATALOG,
  ADMIN_ACCESS_PERMISSIONS,
  expectedKind,
} from "./admin-access.catalog.js";
import {
  parseDocumentManifest,
  parseInstitutionApplication,
} from "./admin-access.schema.js";
import {
  cleanupApplicationDocuments,
  storeApplicationDocuments,
} from "./document-storage.js";
import { DOCUMENT_REQUIREMENTS } from "./document-requirements.js";
import { passwordSchema } from "../auth/password-policy.js";

test("le catalogue serveur conserve les treize catégories administratives", () => {
  const entries = Object.entries(ADMIN_ACCESS_CATALOG);
  assert.equal(entries.length, 13);
  assert.equal(entries.filter(([, item]) => item.kind === "INSTITUTION").length, 5);
  assert.equal(entries.filter(([, item]) => item.kind === "PROFESSIONAL").length, 7);
  assert.equal(expectedKind("HERITIA_ADMIN"), null);

  for (const [accessType, item] of entries) {
    const requirements = DOCUMENT_REQUIREMENTS[accessType as keyof typeof DOCUMENT_REQUIREMENTS];
    if (item.publicRegistration) {
      assert.ok(requirements.length >= 3);
      assert.ok(requirements.some((document) => document.required));
    }
  }
});

test("les administrateurs institutionnels peuvent charger leurs affectations", () => {
  const institutionTypes = [
    "SCHOOL_ADMIN",
    "UNIVERSITY_ADMIN",
    "MUSEUM_ADMIN",
    "NATIONAL_PARK_ADMIN",
    "COMMUNITY_ADMIN",
  ] as const;

  for (const accessType of institutionTypes) {
    assert.ok(
      ADMIN_ACCESS_PERMISSIONS[accessType].includes("assignments.read"),
    );
    assert.ok(
      ADMIN_ACCESS_PERMISSIONS[accessType].includes("assignments.update"),
    );
    assert.ok(
      ADMIN_ACCESS_PERMISSIONS[accessType].includes("communities.read"),
    );
  }
});

test("la politique serveur accepte les phrases de passe et refuse les secrets faibles", () => {
  assert.equal(passwordSchema.safeParse("ma longue phrase de passe heritia").success, true);
  assert.equal(passwordSchema.safeParse("kivupatrimoine").success, true);
  assert.equal(passwordSchema.safeParse("court").success, false);
  assert.equal(passwordSchema.safeParse("password").success, false);
  assert.equal(passwordSchema.safeParse("12345678").success, false);
});

test("une demande institutionnelle respecte le contrat multipart du frontend", () => {
  const form = new FormData();
  const values = {
    accessType: "MUSEUM_ADMIN",
    organizationName: "Musée national de test",
    description: "Une institution culturelle utilisée pour valider le contrat serveur.",
    country: "République démocratique du Congo",
    city: "Kinshasa",
    address: "Avenue du test 10",
    officialEmail: "musee-test@example.org",
    phone: "+243810000000",
    website: "https://example.org",
    representativeFirstName: "Amina",
    representativeLastName: "Test",
    administrativeIdentifier: "musee-test.heritia.org",
    password: "une phrase de passe solide",
    confirmPassword: "une phrase de passe solide",
  };
  for (const [name, value] of Object.entries(values)) form.append(name, value);
  const manifest = [{
    requirementId: "museum-registration",
    name: "Certificat d'enregistrement ou de reconnaissance",
    required: true,
    field: "documents.museum-registration",
  }];
  form.append("documentManifest", JSON.stringify(manifest));

  const parsed = parseInstitutionApplication(form);
  assert.equal(parsed.administrativeIdentifier, "musee-test.heritia.org");
  assert.equal(parseDocumentManifest(form)[0]?.requirementId, "museum-registration");
});

test("le stockage valide le contenu réel d'un justificatif PDF", async () => {
  const applicationId = crypto.randomUUID();
  const form = new FormData();
  const requirements = DOCUMENT_REQUIREMENTS.HISTORIAN;
  const required = requirements.filter((item) => item.required);
  const manifest = required.map((item) => ({
    requirementId: item.id,
    name: item.name,
    required: item.required,
    field: `documents.${item.id}`,
  }));
  for (const item of manifest) {
    form.append(
      item.field,
      new File(["%PDF-1.4\n%%EOF"], `${item.requirementId}.pdf`, {
        type: "application/pdf",
      }),
    );
  }

  try {
    const documents = await storeApplicationDocuments({
      applicationId,
      form,
      manifest,
      requirements,
    });
    assert.equal(
      documents.filter((document) => document.status === "UPLOADED").length,
      required.length,
    );
    assert.ok(documents.every((document) => document.status !== "UPLOADED" || document.sha256));
  } finally {
    await cleanupApplicationDocuments(applicationId);
  }
});
