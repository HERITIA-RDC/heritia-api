import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { listPublishedResourcesAdmin } from "../content/docs-resource.repository.js";
import { listPublishedExpeditions } from "../content/docs-expedition.repository.js";
import { asObject } from "../admin/admin.repository.js";
import { playerJourneyStatistics, summarizeJourney } from "./player-journey.service.js";
import { playerQuizStatistics, playerQuizStatisticsForUsers } from "./player-quiz.service.js";
import { issueCulturalPassport, passportView, reportPassportExhaustion } from "./passport.service.js";

const playerInclude = {
  user: { include: { profile: true, culturalPassport: true } },
  affiliations: {
    where: { status: { not: "REVOKED" as const } },
    include: { institution: true, documents: true },
    orderBy: { createdAt: "desc" as const },
    take: 1,
  },
} as const;

export async function requirePlayer(userId: string) {
  const player = await prisma.playerProfile.findUnique({
    where: { userId },
    include: playerInclude,
  });
  if (!player || player.user.deletedAt || player.user.status !== "ACTIVE") {
    throw new ForbiddenError("Compte joueur indisponible.", "PLAYER_REQUIRED");
  }
  return player;
}

export function playerStatistics(experiencePoints: number) {
  const level = Math.floor(experiencePoints / 100) + 1;
  return {
    experiencePoints,
    level,
    levelProgress: experiencePoints % 100,
    quizAttempts: 0,
    quizAverage: 0,
    expeditionsStarted: 0,
    expeditionsCompleted: 0,
    badgesEarned: 0,
    activitiesCompleted: 0,
  };
}

export function playerAffiliation(player: Awaited<ReturnType<typeof requirePlayer>>) {
  const affiliation = player.affiliations[0];
  return affiliation
    ? {
        id: affiliation.id,
        status: affiliation.status,
        institution: affiliation.institution
          ? {
              id: affiliation.institution.id,
              name: affiliation.institution.name,
              type: affiliation.institution.accessType === "SCHOOL_ADMIN" ? "SCHOOL" : "UNIVERSITY",
              country: affiliation.institution.country,
              city: affiliation.institution.city,
            }
          : undefined,
        declaredInstitutionName: affiliation.declaredInstitutionName,
        declaredInstitutionCity: affiliation.declaredInstitutionCity ?? undefined,
        registeredInstitution: Boolean(affiliation.institutionId),
        reviewerLabel: affiliation.institutionId ? "Votre établissement" : "Administration HERITIA",
        createdAt: affiliation.createdAt.toISOString(),
        verifiedAt: affiliation.verifiedAt?.toISOString(),
      }
    : { status: "NONE", registeredInstitution: false };
}

export async function playerOverview(userId: string) {
  const player = await requirePlayer(userId);
  const [journeyStatistics, quizStatistics] = player.mode === "PLAYER"
    ? await Promise.all([
        playerJourneyStatistics(userId),
        playerQuizStatistics(userId),
      ])
    : [{}, {}];
  const affiliation = player.affiliations[0];
  const documentStatuses = affiliation?.documents.map((document) => document.status) ?? [];
  const documentVerificationStatus = !affiliation
    ? "NOT_REQUIRED"
    : !documentStatuses.length ? "PENDING_REVIEW"
    : documentStatuses.every((status) => status === "VERIFIED")
      ? "VERIFIED"
      : documentStatuses.some((status) => status === "REVISION_REQUIRED")
        ? "REVISION_REQUIRED"
        : documentStatuses.some((status) => status === "REJECTED")
          ? "REJECTED"
          : "PENDING_REVIEW";
  return {
    profileType: player.type.toLowerCase(),
    accountStatus: player.user.status,
    emailVerificationStatus: player.user.emailVerified ? "VERIFIED" : "UNVERIFIED",
    playerMode: player.mode,
    culturalPassport: player.user.culturalPassport
      ? passportView(player.user.culturalPassport)
      : null,
    affiliation: playerAffiliation(player),
    documentVerificationStatus,
    statistics: {
      ...playerStatistics(player.experiencePoints + ("rewardPoints" in journeyStatistics ? journeyStatistics.rewardPoints : 0)),
      ...journeyStatistics,
      ...quizStatistics,
    },
  };
}

export async function activatePlayerMode(userId: string) {
  const player = await requirePlayer(userId);
  if (player.type !== "INDEPENDENT") {
    throw new BadRequestError("Ce profil est déjà joueur.", "ALREADY_PLAYER");
  }
  if (!player.user.emailVerified) {
    throw new ForbiddenError("Vérifiez votre adresse e-mail.", "EMAIL_UNVERIFIED");
  }
  try {
    await prisma.$transaction(async (tx) => {
      if (player.mode !== "PLAYER") {
        await tx.playerProfile.update({ where: { userId }, data: { mode: "PLAYER" } });
      }
      await issueCulturalPassport(tx, userId);
    });
  } catch (error) {
    await reportPassportExhaustion(error);
    throw error;
  }
  return playerOverview(userId);
}

