import { z } from "zod";
import { BadRequestError } from "../../utils/errors.js";

const weeklyTreasureResourceSchema = z.object({
  id: z.string().trim().min(1).max(120),
  kind: z.enum(["ARTICLE", "LINK", "DOCUMENT"]),
  title: z.string().trim().min(2).max(200),
  url: z.string().trim().min(1).max(1_500),
}).strict().superRefine((resource, context) => {
  const externalUrl = /^https?:\/\/[^\s]+$/i.test(resource.url);
  const articleUrl = /^\/articles\/lire\/[^/?#]+$/.test(resource.url);
  if ((resource.kind === "ARTICLE" && !articleUrl && !externalUrl)
    || (resource.kind !== "ARTICLE" && !externalUrl)) {
    context.addIssue({ code: "custom", path: ["url"], message: "Adresse de ressource invalide" });
  }
});

export const weeklyTreasureDraftSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(20).max(320),
  story: z.string().trim().min(30).max(3_000),
  imageUrl: z.string().url().regex(/^https?:\/\//).max(1_000),
  sourceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La date doit être choisie dans le calendrier"),
  sourcePlace: z.string().trim().min(2).max(160),
  sourceReference: z.string().trim().min(5).max(500),
  linkedArticleSlug: z.string().trim().min(1).max(200).optional().nullable(),
  linkedResources: z.array(weeklyTreasureResourceSchema).max(20).default([]),
}).strict();

export type WeeklyTreasureDraft = z.infer<typeof weeklyTreasureDraftSchema>;

export const WEEKLY_TREASURE_REPUBLISH_DELAY_MS = 7 * 24 * 60 * 60 * 1_000;

export function parseWeeklyTreasureDraft(value: unknown): WeeklyTreasureDraft {
  const parsed = weeklyTreasureDraftSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(
      parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
      "INVALID_WEEKLY_TREASURE",
    );
  }
  return parsed.data;
}

export function weekStartAt(value: Date): Date {
  const day = value.getUTCDay();
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate() - ((day + 6) % 7)));
}

export function weeklyTreasureRepublishAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + WEEKLY_TREASURE_REPUBLISH_DELAY_MS);
}

export function canRepublishWeeklyTreasure(createdAt: Date, now = new Date()): boolean {
  return now.getTime() >= weeklyTreasureRepublishAt(createdAt).getTime();
}
