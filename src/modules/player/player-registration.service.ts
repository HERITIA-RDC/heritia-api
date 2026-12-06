import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { AuthService } from "../auth/auth.service.js";
import {
  BadRequestError,
  ConflictError,
  ServiceUnavailableError,
  UnprocessableEntityError,
} from "../../utils/errors.js";
import { playerAffiliationSchema, playerRegistrationSchema, type PlayerRegistrationInput } from "./player.schema.js";
import { issueCulturalPassport, reportPassportExhaustion } from "./passport.service.js";

const storageRoot = path.resolve(env.PLAYER_DOCUMENT_STORAGE_DIR);
const otpLifetimeMs = 10 * 60 * 1000;
const resendDelayMs = 60 * 1000;
const documentKinds = ["ENROLLMENT_PROOF", "LEARNER_CARD"] as const;

interface StoredDocument {
  kind: string;
  fileName: string;
  mimeType: string;
  size: number;
  storageKey: string;
}

interface RegistrationPayload extends Omit<PlayerRegistrationInput, "password"> {
  documents: StoredDocument[];
}

function otpHash(id: string, code: string): string {
  return crypto.createHmac("sha256", env.JWT_REFRESH_SECRET)
    .update(`${id}:${code}`)
    .digest("hex");
}

function challenge(record: {
  id: string;
  email: string;
  expiresAt: Date;
  resendAvailableAt: Date;
  attemptsRemaining: number;
}) {
  const [local, domain] = record.email.split("@");
  return {
    registrationId: record.id,
    maskedEmail: `${local?.slice(0, 2) ?? ""}***@${domain ?? ""}`,
    expiresAt: record.expiresAt.toISOString(),
    resendAvailableAt: record.resendAvailableAt.toISOString(),
    attemptsRemaining: record.attemptsRemaining,
  };
}

