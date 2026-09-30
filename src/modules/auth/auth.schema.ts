// ─────────────────────────────────────────────────────────────────────────────
// src/modules/auth/auth.schema.ts — Schémas de validation Zod pour l'auth
// ─────────────────────────────────────────────────────────────────────────────
// Zod valide ET type les inputs — pas besoin de types séparés pour les DTOs.
// ─────────────────────────────────────────────────────────────────────────────

import { z } from "zod";

// ── Règles communes ───────────────────────────────────────────────────────────
const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password too long")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[0-9]/, "Password must contain at least one number");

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

export const LoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

export const RefreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

export const ForgotPasswordSchema = z.object({
  email: emailSchema,
});

export const ResetPasswordSchema = z.object({
  token: z.string().min(1, "Token is required"),
  newPassword: passwordSchema,
});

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
