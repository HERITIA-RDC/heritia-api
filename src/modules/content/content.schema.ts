import { z } from "zod";
import { BadRequestError } from "../../utils/errors.js";

const contributionTypes = [
  "ARTICLE",
  "MUSEUM_OBJECT",
  "RESEARCH",
  "EDUCATIONAL_RESOURCE",
  "PARK_OBSERVATION",
  "HERITAGE_RECORD",
  "STORY",
  "ARCHIVE",
  "NATURAL_HERITAGE",
  "EXPEDITION",
  "COMMUNITY_CONTRIBUTION",
  "EVENT",
  "MULTIMEDIA_REPORT",
] as const;

const relationTypes = [
  "EXPLORER",
  "CHRONOLOGY",
  "MUSEUM",
  "PARK",
  "MAP",
  "EXPEDITION",
  "QUIZ",
  "COMMUNITY",
  "GUARDIAN",
  "PASSPORT",
  "BADGE",
] as const;

const mediaSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(255),
  type: z.enum(["IMAGE", "DOCUMENT", "PDF", "VIDEO", "AUDIO"]),
  mimeType: z.string().min(1).max(120),
  size: z.number().int().nonnegative().max(100_000_000),
  previewUrl: z.string().url().optional(),
  status: z.enum(["READY", "LOCAL_PREVIEW", "PENDING_UPLOAD"]),
}).strict();

const linkSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(160),
  url: z.string().url(),
}).strict();

export const contributionDraftSchema = z.object({
  title: z.string().trim().min(3).max(240),
  subtitle: z.string().trim().max(320),
  slug: z.string().trim().min(3).max(240).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  shortDescription: z.string().trim().min(10).max(1_000),
  fullDescription: z.string().trim().min(10).max(50_000),
  type: z.enum(contributionTypes),
  category: z.string().trim().min(2).max(160),
  subcategory: z.string().trim().max(160),
  location: z.string().trim().max(240),
  period: z.string().trim().max(160),
  contentDate: z.string().trim().max(40),
  language: z.string().trim().min(2).max(20),
  impact: z.enum(["LOCAL", "INSTITUTIONAL", "REGIONAL", "NATIONAL", "GLOBAL"]),
  relations: z.array(z.enum(relationTypes)).max(20),
  quizEnabled: z.boolean(),
  expeditionEnabled: z.boolean(),
  permanent: z.boolean(),
  publishAt: z.string().datetime({ offset: true }).optional(),
  expireAt: z.string().datetime({ offset: true }).optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(30),
  references: z.array(z.string().trim().min(1).max(500)).max(50),
  sources: z.array(z.string().trim().min(1).max(500)).max(50),
  links: z.array(linkSchema).max(30),
  media: z.array(mediaSchema).max(50),
  internalNotes: z.string().max(10_000),
}).strict();

export type ContributionDraft = z.infer<typeof contributionDraftSchema>;

export function parseContributionDraft(value: unknown): ContributionDraft {
  const result = contributionDraftSchema.safeParse(value);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => `${issue.path.join(".") || "data"}: ${issue.message}`)
      .join("; ");
    throw new BadRequestError(message, "INVALID_CONTRIBUTION");
  }
  return result.data;
}

export function parseVersion(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const result = z.coerce.number().int().positive().safeParse(value);
  if (!result.success) {
    throw new BadRequestError("La version doit être un entier positif.", "INVALID_VERSION");
  }
  return result.data;
}

const expeditionPrerequisitesSchema = z.object({
  minimumLevel: z.number().int().nonnegative().optional(),
  previousExpedition: z.string().max(200).optional(),
  requiredQuiz: z.string().max(200).optional(),
  passportRequirement: z.string().max(300).optional(),
  ageRange: z.string().max(100).optional(),
  institutionMembership: z.boolean().optional(),
  requiredBadge: z.string().max(200).optional(),
  requiredKnowledge: z.string().max(2_000).optional(),
}).strict();

