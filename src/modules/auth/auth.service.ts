// ─────────────────────────────────────────────────────────────────────────────
// src/modules/auth/auth.service.ts — Logique métier de l'authentification
// ─────────────────────────────────────────────────────────────────────────────
// Le service ne touche pas à Express (Request/Response) — pure logique métier.
// Ça facilite les tests unitaires et la réutilisation.
// ─────────────────────────────────────────────────────────────────────────────

import bcrypt from "bcryptjs";
import crypto from "crypto";
import type { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../lib/prisma.js";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  getRefreshTokenExpiry,
} from "../../lib/jwt.js";
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  BadRequestError,
} from "../../utils/errors.js";
import { env } from "../../config/env.js";
import type {
  RegisterDto,
  LoginDto,
  RefreshDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  VerifyEmailDto,
  ChangePasswordDto,
} from "./auth.schema.js";
import { AdminAccessService } from "../admin-access/admin-access.service.js";

// ── Types de retour ───────────────────────────────────────────────────────────

interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

interface AuthResult extends AuthTokens {
  user: {
    id: string;
    email: string;
    username: string;
    displayName: string | null;
    emailVerified: boolean;
    roles: string[];
    administrativeIdentifier?: string;
    accountStatus?: string;
    memberships?: readonly {
      workspace: {
        id: string;
        type: string;
        name: string;
        scope: string;
      };
      roles: readonly {
        id: string;
        name: string;
        permissions: readonly string[];
      }[];
      permissions: readonly string[];
    }[];
  };
}

// ── Helpers privés ────────────────────────────────────────────────────────────

/** Récupère les noms de rôles d'un utilisateur */
async function getUserRoles(userId: string): Promise<string[]> {
  const userRoles = await prisma.userRole.findMany({
    where: { userId },
    include: { role: true },
  });
  return userRoles.map((ur: { role: { name: string } }) => ur.role.name);
}

const ADMINISTRATIVE_IDENTIFIER_SUFFIX = ".heritia.org";

interface ResolvedLoginIdentity {
  userId?: string;
  adminAccount?: {
    userId: string;
    status: string;
  } | null;
}

/**
 * Résout aussi les comptes centraux créés par le bootstrap.
 *
 * Les comptes institutionnels possèdent une ligne AdminAccessAccount. Les
 * comptes centraux HERITIA utilisent leur nom de profil comme partie gauche
 * de l'identifiant, par exemple `superadmin.heritia.org` -> `superadmin`.
 */
async function resolveLoginIdentity(
  identifier: string,
  email?: string,
): Promise<ResolvedLoginIdentity> {
  const isAdministrativeIdentifier = identifier.endsWith(
    ADMINISTRATIVE_IDENTIFIER_SUFFIX,
  );
  const adminAccount = isAdministrativeIdentifier
    ? await prisma.adminAccessAccount.findUnique({
        where: { administrativeIdentifier: identifier },
        select: { userId: true, status: true },
      })
    : null;

  let userId = adminAccount?.userId;

  if (!userId && isAdministrativeIdentifier) {
    const username = identifier.slice(
      0,
      -ADMINISTRATIVE_IDENTIFIER_SUFFIX.length,
    );
    const centralProfile = await prisma.profile.findUnique({
      where: { username },
      select: { userId: true },
    });
    userId = centralProfile?.userId;
  }

  if (!userId) {
    const emailUser = await prisma.user.findUnique({
      where: { email: email ?? identifier },
      select: { id: true },
    });
    userId = emailUser?.id;
  }

  const resolvedAdminAccount = adminAccount ?? (userId
    ? await prisma.adminAccessAccount.findUnique({
        where: { userId },
        select: { userId: true, status: true },
      })
    : null);

  return {
    userId,
    adminAccount: resolvedAdminAccount,
  };
}

/** Crée une session DB et génère les tokens */
async function createSession(
  userId: string,
  meta: { userAgent?: string; ipAddress?: string },
): Promise<AuthTokens> {
  // Récupérer les rôles pour les inclure dans l'access token
  const roles = await getUserRoles(userId);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

  const refreshToken = generateRefreshToken({
    sub: userId,
    sessionId: crypto.randomUUID(), // unique par session
  });

  // Persister la session en DB pour permettre la révocation
  await prisma.session.create({
    data: {
      userId,
      refreshToken,
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
      expiresAt: getRefreshTokenExpiry(),
    },
  });

  const accessToken = generateAccessToken({
    sub: userId,
    email: user.email,
    roles,
  });

  return { accessToken, refreshToken };
}

// ── Service ───────────────────────────────────────────────────────────────────

