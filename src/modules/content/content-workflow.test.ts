import assert from "node:assert/strict";
import test from "node:test";
import { BadRequestError } from "../../utils/errors.js";
import {
  contributionDraftSchema,
  expeditionDraftSchema,
  parseContributionDraft,
  parseResourceDraft,
} from "./content.schema.js";
import { transitionFor } from "./content-workflow.js";
import {
  canRepublishWeeklyTreasure,
  weeklyTreasureDraftSchema,
  weeklyTreasureRepublishAt,
  weekStartAt,
} from "./weekly-treasure.schema.js";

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

test("le contrat génère le slug promis par le formulaire", () => {
  const contribution = parseContributionDraft({ ...validDraft, slug: "" });
  assert.equal(contribution.slug, "contribution-de-test");
});

test("un article administratif conserve ses métadonnées éditoriales", () => {
  const article = parseResourceDraft({
    title: "Mémoire orale du Congo",
    category: "Histoire",
    detail: "Présentation éditoriale de la source.",
    slug: "memoire-orale-du-congo",
    summary: "Une synthèse documentée destinée au public HERITIA.",
    content: "Le contenu complet rassemble le contexte, les faits et les références.",
    language: "fr-CD",
    tags: ["mémoire", "histoire"],
    sources: [{ label: "Archives HERITIA", url: "https://heritia.org" }],
    references: ["Référence documentaire"],
    galleryUrls: [],
    featured: true,
  }, "articles");
  assert.equal(article.title, "Mémoire orale du Congo");
  assert.equal("tags" in article, true);
  if ("tags" in article) {
    assert.deepEqual(article.tags, ["mémoire", "histoire"]);
  }
});

test("un article sans aucun contenu éditorial est refusé", () => {
  assert.throws(() => parseResourceDraft({
    title: "Article vide",
    category: "Histoire",
    detail: "",
  }, "articles"), BadRequestError);
});

const expeditionDraft = {
  title: "Expédition de test",
  subtitle: "Parcours documentaire en RDC",
  description: "Un parcours de test avec plusieurs ressources documentaires.",
  coverName: "https://example.org/couverture.jpg",
  coverImages: ["https://example.org/couverture.jpg"],
  category: "Patrimoine",
  type: "CULTURAL_JOURNEY",
  difficulty: "BEGINNER",
  estimatedDuration: "2 h",
  startDate: "2026-12-01",
  endDate: "2026-12-02",
  registrationStart: "2026-11-14",
  registrationEnd: "2026-11-30",
  location: "Kinshasa",
  mode: "HYBRID",
  participantLimit: 25,
  audience: "Familles",
  prerequisites: {},
  steps: [{
    id: "step-1",
    title: "Lecture des sources",
    description: "Explorer les documents.",
    content: "Lire et comparer les sources.",
    task: "Résumer les sources.",
    checkpoint: "Résumé terminé.",
    latitude: -4.325,
    longitude: 15.322,
    attachments: Array.from({ length: 25 }, (_, index) => ({
      id: `document-${index + 1}`,
      kind: "BOOK",
      title: `Document ${index + 1}`,
      url: `https://example.org/document-${index + 1}.pdf`,
    })),
  }],
  reward: { points: 100, progression: 10 },
} as const;

test("une étape peut contenir plus de vingt documents", () => {
  assert.equal(expeditionDraftSchema.safeParse(expeditionDraft).success, true);
});

test("les inscriptions doivent se terminer avant le début de l’expédition", () => {
  assert.equal(expeditionDraftSchema.safeParse({ ...expeditionDraft, registrationEnd: expeditionDraft.startDate }).success, false);
});

const treasureDraft = {
  title: "Une archive à découvrir",
  description: "Cette capsule présente une source historique à vérifier.",
  story: "La notice explique ce que montre la source et distingue le document de son interprétation.",
  imageUrl: "https://example.org/archive.jpg",
  sourceDate: "1900-01-15",
  sourcePlace: "Kinshasa",
  sourceReference: "Catalogue des archives HERITIA, notice de test",
};

test("un trésor hebdomadaire doit contenir une image et une référence", () => {
  assert.equal(weeklyTreasureDraftSchema.safeParse(treasureDraft).success, true);
  assert.equal(weeklyTreasureDraftSchema.safeParse({ ...treasureDraft, sourceReference: "" }).success, false);
  assert.equal(weeklyTreasureDraftSchema.safeParse({ ...treasureDraft, imageUrl: "javascript:alert(1)" }).success, false);
  assert.equal(weeklyTreasureDraftSchema.safeParse({ ...treasureDraft, sourceDate: "vers 1900" }).success, false);
});

test("un trésor accepte des articles, liens et documents ouvrables", () => {
  const linkedResources = [
    { id: "article-1", kind: "ARTICLE", title: "Article HERITIA", url: "/articles/lire/article-heritia" },
    { id: "link-1", kind: "LINK", title: "Archives nationales", url: "https://example.org/archive" },
    { id: "document-1", kind: "DOCUMENT", title: "Notice PDF", url: "https://example.org/notice.pdf" },
  ];
  assert.equal(weeklyTreasureDraftSchema.safeParse({ ...treasureDraft, linkedResources }).success, true);
  assert.equal(weeklyTreasureDraftSchema.safeParse({
    ...treasureDraft,
    linkedResources: [{ id: "bad", kind: "DOCUMENT", title: "Document", url: "javascript:alert(1)" }],
  }).success, false);
});

test("la semaine éditoriale commence le lundi UTC", () => {
  assert.equal(weekStartAt(new Date("2026-11-15T23:59:00Z")).toISOString(), "2026-11-09T00:00:00.000Z");
  assert.equal(weekStartAt(new Date("2026-11-16T00:00:00Z")).toISOString(), "2026-11-16T00:00:00.000Z");
});

test("une archive ne peut être republiée que sept jours après sa création", () => {
  const createdAt = new Date("2026-11-18T08:00:00.000Z");
  assert.equal(weeklyTreasureRepublishAt(createdAt).toISOString(), "2026-11-25T08:00:00.000Z");
  assert.equal(canRepublishWeeklyTreasure(createdAt, new Date("2026-11-25T07:59:59.999Z")), false);
  assert.equal(canRepublishWeeklyTreasure(createdAt, new Date("2026-11-25T08:00:00.000Z")), true);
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