export async function sendPlayerCode(
  email: string,
  code: string,
  purpose: "registration" | "password-reset",
): Promise<void> {
  if (!env.PLAYER_EMAIL_WEBHOOK_URL) {
    throw new ServiceUnavailableError(
      "L'envoi du code de vérification n'est pas configuré.",
      "EMAIL_DELIVERY_UNAVAILABLE",
    );
  }
  let response: Response;
  try {
    response = await fetch(env.PLAYER_EMAIL_WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.PLAYER_EMAIL_WEBHOOK_TOKEN
          ? { Authorization: `Bearer ${env.PLAYER_EMAIL_WEBHOOK_TOKEN}` }
          : {}),
      },
      body: JSON.stringify({
        to: email,
        subject: purpose === "registration"
          ? "Votre code de vérification HERITIA"
          : "Votre code de récupération HERITIA",
        text: `Votre code HERITIA est ${code}. Il expire dans 10 minutes.`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ServiceUnavailableError("L'envoi du code a échoué.", "EMAIL_DELIVERY_UNAVAILABLE");
  }
  if (!response.ok) {
    throw new ServiceUnavailableError("L'envoi du code a échoué.", "EMAIL_DELIVERY_UNAVAILABLE");
  }
}

export async function storeDocuments(
  form: FormData,
  id: string,
  required: boolean,
  onlyKind?: typeof documentKinds[number],
): Promise<StoredDocument[]> {
  const documents: StoredDocument[] = [];
  const folder = path.join(storageRoot, id);
  if (!required && !onlyKind && documentKinds.some((kind) => form.get(kind) instanceof File)) {
    throw new BadRequestError("Aucun justificatif n'est attendu pour ce profil.", "DOCUMENT_UNEXPECTED");
  }
  if (required && !(form.get(onlyKind ?? "ENROLLMENT_PROOF") instanceof File)) {
    throw new UnprocessableEntityError("Le justificatif d'inscription est requis.", "DOCUMENT_REQUIRED");
  }
  try {
    for (const kind of onlyKind ? [onlyKind] : documentKinds) {
      const file = form.get(kind);
      if (!(file instanceof File)) continue;
      if (file.size < 1 || file.size > 10 * 1024 * 1024) {
        throw new UnprocessableEntityError("Taille de justificatif invalide.", "DOCUMENT_SIZE_INVALID");
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      const pdf = bytes.subarray(0, 5).toString("ascii") === "%PDF-";
      const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      const mimeType = pdf ? "application/pdf" : png ? "image/png" : jpeg ? "image/jpeg" : null;
      if (!mimeType) {
        throw new UnprocessableEntityError("Type de justificatif invalide.", "DOCUMENT_TYPE_INVALID");
      }
      await mkdir(folder, { recursive: true });
      const storageKey = `${id}/${kind}`;
      await writeFile(path.join(storageRoot, storageKey), bytes, { flag: "wx" });
      documents.push({ kind, fileName: file.name, mimeType, size: file.size, storageKey });
    }
    return documents;
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}

async function validateInstitution(input: PlayerRegistrationInput): Promise<void> {
  if (input.profileType === "independent" || input.institutionRegistrationMode !== "REGISTERED") return;
  const institution = await prisma.adminInstitution.findFirst({
    where: {
      id: input.institutionId,
      status: "VERIFIED",
      accessType: input.profileType === "pupil" ? "SCHOOL_ADMIN" : "UNIVERSITY_ADMIN",
    },
    select: { id: true },
  });
  if (!institution) {
    throw new BadRequestError("L'établissement sélectionné n'est pas disponible.", "INSTITUTION_INVALID");
  }
}

export const PlayerRegistrationService = {
  async affiliate(userId: string, form: FormData) {
    const raw = form.get("affiliation");
    if (!(raw instanceof File)) throw new BadRequestError("Demande d'affiliation invalide.");
    let input: ReturnType<typeof playerAffiliationSchema.parse>;
    try {
      input = playerAffiliationSchema.parse(JSON.parse(await raw.text()));
    } catch {
      throw new BadRequestError("Informations d'affiliation invalides.", "AFFILIATION_INVALID");
    }
    const player = await prisma.playerProfile.findUnique({
      where: { userId },
      include: { user: true, affiliations: { where: { status: { not: "REVOKED" } } } },
    });
    if (!player || !player.user.emailVerified || player.user.status !== "ACTIVE") {
      throw new BadRequestError("Compte joueur actif requis.", "PLAYER_REQUIRED");
    }
    if (player.affiliations.length) {
      throw new ConflictError("Une affiliation active existe déjà.", "AFFILIATION_EXISTS");
    }
    const institution = input.institutionRegistrationMode === "REGISTERED"
      ? await prisma.adminInstitution.findFirst({
          where: {
            id: input.institutionId,
            status: "VERIFIED",
            accessType: input.profileType === "pupil" ? "SCHOOL_ADMIN" : "UNIVERSITY_ADMIN",
          },
        })
      : null;
    if (input.institutionRegistrationMode === "REGISTERED" && !institution) {
      throw new BadRequestError("Établissement introuvable.", "INSTITUTION_INVALID");
    }
    const storageId = crypto.randomUUID();
    const documents = await storeDocuments(form, storageId, true);
    try {
      await prisma.$transaction(async (tx) => {
        await tx.playerProfile.update({
          where: { userId },
          data: { type: input.profileType === "pupil" ? "PUPIL" : "STUDENT", mode: "PLAYER" },
        });
        await issueCulturalPassport(tx, userId);
        const affiliation = await tx.playerAffiliation.create({
          data: {
            playerUserId: userId,
            institutionId: institution?.id,
            declaredInstitutionName: institution?.name ?? input.institutionName,
            declaredInstitutionCity: input.institutionCity,
            educationLevel: input.educationLevel,
            className: input.className,
            studyField: input.studyField,
            faculty: input.faculty,
            program: input.program,
            academicYear: input.academicYear,
            studentNumber: input.studentNumber,
            documents: { create: documents },
          },
        });
        if (institution) {
          const admins = await tx.adminAccessAccount.findMany({
            where: { institutionId: institution.id, status: "ACTIVE" },
            select: { userId: true },
          });
          for (const admin of admins) {
            await tx.adminRecord.create({
              data: {
                domain: "notifications",
                workspaceId: institution.id,
                ownerUserId: admin.userId,
                data: {
                  targetUserId: admin.userId,
                  actor: "HERITIA",
                  action: "Nouveau joueur à vérifier",
                  resource: player.user.email,
                  resourceId: affiliation.id,
                  category: "AFFILIATION",
                  detail: "Un joueur s'est rattaché à votre établissement.",
                  createdAt: new Date().toISOString(),
                },
              },
            });
          }
        }
      });
    } catch (error) {
      await reportPassportExhaustion(error);
      await rm(path.join(storageRoot, storageId), { recursive: true, force: true });
      throw error;
    }
    const { playerOverview } = await import("./player.service.js");
    return playerOverview(userId);
  },
  async start(form: FormData) {
    const raw = form.get("registration");
    if (!(raw instanceof File)) throw new BadRequestError("Inscription invalide.");
    let input: PlayerRegistrationInput;
    try {
      input = playerRegistrationSchema.parse(JSON.parse(await raw.text()));
    } catch {
      throw new BadRequestError("Informations d'inscription invalides.", "REGISTRATION_INVALID");
    }
    await validateInstitution(input);
    const [emailExists, usernameExists] = await Promise.all([
      prisma.user.findUnique({ where: { email: input.email }, select: { id: true } }),
      prisma.profile.findUnique({ where: { username: input.username }, select: { id: true } }),
    ]);
    if (emailExists) throw new ConflictError("Adresse e-mail déjà utilisée.", "EMAIL_CONFLICT");
    if (usernameExists) throw new ConflictError("Identifiant déjà utilisé.", "USERNAME_CONFLICT");

    const id = crypto.randomUUID();
    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    const documents = await storeDocuments(form, id, input.profileType !== "independent");
    const { password, ...withoutPassword } = input;
    const payload: RegistrationPayload = { ...withoutPassword, documents };
    const now = Date.now();
    try {
      const registration = await prisma.playerRegistration.create({
        data: {
          id,
          email: input.email,
          username: input.username,
          payload: payload as unknown as Prisma.InputJsonValue,
          passwordHash: await bcrypt.hash(password, env.BCRYPT_ROUNDS),
          otpHash: otpHash(id, code),
          expiresAt: new Date(now + otpLifetimeMs),
          resendAvailableAt: new Date(now + resendDelayMs),
        },
      });
      await sendPlayerCode(input.email, code, "registration");
      return challenge(registration);
    } catch (error) {
      await prisma.playerRegistration.deleteMany({ where: { id } });
      await rm(path.join(storageRoot, id), { recursive: true, force: true });
      throw error;
    }
  },

  async resend(id: string) {
    const registration = await prisma.playerRegistration.findUnique({ where: { id } });
    if (!registration || registration.verifiedAt
      || registration.createdAt < new Date(Date.now() - 24 * 60 * 60 * 1000)) {
      throw new BadRequestError("Inscription expirée.", "OTP_EXPIRED");
    }
    if (registration.resendAvailableAt > new Date()) {
      throw new BadRequestError("Veuillez patienter avant un nouvel envoi.", "RESEND_TOO_SOON");
    }
    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    await sendPlayerCode(registration.email, code, "registration");
    const updated = await prisma.playerRegistration.update({
      where: { id },
      data: {
        otpHash: otpHash(id, code),
        attemptsRemaining: 5,
        expiresAt: new Date(Date.now() + otpLifetimeMs),
        resendAvailableAt: new Date(Date.now() + resendDelayMs),
      },
    });
    return challenge(updated);
  },

  async verify(id: string, code: string, meta: { userAgent?: string; ipAddress?: string }) {
    if (!/^\d{6}$/.test(code)) throw new BadRequestError("Code invalide.", "OTP_INVALID");
    const registration = await prisma.playerRegistration.findUnique({ where: { id } });
    if (!registration || registration.verifiedAt || registration.expiresAt < new Date()) {
      throw new BadRequestError("Code expiré.", "OTP_EXPIRED");
    }
    if (registration.attemptsRemaining < 1) {
      throw new BadRequestError("Nombre maximal de tentatives atteint.", "OTP_ATTEMPTS_EXCEEDED");
    }
    const supplied = Buffer.from(otpHash(id, code), "hex");
    const expected = Buffer.from(registration.otpHash, "hex");
    if (!crypto.timingSafeEqual(supplied, expected)) {
      await prisma.playerRegistration.update({
        where: { id },
        data: { attemptsRemaining: { decrement: 1 } },
      });
      throw new BadRequestError("Code incorrect.", "OTP_INVALID");
    }
    const payload = registration.payload as unknown as RegistrationPayload;
    const userId = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; verifiedAt: Date | null }>>`
        SELECT "id", "verifiedAt" FROM "player_registrations"
        WHERE "id" = ${id} FOR UPDATE
      `;
      if (locked[0]?.verifiedAt) throw new ConflictError("Inscription déjà finalisée.", "REGISTRATION_USED");
      const institution = payload.institutionRegistrationMode === "REGISTERED"
        ? await tx.adminInstitution.findFirst({
            where: { id: payload.institutionId, status: "VERIFIED" },
            select: { id: true, name: true },
          })
        : null;
      if (payload.profileType !== "independent" && payload.institutionRegistrationMode === "REGISTERED" && !institution) {
        throw new BadRequestError("L'établissement n'est plus disponible.", "INSTITUTION_INVALID");
      }
      const user = await tx.user.create({
        data: {
          email: registration.email,
          emailVerified: true,
          profile: {
            create: {
              username: registration.username,
              displayName: `${payload.firstName} ${payload.lastName}`,
              country: payload.country,
            },
          },
          credentials: { create: { type: "PASSWORD", passwordHash: registration.passwordHash } },
          playerProfile: {
            create: {
              type: payload.profileType.toUpperCase() as "INDEPENDENT" | "PUPIL" | "STUDENT",
              mode: payload.profileType === "independent" ? "EXPLORER" : "PLAYER",
              firstName: payload.firstName,
              lastName: payload.lastName,
              birthDate: new Date(payload.birthDate),
              sex: payload.sex,
              country: payload.country,
            },
          },
        },
      });
      const learner = await tx.role.upsert({
        where: { name: "LEARNER" },
        update: {},
        create: { name: "LEARNER", description: "Utilisateur HERITIA Web" },
      });
      await tx.userRole.create({ data: { userId: user.id, roleId: learner.id } });
      if (payload.profileType !== "independent") {
        await issueCulturalPassport(tx, user.id);
        const affiliation = await tx.playerAffiliation.create({
          data: {
            playerUserId: user.id,
            institutionId: institution?.id,
            declaredInstitutionName: institution?.name ?? payload.institutionName ?? "",
            declaredInstitutionCity: payload.institutionCity,
            educationLevel: payload.educationLevel,
            className: payload.className,
            studyField: payload.studyField,
            faculty: payload.faculty,
            program: payload.program,
            academicYear: payload.academicYear,
            studentNumber: payload.studentNumber,
            documents: { create: payload.documents.map((document) => ({ ...document })) },
          },
        });
        if (institution) {
          const admins = await tx.adminAccessAccount.findMany({
            where: { institutionId: institution.id, status: "ACTIVE" },
            select: { userId: true },
          });
          for (const admin of admins) {
            await tx.adminRecord.create({
              data: {
                domain: "notifications",
                workspaceId: institution.id,
                ownerUserId: admin.userId,
                data: {
                  targetUserId: admin.userId,
                  actor: "HERITIA",
                  action: "Nouveau joueur à vérifier",
                  resource: `${payload.firstName} ${payload.lastName}`,
                  resourceId: affiliation.id,
                  category: "AFFILIATION",
                  detail: "Un joueur s'est rattaché à votre établissement.",
                  createdAt: new Date().toISOString(),
                },
              },
            });
          }
        }
      }
      await tx.playerRegistration.update({ where: { id }, data: { verifiedAt: new Date(), userId: user.id } });
      return user.id;
    }).catch(async (error: unknown) => {
      await reportPassportExhaustion(error);
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        throw new ConflictError("Ce compte a déjà été créé.", "REGISTRATION_CONFLICT");
      }
      throw error;
    });
    const tokens = await AuthService.issueSession(userId, meta);
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { profile: true, playerProfile: true },
    });
    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        username: user.profile?.username ?? "",
        displayName: user.profile?.displayName ?? null,
        avatarUrl: user.profile?.avatarUrl ?? null,
        emailVerified: true,
        roles: ["LEARNER"],
        profileType: user.playerProfile?.type.toLowerCase(),
        accountStatus: "ACTIVE",
        emailVerificationStatus: "VERIFIED",
        playerMode: user.playerProfile?.mode,
      },
    };
  },
};
