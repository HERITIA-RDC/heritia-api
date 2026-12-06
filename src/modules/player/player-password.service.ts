import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { passwordSchema } from "../auth/password-policy.js";
import { sendPlayerCode } from "./player-registration.service.js";
import { BadRequestError, ServiceUnavailableError } from "../../utils/errors.js";

const lifetimeMs = 10 * 60 * 1000;
const resendDelayMs = 60 * 1000;

function hashCode(id: string, code: string) {
  return crypto.createHmac("sha256", env.JWT_REFRESH_SECRET)
    .update(`password:${id}:${code}`)
    .digest("hex");
}

function hashGrant(grant: string) {
  return crypto.createHash("sha256").update(grant).digest("hex");
}

function challenge(id: string, email: string, expiresAt: Date) {
  const [local, domain] = email.split("@");
  return {
    resetId: id,
    maskedEmail: `${local?.slice(0, 2) ?? ""}***@${domain ?? ""}`,
    expiresAt: expiresAt.toISOString(),
    resendAvailableAt: new Date(Date.now() + resendDelayMs).toISOString(),
    attemptsRemaining: 5,
  };
}

export const PlayerPasswordService = {
  async forgot(email: string) {
    if (!env.PLAYER_EMAIL_WEBHOOK_URL) {
      throw new ServiceUnavailableError(
        "L'envoi du code de récupération n'est pas configuré.",
        "EMAIL_DELIVERY_UNAVAILABLE",
      );
    }
    const user = await prisma.user.findUnique({
      where: { email },
      include: { playerProfile: true },
    });
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + lifetimeMs);
    if (!user?.playerProfile || user.status !== "ACTIVE" || user.deletedAt) {
      return challenge(id, email, expiresAt);
    }
    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    const record = await prisma.passwordReset.create({
      data: {
        id,
        userId: user.id,
        token: crypto.randomBytes(32).toString("hex"),
        otpHash: hashCode(id, code),
        expiresAt,
        resendAvailableAt: new Date(Date.now() + resendDelayMs),
      },
    });
    try {
      await sendPlayerCode(email, code, "password-reset");
    } catch (error) {
      await prisma.passwordReset.delete({ where: { id } });
      throw error;
    }
    return challenge(record.id, email, record.expiresAt);
  },

  async verify(resetId: string, code: string) {
    if (!/^\d{6}$/.test(code)) throw new BadRequestError("Code invalide.", "OTP_INVALID");
    const record = await prisma.passwordReset.findUnique({ where: { id: resetId } });
    if (!record?.otpHash || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestError("Code expiré.", "OTP_EXPIRED");
    }
    if (record.attemptsRemaining < 1) {
      throw new BadRequestError("Nombre maximal de tentatives atteint.", "OTP_ATTEMPTS_EXCEEDED");
    }
    const supplied = Buffer.from(hashCode(resetId, code), "hex");
    const expected = Buffer.from(record.otpHash, "hex");
    if (!crypto.timingSafeEqual(supplied, expected)) {
      await prisma.passwordReset.update({
        where: { id: resetId },
        data: { attemptsRemaining: { decrement: 1 } },
      });
      throw new BadRequestError("Code incorrect.", "OTP_INVALID");
    }
    const resetGrant = crypto.randomBytes(32).toString("hex");
    await prisma.passwordReset.update({
      where: { id: resetId },
      data: {
        otpHash: null,
        resetGrantHash: hashGrant(resetGrant),
        grantExpiresAt: new Date(Date.now() + lifetimeMs),
      },
    });
    return { resetGrant };
  },

  async reset(resetGrant: string, newPassword: string, confirmPassword: string) {
    const password = passwordSchema.parse(newPassword);
    if (password !== confirmPassword) {
      throw new BadRequestError("Les mots de passe ne correspondent pas.", "PASSWORD_MISMATCH");
    }
    const record = await prisma.passwordReset.findUnique({
      where: { resetGrantHash: hashGrant(resetGrant) },
    });
    if (!record || record.usedAt || !record.grantExpiresAt || record.grantExpiresAt < new Date()) {
      throw new BadRequestError("Autorisation de réinitialisation expirée.", "RESET_GRANT_INVALID");
    }
    const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ usedAt: Date | null }>>`
        SELECT "usedAt" FROM "password_resets" WHERE "id" = ${record.id} FOR UPDATE
      `;
      if (!locked.length || locked[0]?.usedAt) {
        throw new BadRequestError("Autorisation déjà utilisée.", "RESET_GRANT_INVALID");
      }
      await tx.credential.upsert({
        where: { userId_type: { userId: record.userId, type: "PASSWORD" } },
        update: { passwordHash },
        create: { userId: record.userId, type: "PASSWORD", passwordHash },
      });
      await tx.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.passwordReset.update({
        where: { id: record.id },
        data: { usedAt: new Date(), resetGrantHash: null },
      });
    });
  },
};
