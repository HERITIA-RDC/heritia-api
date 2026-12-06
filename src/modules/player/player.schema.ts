import { z } from "zod";
import { passwordSchema } from "../auth/password-policy.js";

export const playerRegistrationSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  username: z.string().regex(/^[a-zA-Z0-9_-]{3,30}$/),
  email: z.string().email().trim().toLowerCase(),
  birthDate: z.coerce.date().refine((date) => {
    const age = (Date.now() - date.getTime()) / (365.2425 * 24 * 60 * 60 * 1000);
    return age >= 5 && age <= 120;
  }, "Date de naissance invalide."),
  sex: z.enum(["female", "male", "other", "prefer-not-to-say"]),
  country: z.string().trim().min(1).max(100),
  profileType: z.enum(["independent", "pupil", "student"]),
  institutionRegistrationMode: z.enum(["REGISTERED", "UNREGISTERED"]).optional(),
  institutionId: z.string().optional(),
  institutionName: z.string().trim().max(200).optional(),
  institutionCity: z.string().trim().max(100).optional(),
  educationLevel: z.string().trim().max(100).optional(),
  className: z.string().trim().max(100).optional(),
  studyField: z.string().trim().max(100).optional(),
  faculty: z.string().trim().max(100).optional(),
  program: z.string().trim().max(100).optional(),
  academicYear: z.string().trim().max(50).optional(),
  studentNumber: z.string().trim().max(100).optional(),
  password: passwordSchema,
}).superRefine((value, context) => {
  if (value.profileType === "independent") return;
  if (!value.institutionRegistrationMode) {
    context.addIssue({ code: "custom", path: ["institutionRegistrationMode"], message: "Établissement requis." });
  }
  if (value.institutionRegistrationMode === "REGISTERED" && !value.institutionId) {
    context.addIssue({ code: "custom", path: ["institutionId"], message: "Sélectionnez un établissement." });
  }
  if (value.institutionRegistrationMode === "UNREGISTERED" && !value.institutionName) {
    context.addIssue({ code: "custom", path: ["institutionName"], message: "Indiquez votre établissement." });
  }
});

export type PlayerRegistrationInput = z.infer<typeof playerRegistrationSchema>;

export const playerAffiliationSchema = z.object({
  profileType: z.enum(["pupil", "student"]),
  institutionRegistrationMode: z.enum(["REGISTERED", "UNREGISTERED"]),
  institutionId: z.string().optional(),
  institutionName: z.string().trim().min(1).max(200),
  institutionCity: z.string().trim().max(100).optional(),
  educationLevel: z.string().trim().min(1).max(100),
  className: z.string().trim().max(100).optional(),
  studyField: z.string().trim().max(100).optional(),
  faculty: z.string().trim().max(100).optional(),
  program: z.string().trim().max(100).optional(),
  academicYear: z.string().trim().max(50).optional(),
  studentNumber: z.string().trim().min(1).max(100),
});

export const sendPlayerMessageSchema = z.object({
  threadId: z.string().optional(),
  parentMessageId: z.string().optional(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10000),
  institutionId: z.string().optional(),
});

export const playerMessageThreadStateSchema = z.object({
  important: z.boolean().optional(),
  archived: z.boolean().optional(),
}).strict().refine((value) => value.important !== undefined || value.archived !== undefined, {
  message: "Aucun état de conversation fourni.",
});
