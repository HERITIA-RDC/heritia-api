import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { createNotificationRecord } from "../admin/notification-record.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";

export const CULTURAL_PASSPORT_PATTERN = /^[A-Z]{2}(?!0000)[0-9]{4}-H$/;

export class PassportSequenceExhaustedError extends ConflictError {
  constructor(public readonly initials: string) {
    super(`La séquence ${initials} est épuisée. Contactez l'administration HERITIA.`, "PASSPORT_SEQUENCE_EXHAUSTED");
  }
}

function initial(value: string): string {
  const normalized = value.trim().replace(/\s+/g, " ")
    .replace(/^[\s'’-]+/, "")
    .replace(/[Ææ]/g, "A").replace(/[Œœ]/g, "O")
    .normalize("NFKD").replace(/\p{M}/gu, "").toUpperCase();
  const letter = normalized[0];
  if (!letter || !/^[A-Z]$/.test(letter)) {
    throw new BadRequestError(
      "Corrigez le prénom et le nom du joueur avant la délivrance du passeport.",
      "PASSPORT_IDENTITY_INVALID",
    );
  }
  return letter;
}

export function passportInitials(firstName: string, lastName: string): string {
  return initial(firstName) + initial(lastName);
}

export function formatPassportNumber(initials: string, sequenceNumber: number): string {
  if (!/^[A-Z]{2}$/.test(initials) || !Number.isInteger(sequenceNumber)
    || sequenceNumber < 1 || sequenceNumber > 9999) {
    throw new BadRequestError("Numéro de passeport invalide.", "PASSPORT_NUMBER_INVALID");
  }
  return `${initials}${String(sequenceNumber).padStart(4, "0")}-H`;
}

export function normalizePassportSearch(value: string): string {
  const number = value.trim().toUpperCase();
  if (!CULTURAL_PASSPORT_PATTERN.test(number)) {
    throw new BadRequestError("Numéro de passeport invalide.", "PASSPORT_NUMBER_INVALID");
  }
  return number;
}

export async function issueCulturalPassport(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  // Le verrou du joueur sérialise les appels concurrents pour un même propriétaire.
  const locked = await tx.$queryRaw<Array<{ userId: string }>>`
    SELECT "userId" FROM "player_profiles" WHERE "userId" = ${userId} FOR UPDATE
  `;
  if (!locked.length) throw new NotFoundError("Joueur", "PLAYER_NOT_FOUND");
  const existing = await tx.culturalPassport.findUnique({ where: { userId } });
  if (existing) return existing;

  const player = await tx.playerProfile.findUniqueOrThrow({
    where: { userId },
    include: { user: true },
  });
  if (player.mode !== "PLAYER" || player.user.status !== "ACTIVE"
    || player.user.deletedAt || !player.user.emailVerified) {
    throw new ForbiddenError("Compte joueur actif et vérifié requis.", "PASSPORT_PLAYER_REQUIRED");
  }
  const initials = passportInitials(player.firstName, player.lastName);
  // L'UPSERT verrouille une seule ligne par paire d'initiales, même entre instances API.
  const next = await tx.$queryRaw<Array<{ lastNumber: number }>>`
    INSERT INTO "cultural_passport_sequences" ("initials", "lastNumber")
    VALUES (${initials}, 1)
    ON CONFLICT ("initials") DO UPDATE
      SET "lastNumber" = "cultural_passport_sequences"."lastNumber" + 1
      WHERE "cultural_passport_sequences"."lastNumber" < 9999
    RETURNING "lastNumber"
  `;
  const sequenceNumber = next[0]?.lastNumber;
  if (!sequenceNumber) {
    throw new PassportSequenceExhaustedError(initials);
  }
  const passportNumber = formatPassportNumber(initials, sequenceNumber);
  const passport = await tx.culturalPassport.create({
    data: { userId, initials, sequenceNumber, passportNumber },
  });
  if (sequenceNumber === 9999) await notifyExhaustedSequence(tx, initials);
  return passport;
}

export async function ensureCulturalPassport(userId: string) {
  try {
    return await prisma.$transaction((tx) => issueCulturalPassport(tx, userId));
  } catch (error) {
    await reportPassportExhaustion(error);
    throw error;
  }
}

async function notifyExhaustedSequence(tx: Prisma.TransactionClient, initials: string) {
  const firstAlert = await tx.$queryRaw<Array<{ initials: string }>>`
      UPDATE "cultural_passport_sequences"
      SET "exhaustedAt" = NOW()
      WHERE "initials" = ${initials} AND "exhaustedAt" IS NULL
      RETURNING "initials"
    `;
  if (!firstAlert.length) return;
  await createNotificationRecord(tx, {
      targetUserId: "*",
      actor: "HERITIA",
      action: "Séquence de passeports épuisée",
      resource: initials,
      resourceId: initials,
      workspaceId: "heritia-platform",
      workspaceName: "Administration HERITIA",
      category: "SYSTEM",
      detail: `La série ${initials} a atteint 9999. Aucune nouvelle attribution n'est possible pour ces initiales.`,
  });
}

/** Appelé après l'annulation de la transaction d'attribution pour conserver l'alerte. */
export async function reportPassportExhaustion(error: unknown): Promise<void> {
  if (!(error instanceof PassportSequenceExhaustedError)) return;
  await prisma.$transaction((tx) => notifyExhaustedSequence(tx, error.initials));
}

export function passportView(passport: {
  passportNumber: string;
  issuedAt: Date;
}) {
  return {
    passportNumber: passport.passportNumber,
    issuedAt: passport.issuedAt.toISOString(),
  };
}