export async function playerInstitutionSpace(userId: string) {
  const player = await requirePlayer(userId);
  const affiliation = player.affiliations[0];
  if (!affiliation?.institution) {
    throw new NotFoundError("Espace institutionnel", "INSTITUTION_NOT_FOUND");
  }
  const institution = affiliation.institution;
  const [articles, expeditions] = await Promise.all([
    listPublishedResourcesAdmin("articles", institution.id),
    listPublishedExpeditions(),
  ]);
  const resources = [
    ...articles.filter((item) => item["status"] === "published" && item["publishedAt"])
      .map((item) => ({
        id: String(item["id"]),
        title: String(item["title"]),
        summary: String(item["summary"] ?? item["description"] ?? ""),
        type: "PUBLICATION" as const,
        path: typeof item["slug"] === "string" ? `/articles/lire/${item["slug"]}` : undefined,
      })),
    ...expeditions.filter((item) => (
      asObject(item["provenance"])["workspaceId"] === institution.id
    )).map((item) => ({
      id: String(item["id"]),
      title: String(item["title"]),
      summary: String(item["description"] ?? item["summary"] ?? ""),
      type: "EXPEDITION" as const,
      path: typeof item["slug"] === "string" ? `/expeditions/parcours/${item["slug"]}` : undefined,
    })),
  ];
  return {
    institution: {
      id: institution.id,
      name: institution.name,
      type: institution.accessType === "SCHOOL_ADMIN" ? "SCHOOL" : "UNIVERSITY",
      country: institution.country,
      city: institution.city,
      description: institution.description,
    },
    affiliationStatus: affiliation.status,
    announcements: [],
    resources,
  };
}

export async function listInstitutionPlayers(institutionIds?: readonly string[], userId?: string) {
  const players = await prisma.playerProfile.findMany({
    where: {
      user: { deletedAt: null },
      ...(userId ? { userId } : {}),
      ...(institutionIds ? {
        affiliations: { some: { institutionId: { in: [...institutionIds] }, status: { not: "REVOKED" } } },
      } : {}),
    },
    include: playerInclude,
    orderBy: { createdAt: "desc" },
  });
  const playerIds = players.map((player) => player.userId);
  const [journeyRecords, expeditions, quizByUser] = await Promise.all([
    players.length
      ? prisma.playerJourneyEvent.findMany({
          where: { playerUserId: { in: playerIds } },
        })
      : [],
    players.some((player) => player.mode === "PLAYER")
      ? listPublishedExpeditions()
      : [],
    playerQuizStatisticsForUsers(playerIds),
  ]);
  const journeysByUser = new Map<string, typeof journeyRecords>();
  for (const record of journeyRecords) {
    const records = journeysByUser.get(record.playerUserId) ?? [];
    records.push(record);
    journeysByUser.set(record.playerUserId, records);
  }
  return players.map((player) => {
    const affiliation = player.affiliations[0];
    const journey = summarizeJourney(journeysByUser.get(player.userId) ?? [], expeditions);
    const statistics = {
      ...playerStatistics(player.experiencePoints + journey.rewardPoints),
      ...journey,
      ...quizByUser.get(player.userId),
    };
    return {
      id: player.userId,
      userId: player.userId,
      name: player.user.profile?.displayName ?? `${player.firstName} ${player.lastName}`,
      role: player.type === "PUPIL" ? "Élève" : player.type === "STUDENT" ? "Étudiant" : "Joueur indépendant",
      institution: affiliation?.institution?.name ?? affiliation?.declaredInstitutionName ?? "",
      workspaceId: affiliation?.institutionId ?? "",
      groups: affiliation?.className ? [affiliation.className] : [],
      level: statistics.level,
      levelName: `Niveau ${statistics.level}`,
      levelProgress: statistics.levelProgress,
      culturalPassport: {
        passportNumber: player.user.culturalPassport?.passportNumber ?? null,
        issuedAt: player.user.culturalPassport?.issuedAt.toISOString() ?? null,
        stamps: journey.expeditionsCompleted, regionsExplored: 0, periodsExplored: 0,
      },
      badges: journey.badges,
      expeditionsCompleted: statistics.expeditionsCompleted,
      activeExpeditions: Math.max(0, statistics.expeditionsStarted - statistics.expeditionsCompleted),
      quizAverage: statistics.quizAverage,
      quizAttempts: statistics.quizAttempts,
      totalScore: statistics.experiencePoints,
      streak: 0,
      museumActivities: 0,
      communityActivities: 0,
      achievements: [],
      activity: (journeysByUser.get(player.userId) ?? []).map((event) => ({
        id: event.id,
        type: event.type,
        expeditionId: event.expeditionId,
        stepId: event.stepId,
        at: event.createdAt.toISOString(),
      })),
      profileType: player.type.toLowerCase(),
      playerMode: player.mode,
      accountStatus: player.user.status,
      affiliationStatus: affiliation?.status ?? "NONE",
      documentVerificationStatus: !affiliation ? "NOT_REQUIRED"
        : affiliation.documents.length
          && affiliation.documents.every((document) => document.status === "VERIFIED")
          ? "VERIFIED"
          : affiliation.documents.some((document) => document.status === "REVISION_REQUIRED")
            ? "REVISION_REQUIRED"
            : affiliation.documents.some((document) => document.status === "REJECTED")
              ? "REJECTED"
              : "PENDING_REVIEW",
      emailVerified: player.user.emailVerified,
      joinedAt: player.user.createdAt.toISOString(),
      affiliatedAt: affiliation?.createdAt.toISOString(),
      educationLevel: affiliation?.educationLevel,
      studentNumber: affiliation?.studentNumber,
      avatarUrl: player.user.profile?.avatarUrl,
    };
  });
}
