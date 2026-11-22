// ─────────────────────────────────────────────────────────────────────────────
// src/modules/auth/auth.schema.ts — Schémas de validation Zod pour l'auth
// ─────────────────────────────────────────────────────────────────────────────
// Zod valide ET type les inputs — pas besoin de types séparés pour les DTOs.
// ─────────────────────────────────────────────────────────────────────────────

import { z } from "zod";
import { passwordSchema } from "./password-policy.js";

// ── Règles communes ───────────────────────────────────────────────────────────
const emailSchema = z
  .string()
  .email("Invalid email address")
  .toLowerCase()
  .trim();

const usernameSchema = z
  .string()
  .min(3, "Username must be at least 3 characters")
  .max(30, "Username too long")
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    "Username can only contain letters, numbers, _ and -",
  );

// ── Schémas des routes ────────────────────────────────────────────────────────

export const RegisterSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  username: usernameSchema,
  displayName: z.string().max(50).optional(),
});

export const LoginSchema = z
  .object({
    identifier: z.string().trim().toLowerCase().optional(),
    email: emailSchema.optional(),
    password: z.string().min(1, "Password is required"),
  })
  .refine((value) => Boolean(value.identifier || value.email), {
    message: "Un identifiant administratif ou une adresse e-mail est requis.",
    path: ["identifier"],
  });

export const RefreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

export const ForgotPasswordSchema = z
  .object({
    identifier: z.string().trim().toLowerCase().optional(),
    email: emailSchema.optional(),
  })
  .refine((value) => Boolean(value.identifier || value.email), {
    message: "Un identifiant administratif ou une adresse e-mail est requis.",
    path: ["identifier"],
  });

export const ResetPasswordSchema = z.object({
  token: z.string().min(1, "Token is required"),
  newPassword: passwordSchema,
  confirmPassword: z.string().optional(),
}).refine(
  (value) => !value.confirmPassword || value.newPassword === value.confirmPassword,
  {
    message: "Les deux mots de passe ne correspondent pas.",
    path: ["confirmPassword"],
  },
);

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Le mot de passe actuel est requis."),
  newPassword: passwordSchema,
  confirmPassword: z.string(),
}).refine(
  (value) => value.newPassword === value.confirmPassword,
  {
    message: "Les deux mots de passe ne correspondent pas.",
    path: ["confirmPassword"],
  },
);

export const VerifyEmailSchema = z.object({
  token: z.string().min(1, "Token is required"),
});

// ── Types inférés depuis les schémas ─────────────────────────────────────────
export type RegisterDto = z.infer<typeof RegisterSchema>;
export type LoginDto = z.infer<typeof LoginSchema>;
export type RefreshDto = z.infer<typeof RefreshSchema>;
export type ForgotPasswordDto = z.infer<typeof ForgotPasswordSchema>;
export type ResetPasswordDto = z.infer<typeof ResetPasswordSchema>;
export type VerifyEmailDto = z.infer<typeof VerifyEmailSchema>;
export type ChangePasswordDto = z.infer<typeof ChangePasswordSchema>;
