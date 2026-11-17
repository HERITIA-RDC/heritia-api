import { z } from "zod";
import { BadRequestError } from "../../utils/errors.js";

export const weeklyTreasureDraftSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(20).max(320),
  story: z.string().trim().min(30).max(3_000),
  imageUrl: z.string().url().regex(/^https?:\/\//).max(1_000),
  sourceDate: z.string().trim().min(4).max(120),
  sourcePlace: z.string().trim().min(2).max(160),
  sourceReference: z.string().trim().min(5).max(500),
  linkedArticleSlug: z.string().trim().min(1).max(200).optional().nullable(),
}).strict();

export type WeeklyTreasureDraft = z.infer<typeof weeklyTreasureDraftSchema>;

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