const expeditionStepSchema = z.object({
  id: z.string().min(1).max(120),
  kind: z.enum(["orientation", "reading", "exploration", "reflection"]).optional(),
  title: z.string().trim().min(2).max(240),
  description: z.string().trim().min(2).max(2_000),
  location: z.string().max(240).optional(),
  content: z.string().trim().min(2).max(20_000),
  task: z.string().trim().min(2).max(2_000),
  quiz: z.string().max(200).optional(),
  media: z.string().max(500).optional(),
  checkpoint: z.string().trim().min(2).max(2_000),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  mapResourceId: z.string().max(200).optional(),
  placeId: z.string().max(200).optional(),
  reward: z.string().max(500).optional(),
  unlockCondition: z.string().max(500).optional(),
  attachments: z.array(z.object({
    id: z.string().min(1).max(120),
    kind: z.enum(["BOOK", "VIDEO", "LINK", "IMAGE"]),
    title: z.string().trim().min(2).max(240),
    url: z.string().url().regex(/^https?:\/\//).max(1_000),
  }).strict()).optional(),
}).strict();

const expeditionRewardSchema = z.object({
  points: z.number().int().nonnegative().max(1_000_000),
  badge: z.string().max(200).optional(),
  title: z.string().max(200).optional(),
  passportStamp: z.string().max(200).optional(),
  progression: z.number().min(0).max(100),
  unlock: z.string().max(500).optional(),
}).strict();

export const expeditionDraftSchema = z.object({
  title: z.string().trim().min(3).max(240),
  subtitle: z.string().trim().min(3).max(320),
  description: z.string().trim().min(10).max(50_000),
  coverName: z.string().max(1_000),
  coverImages: z.array(z.string().url().regex(/^https?:\/\//).max(1_000)).max(3).optional(),
  category: z.string().trim().min(2).max(160),
  type: z.string().trim().min(2).max(120),
  difficulty: z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]),
  estimatedDuration: z.string().trim().min(1).max(120),
  startDate: z.string().date(),
  endDate: z.string().date(),
  registrationStart: z.string().date(),
  registrationEnd: z.string().date(),
  location: z.string().trim().min(2).max(240),
  mode: z.enum(["REMOTE", "PHYSICAL", "HYBRID"]),
  participantLimit: z.number().int().positive().max(100_000),
  audience: z.string().trim().min(2).max(300),
  prerequisites: expeditionPrerequisitesSchema,
  steps: z.array(expeditionStepSchema).min(1).max(100),
  reward: expeditionRewardSchema,
}).strict().superRefine((value, ctx) => {
  if (new Set(value.steps.map((step) => step.id)).size !== value.steps.length) {
    ctx.addIssue({ code: "custom", path: ["steps"], message: "Chaque étape doit avoir un identifiant unique." });
  }
  for (const [index, step] of value.steps.entries()) {
    const attachments = step.attachments ?? [];
    if (new Set(attachments.map((attachment) => attachment.id)).size !== attachments.length) {
      ctx.addIssue({ code: "custom", path: ["steps", index, "attachments"], message: "Chaque ressource doit avoir un identifiant unique." });
    }
  }
  if (value.coverImages && new Set(value.coverImages).size !== value.coverImages.length) {
    ctx.addIssue({ code: "custom", path: ["coverImages"], message: "Les images de couverture doivent être distinctes." });
  }
  if (value.endDate < value.startDate) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "La fin doit suivre le début." });
  }
  if (value.registrationEnd < value.registrationStart) {
    ctx.addIssue({ code: "custom", path: ["registrationEnd"], message: "La clôture doit suivre l’ouverture." });
  }
  if (value.registrationEnd >= value.startDate) {
    ctx.addIssue({ code: "custom", path: ["registrationEnd"], message: "Les inscriptions doivent fermer avant la date de début de l’expédition." });
  }
});

export type ExpeditionDraft = z.infer<typeof expeditionDraftSchema>;

export function parseExpeditionDraft(value: unknown): ExpeditionDraft {
  const result = expeditionDraftSchema.safeParse(value);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => `${issue.path.join(".") || "data"}: ${issue.message}`)
      .join("; ");
    throw new BadRequestError(message, "INVALID_EXPEDITION");
  }
  return result.data;
}

const resourceDraftSchema = z.object({
  title: z.string().trim().min(3).max(240),
  category: z.string().trim().min(2).max(160),
  detail: z.string().trim().max(10_000),
}).strict();

export function parseResourceDraft(value: unknown): z.infer<typeof resourceDraftSchema> {
  const result = resourceDraftSchema.safeParse(value);
  if (!result.success) {
    throw new BadRequestError(
      result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
      "INVALID_RESOURCE",
    );
  }
  return result.data;
}
