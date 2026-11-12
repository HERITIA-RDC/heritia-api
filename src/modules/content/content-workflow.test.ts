import assert from "node:assert/strict";
import test from "node:test";
import { BadRequestError } from "../../utils/errors.js";
import { contributionDraftSchema } from "./content.schema.js";
import { transitionFor } from "./content-workflow.js";

const validDraft = {
  title: "Contribution de test",
  subtitle: "Validation automatisée",
  slug: "contribution-de-test",
  shortDescription: "Description courte suffisamment longue.",
  fullDescription: "Description complète suffisamment longue pour le contrat.",
  type: "ARTICLE",
  category: "Test",
  subcategory: "Intégration",
  location: "RDC",
  period: "2026",
  contentDate: "2026-11-11",
  language: "fr",
  impact: "NATIONAL",
  relations: ["CHRONOLOGY"],
  quizEnabled: false,
  expeditionEnabled: false,
  permanent: true,
  tags: ["test"],
  references: ["Référence test"],
  sources: ["Source test"],
  links: [],
  media: [],
  internalNotes: "",
} as const;

test("le contrat accepte une contribution complète", () => {
  assert.equal(contributionDraftSchema.safeParse(validDraft).success, true);
});

test("le contrat refuse un slug non normalisé", () => {
  assert.equal(
    contributionDraftSchema.safeParse({ ...validDraft, slug: "Slug Invalide" }).success,
    false,
  );
});

test("le workflow autorise le parcours éditorial nominal", () => {
  assert.equal(transitionFor("submit", "DRAFT").to, "SUBMITTED");
  assert.equal(transitionFor("start-review", "SUBMITTED").to, "UNDER_REVIEW");
  assert.equal(transitionFor("approve", "UNDER_REVIEW").to, "APPROVED");
  assert.equal(transitionFor("publish", "APPROVED").to, "PUBLISHED");
});

test("le workflow refuse une publication directe depuis un brouillon", () => {
  assert.throws(
    () => transitionFor("publish", "DRAFT"),
    (error: unknown) => error instanceof BadRequestError
      && error.code === "INVALID_STATUS_TRANSITION",
  );
});

test("une publication peut être dépubliée puis archivée", () => {
  assert.equal(transitionFor("unpublish", "PUBLISHED").to, "APPROVED");
  assert.equal(transitionFor("archive", "PUBLISHED").to, "ARCHIVED");
});
