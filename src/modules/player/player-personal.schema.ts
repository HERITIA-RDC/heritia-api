import { z } from "zod";

export const heritiaAvatarIdSchema = z.string().regex(
  /^avatar-(0[2-9]|1[0-6])$/,
  "Avatar HERITIA inconnu.",
);

export const playerProfileUpdateSchema = z.object({
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  displayName: z.string().trim().min(1).max(100).nullable().optional(),
  bio: z.string().trim().max(1000).nullable().optional(),
  country: z.string().trim().min(1).max(100).nullable().optional(),
  locale: z.enum(["fr", "en"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "Aucune modification fournie.",
});

export const playerAppearanceUpdateSchema = z.object({
  profileAvatarId: heritiaAvatarIdSchema.nullable().optional(),
  guardianAvatarId: heritiaAvatarIdSchema.nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "Aucune modification fournie.",
});

export const playerPreferencesUpdateSchema = z.object({
  notificationSoundEnabled: z.boolean().optional(),
  notificationEmailEnabled: z.boolean().optional(),
  notificationMessageEnabled: z.boolean().optional(),
  notificationInstitutionEnabled: z.boolean().optional(),
  reduceMotion: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "Aucune modification fournie.",
});

export type PlayerProfileUpdate = z.infer<typeof playerProfileUpdateSchema>;
export type PlayerAppearanceUpdate = z.infer<typeof playerAppearanceUpdateSchema>;
export type PlayerPreferencesUpdate = z.infer<typeof playerPreferencesUpdateSchema>;
