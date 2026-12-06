import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 256;

const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "87654321",
  "admin123",
  "abcdefgh",
  "abcdefghij",
  "azerty123",
  "bonjour123",
  "heritia123",
  "iloveyou",
  "letmein123",
  "motdepasse",
  "password",
  "password1",
  "qwerty123",
  "qwertyui",
  "qwertyuiop",
  "welcome1",
]);

function isRepeatedSequence(value: string): boolean {
  return /^(.)\1+$/.test(value) || /^(.{1,4})\1{2,}$/.test(value);
}

export function isCommonPassword(value: string): boolean {
  const normalized = value.toLocaleLowerCase("fr");
  return COMMON_PASSWORDS.has(normalized) || isRepeatedSequence(normalized);
}

/**
 * Politique partagée par l'inscription, la réinitialisation et le changement
 * de mot de passe. Les phrases de passe sont acceptées sans imposer une
 * combinaison arbitraire de majuscules, chiffres et symboles.
 */
export const passwordSchema = z
  .string()
  .min(
    PASSWORD_MIN_LENGTH,
    `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`,
  )
  .max(
    PASSWORD_MAX_LENGTH,
    `Le mot de passe ne peut pas dépasser ${PASSWORD_MAX_LENGTH} caractères.`,
  )
  .refine(
    (password) => !isCommonPassword(password),
    "Ce mot de passe est trop courant ou trop facile à deviner.",
  );