export const AuthService = {
  /**
   * Inscription avec email/password.
   * Crée User + Profile + Credential + Session + token de vérification email.
   */
  async register(
    dto: RegisterDto,
    meta: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> {
    // Vérifier si l'email ou le username est déjà utilisé
    const [existingEmail, existingUsername] = await Promise.all([
      prisma.user.findUnique({ where: { email: dto.email } }),
      prisma.profile.findUnique({ where: { username: dto.username } }),
    ]);

    if (existingEmail) {
      throw new ConflictError("Email already in use", "EMAIL_CONFLICT");
    }
    if (existingUsername) {
      throw new ConflictError("Username already taken", "USERNAME_CONFLICT");
    }

    // Hasher le mot de passe
    const passwordHash = await bcrypt.hash(dto.password, env.BCRYPT_ROUNDS);

    // Créer l'utilisateur, le profil et le credential dans une transaction
    // Si l'une échoue → rollback complet
    const user = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const newUser = await tx.user.create({
        data: {
          email: dto.email,
          profile: {
            create: {
              username: dto.username,
              displayName: dto.displayName ?? null,
            },
          },
          credentials: {
            create: {
              type: "PASSWORD",
              passwordHash,
            },
          },
        },
        include: { profile: true },
      });

      // Assigner le rôle LEARNER par défaut
      const learnerRole = await tx.role.findUnique({
        where: { name: "LEARNER" },
      });
      if (learnerRole) {
        await tx.userRole.create({
          data: { userId: newUser.id, roleId: learnerRole.id },
        });
      }

      // Créer un token de vérification email
      await tx.emailVerification.create({
        data: {
          userId: newUser.id,
          token: crypto.randomBytes(32).toString("hex"),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24h
        },
      });

      return newUser;
    });

    // TODO: envoyer l'email de vérification (module email à implémenter)
    // await emailService.sendVerificationEmail(user.email, verificationToken);

    const tokens = await createSession(user.id, meta);
    const roles = await getUserRoles(user.id);

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        username: user.profile?.username ?? "",
        displayName: user.profile?.displayName ?? null,
        emailVerified: user.emailVerified,
        roles,
      },
    };
  },

  /**
   * Connexion email/password.
   */
  async login(
    dto: LoginDto,
    meta: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> {
    // Charger user + credential en une seule requête
    const identifier = dto.identifier ?? dto.email ?? "";
    const identity = await resolveLoginIdentity(identifier, dto.email);
    const userId = identity.userId;
    const resolvedAdminAccount = identity.adminAccount;
    const user = userId
      ? await prisma.user.findUnique({
          where: { id: userId },
          include: {
            credentials: { where: { type: "PASSWORD" } },
            profile: true,
          },
        })
      : null;

    // Même message d'erreur que "user non trouvé" — évite l'énumération d'emails
    if (!user || user.credentials.length === 0) {
      throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
    }

    if (user.status === "SUSPENDED") {
      throw new UnauthorizedError("Account suspended", "ACCOUNT_SUSPENDED");
    }

    if (
      resolvedAdminAccount?.status === "SUSPENDED"
      || resolvedAdminAccount?.status === "REJECTED"
    ) {
      throw new UnauthorizedError("Account suspended", "ACCOUNT_SUSPENDED");
    }

    if (user.deletedAt) {
      throw new UnauthorizedError("Account not found", "INVALID_CREDENTIALS");
    }

    const credential = user.credentials[0]!;
    const isPasswordValid = await bcrypt.compare(
      dto.password,
      credential.passwordHash ?? "",
    );

    if (!isPasswordValid) {
      throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
    }

    const tokens = await createSession(user.id, meta);
    const roles = await getUserRoles(user.id);
    const adminContext = await AdminAccessService.getAuthenticationContext(user.id);

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        username: user.profile?.username ?? "",
        displayName: user.profile?.displayName ?? null,
        emailVerified: user.emailVerified,
        roles,
        ...(adminContext ?? {}),
      },
    };
  },

  /**
   * Renouvelle l'access token à partir d'un refresh token valide.
   */
  async refresh(dto: RefreshDto): Promise<AuthTokens> {
    // Vérifier la signature JWT d'abord (rapide, pas de DB)
    try {
      verifyRefreshToken(dto.refreshToken);
    } catch {
      throw new UnauthorizedError("Invalid refresh token", "TOKEN_INVALID");
    }

    // Vérifier que la session existe et n'est pas révoquée
    const session = await prisma.session.findUnique({
      where: { refreshToken: dto.refreshToken },
      include: {
        user: {
          include: { adminAccessAccount: true },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedError("Session expired or revoked", "SESSION_INVALID");
    }

    if (
      session.user.deletedAt
      || session.user.status !== "ACTIVE"
      || session.user.adminAccessAccount?.status === "SUSPENDED"
      || session.user.adminAccessAccount?.status === "REJECTED"
    ) {
      throw new UnauthorizedError("Account suspended", "ACCOUNT_SUSPENDED");
    }

    // Rotation du refresh token — invalider l'ancien, créer un nouveau
    // Sécurité : si l'ancien token est réutilisé, la session est révoquée
    await prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    const roles = await getUserRoles(session.userId);
    const newRefreshToken = generateRefreshToken({
      sub: session.userId,
      sessionId: crypto.randomUUID(),
    });

    await prisma.session.create({
      data: {
        userId: session.userId,
        refreshToken: newRefreshToken,
        userAgent: session.userAgent,
        ipAddress: session.ipAddress,
        expiresAt: getRefreshTokenExpiry(),
      },
    });

    const accessToken = generateAccessToken({
      sub: session.userId,
      email: session.user.email,
      roles,
    });

    return { accessToken, refreshToken: newRefreshToken };
  },

  /**
   * Révoque la session (logout).
   */
  async logout(refreshToken: string): Promise<void> {
    await prisma.session.updateMany({
      where: { refreshToken, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    // Pas d'erreur si token inconnu — idempotent
  },

  /**
   * Vérifie l'email via token.
   */
  async verifyEmail(dto: VerifyEmailDto): Promise<void> {
    const record = await prisma.emailVerification.findUnique({
      where: { token: dto.token },
    });

    if (!record || record.usedAt) {
      throw new BadRequestError("Invalid or already used token", "TOKEN_INVALID");
    }

    if (record.expiresAt < new Date()) {
      throw new BadRequestError("Verification token expired", "TOKEN_EXPIRED");
    }

    await prisma.$transaction([
      prisma.emailVerification.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: record.userId },
        data: { emailVerified: true },
      }),
    ]);
  },

  /**
   * Envoie un email de reset password.
   * Réponse générique même si email inconnu — évite l'énumération.
   */
  async forgotPassword(dto: ForgotPasswordDto): Promise<void> {
    const identifier = dto.identifier ?? dto.email ?? "";
    const identity = await resolveLoginIdentity(identifier, dto.email);
    const user = identity.userId
      ? await prisma.user.findUnique({ where: { id: identity.userId } })
      : null;

    if (!user) return; // Réponse identique si email inconnu

    const token = crypto.randomBytes(32).toString("hex");

    await prisma.passwordReset.create({
      data: {
        userId: user.id,
        token,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1h
      },
    });

    // TODO: envoyer l'email
    // await emailService.sendPasswordResetEmail(user.email, token);
  },

  /**
   * Réinitialise le mot de passe via token.
   */
  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const record = await prisma.passwordReset.findUnique({
      where: { token: dto.token },
    });

    if (!record || record.usedAt) {
      throw new BadRequestError("Invalid or already used token", "TOKEN_INVALID");
    }

    if (record.expiresAt < new Date()) {
      throw new BadRequestError("Reset token expired", "TOKEN_EXPIRED");
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, env.BCRYPT_ROUNDS);

    await prisma.$transaction([
      // Marquer le token comme utilisé
      prisma.passwordReset.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      // Mettre à jour le mot de passe
      prisma.credential.updateMany({
        where: { userId: record.userId, type: "PASSWORD" },
        data: { passwordHash },
      }),
      // Révoquer toutes les sessions actives — sécurité
      prisma.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.adminAccessAudit.create({
        data: {
          actorUserId: record.userId,
          action: "PASSWORD_RESET",
        },
      }),
    ]);
  },

  /** Modifie le secret et révoque les sessions actives. */
  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const credential = await prisma.credential.findUnique({
      where: {
        userId_type: {
          userId,
          type: "PASSWORD",
        },
      },
    });
    if (!credential?.passwordHash) {
      throw new UnauthorizedError(
        "Mot de passe actuel incorrect.",
        "INVALID_CURRENT_PASSWORD",
      );
    }
    const valid = await bcrypt.compare(dto.currentPassword, credential.passwordHash);
    if (!valid) {
      throw new UnauthorizedError(
        "Mot de passe actuel incorrect.",
        "INVALID_CURRENT_PASSWORD",
      );
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, env.BCRYPT_ROUNDS);
    await prisma.$transaction([
      prisma.credential.update({
        where: { id: credential.id },
        data: { passwordHash },
      }),
      prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.adminAccessAudit.create({
        data: {
          actorUserId: userId,
          action: "PASSWORD_CHANGED",
        },
      }),
      prisma.adminRecord.create({
        data: {
          domain: "notifications",
          workspaceId: "heritia-platform",
          ownerUserId: userId,
          status: "UNREAD",
          data: {
            title: "Mot de passe modifié",
            message: "Le mot de passe de votre compte HERITIA a été modifié.",
            type: "PASSWORD_CHANGED",
            read: false,
            createdAt: new Date().toISOString(),
          },
        },
      }),
    ]);
  },

  /** Récupère le profil de l'utilisateur connecté. */
  async getMe(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: true,
        roles: { include: { role: true } },
      },
    });

    if (!user) throw new NotFoundError("User");

    const adminContext = await AdminAccessService.getAuthenticationContext(userId);
    return {
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      username: user.profile?.username,
      displayName: user.profile?.displayName,
      avatarUrl: user.profile?.avatarUrl,
      bio: user.profile?.bio,
      country: user.profile?.country,
      locale: user.profile?.locale,
      roles: user.roles.map((ur: { role: { name: string } }) => ur.role.name),
      createdAt: user.createdAt,
      ...(adminContext ?? {}),
    };
  },
};
