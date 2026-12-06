import { prisma } from "../../lib/prisma.js";
import { BadRequestError, NotFoundError } from "../../utils/errors.js";
import { requirePlayer } from "./player.service.js";
import type {
  PlayerAppearanceUpdate,
  PlayerPreferencesUpdate,
  PlayerProfileUpdate,
} from "./player-personal.schema.js";

export async function playerPersonalProfile(userId: string) {
  const player = await requirePlayer(userId);
  const profile = player.user.profile;
  if (!profile) throw new NotFoundError("Profil du joueur");

  return {
    firstName: player.firstName,
    lastName: player.lastName,
    displayName: profile.displayName,
    bio: profile.bio,
    country: player.country,
    locale: profile.locale,
    profileAvatarId: profile.heritiaAvatarId,
    activeProfileImage: profile.profileImageKind
      ?? (profile.avatarUrl ? "PHOTO" : profile.heritiaAvatarId ? "HERITIA" : null),
    guardianAvatarId: player.guardianAvatarId,
    photoUrl: profile.avatarUrl,
    updatedAt: new Date(Math.max(
      player.updatedAt.getTime(),
      profile.updatedAt.getTime(),
    )).toISOString(),
  };
}

export async function updatePlayerPersonalProfile(
  userId: string,
  input: PlayerProfileUpdate,
) {
  const player = await requirePlayer(userId);
  if (!player.user.profile) throw new NotFoundError("Profil du joueur");

  await prisma.$transaction(async (tx) => {
    if (input.firstName !== undefined || input.lastName !== undefined || input.country !== undefined) {
      await tx.playerProfile.update({
        where: { userId },
        data: {
          firstName: input.firstName,
          lastName: input.lastName,
          country: input.country,
        },
      });
    }
    if (
      input.displayName !== undefined || input.bio !== undefined
      || input.locale !== undefined || input.country !== undefined
    ) {
      await tx.profile.update({
        where: { userId },
        data: {
          displayName: input.displayName,
          bio: input.bio,
          locale: input.locale,
          country: input.country,
        },
      });
    }
  });
  return playerPersonalProfile(userId);
}

export async function updatePlayerAppearance(
  userId: string,
  input: PlayerAppearanceUpdate,
) {
  const player = await requirePlayer(userId);
  if (!player.user.profile) throw new NotFoundError("Profil du joueur");
  if (input.guardianAvatarId !== undefined && player.mode !== "PLAYER") {
    throw new BadRequestError("Activez le mode joueur pour choisir un Gardien.", "PLAYER_MODE_REQUIRED");
  }

  await prisma.$transaction(async (tx) => {
    if (input.profileAvatarId !== undefined) {
      await tx.profile.update({
        where: { userId },
        data: {
          heritiaAvatarId: input.profileAvatarId,
          profileImageKind: input.profileAvatarId
            ? "HERITIA"
            : player.user.profile?.avatarUrl ? "PHOTO" : null,
        },
      });
    }
    if (input.guardianAvatarId !== undefined) {
      await tx.playerProfile.update({
        where: { userId },
        data: { guardianAvatarId: input.guardianAvatarId },
      });
    }
  });
  return playerPersonalProfile(userId);
}

export async function playerPreferences(userId: string) {
  const player = await requirePlayer(userId);
  return {
    notificationSoundEnabled: player.notificationSoundEnabled,
    notificationEmailEnabled: player.notificationEmailEnabled,
    notificationMessageEnabled: player.notificationMessageEnabled,
    notificationInstitutionEnabled: player.notificationInstitutionEnabled,
    reduceMotion: player.reduceMotion,
  };
}

export async function updatePlayerPreferences(
  userId: string,
  input: PlayerPreferencesUpdate,
) {
  await requirePlayer(userId);
  await prisma.playerProfile.update({ where: { userId }, data: input });
  return playerPreferences(userId);
}
