import crypto from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { verifyAccessToken } from "../../lib/jwt.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { rateLimit } from "../../middlewares/rateLimit.js";
import { AuthService } from "../auth/auth.service.js";
import { LoginSchema, RefreshSchema } from "../auth/auth.schema.js";
import { parseMultipartRequest } from "../admin-access/multipart.js";
import { asObject, createRecord, listRecords, updateRecord } from "../admin/admin.repository.js";
import { createNotificationRecord } from "../admin/notification-record.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import { env } from "../../config/env.js";
import { PlayerRegistrationService, storeDocuments } from "./player-registration.service.js";
import { activatePlayerMode, playerAffiliation, playerInstitutionSpace, playerOverview, requirePlayer } from "./player.service.js";
import { playerMessageThreadStateSchema, sendPlayerMessageSchema } from "./player.schema.js";
import {
  playerAppearanceUpdateSchema,
  playerPreferencesUpdateSchema,
  playerProfileUpdateSchema,
} from "./player-personal.schema.js";
import {
  playerPersonalProfile,
  playerPreferences,
  updatePlayerAppearance,
  updatePlayerPersonalProfile,
  updatePlayerPreferences,
} from "./player-personal.service.js";
import { removePlayerPhoto, savePlayerPhoto } from "./player-photo.service.js";
import {
  listPlayerSessions,
  revokeAllPlayerSessions,
  revokePlayerSession,
} from "./player-session.service.js";
import {
  addPlayerFavorite,
  checkPlayerFavorite,
  listPlayerFavorites,
  playerFavoriteInputSchema,
  removePlayerFavorite,
} from "./player-favorites.service.js";
import {
  playerJourneyEventSchema,
  playerFragments,
  playerJourneyState,
  recordPlayerJourneyEvent,
} from "./player-journey.service.js";
import { playerQuizHistory } from "./player-quiz.service.js";

const authRouter = Router();
const playerRouter = Router();
const asyncRoute = (handler: RequestHandler): RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};
const text = (value: unknown): string => typeof value === "string" ? value : "";
const strings = (value: unknown): string[] => Array.isArray(value)
  ? value.filter((item): item is string => typeof item === "string")
  : [];
const meta = (req: Request) => ({
  userAgent: req.headers["user-agent"],
  ipAddress: req.ip,
});

async function playerIdentity(userId: string) {
  const player = await requirePlayer(userId);
  return {
    id: userId,
    email: player.user.email,
    username: player.user.profile?.username ?? "",
    displayName: player.user.profile?.displayName ?? null,
    avatarUrl: player.user.profile?.avatarUrl ?? null,
    profileAvatarId: player.user.profile?.heritiaAvatarId ?? null,
    activeProfileImage: player.user.profile?.profileImageKind
      ?? (player.user.profile?.avatarUrl ? "PHOTO" : player.user.profile?.heritiaAvatarId ? "HERITIA" : null),
    guardianAvatarId: player.guardianAvatarId,
    emailVerified: player.user.emailVerified,
    roles: ["LEARNER"],
    profileType: player.type.toLowerCase(),
    accountStatus: player.user.status,
    emailVerificationStatus: player.user.emailVerified ? "VERIFIED" : "UNVERIFIED",
    playerMode: player.mode,
    affiliation: playerAffiliation(player),
  };
}

authRouter.post(
  "/registrations",
  rateLimit({ scope: "player-registration", limit: 5, windowMs: 60 * 60 * 1000 }),
  asyncRoute(async (req, res) => {
    sendSuccess(res, await PlayerRegistrationService.start(await parseMultipartRequest(req)), undefined, 201);
  }),
);
authRouter.post(
  "/registrations/:id/verify",
  rateLimit({ scope: "player-otp", limit: 20, windowMs: 60 * 60 * 1000 }),
  asyncRoute(async (req, res) => {
    const id = text(req.params["id"]);
    sendSuccess(res, await PlayerRegistrationService.verify(id, text(req.body?.code), meta(req)));
  }),
);
authRouter.post(
  "/registrations/:id/resend",
  rateLimit({ scope: "player-resend", limit: 10, windowMs: 60 * 60 * 1000 }),
  asyncRoute(async (req, res) => {
    sendSuccess(res, await PlayerRegistrationService.resend(text(req.params["id"])));
  }),
);
authRouter.post("/login", rateLimit({ scope: "player-login", limit: 20, windowMs: 60 * 60 * 1000 }), asyncRoute(async (req, res) => {
  const login = LoginSchema.parse(req.body);
  const result = await AuthService.login(login, meta(req));
  try {
    const user = await playerIdentity(result.user.id);
    sendSuccess(res, { ...result, user });
  } catch (error) {
    await AuthService.logout(result.refreshToken);
    throw error;
  }
}));
authRouter.post("/refresh", asyncRoute(async (req, res) => {
  const credentials = await AuthService.refresh(RefreshSchema.parse(req.body));
  try {
    await requirePlayer(verifyAccessToken(credentials.accessToken).sub);
  } catch (error) {
    await AuthService.logout(credentials.refreshToken);
    throw error;
  }
  sendSuccess(res, credentials);
}));
authRouter.post("/logout", asyncRoute(async (req, res) => {
  await AuthService.logout(RefreshSchema.parse(req.body).refreshToken);
  sendSuccess(res, null);
}));
authRouter.get("/me", authenticate, asyncRoute(async (req, res) => {
  sendSuccess(res, await playerIdentity(req.user!.sub));
}));

playerRouter.use(authenticate);
playerRouter.get("/me", asyncRoute(async (req, res) => {
  sendSuccess(res, await playerOverview(req.user!.sub));
}));
playerRouter.get("/me/profile", asyncRoute(async (req, res) => {
  sendSuccess(res, await playerPersonalProfile(req.user!.sub));
}));
playerRouter.patch("/me/profile", asyncRoute(async (req, res) => {
  sendSuccess(res, await updatePlayerPersonalProfile(
    req.user!.sub,
    playerProfileUpdateSchema.parse(req.body),
  ));
}));
playerRouter.post("/me/photo", asyncRoute(async (req, res) => {
  sendSuccess(res, await savePlayerPhoto(req.user!.sub, await parseMultipartRequest(req)));
}));
playerRouter.delete("/me/photo", asyncRoute(async (req, res) => {
  sendSuccess(res, await removePlayerPhoto(req.user!.sub));
}));
playerRouter.patch("/me/appearance", asyncRoute(async (req, res) => {
  sendSuccess(res, await updatePlayerAppearance(
    req.user!.sub,
    playerAppearanceUpdateSchema.parse(req.body),
  ));
}));
playerRouter.get("/me/preferences", asyncRoute(async (req, res) => {
  sendSuccess(res, await playerPreferences(req.user!.sub));
}));
playerRouter.patch("/me/preferences", asyncRoute(async (req, res) => {
  sendSuccess(res, await updatePlayerPreferences(
    req.user!.sub,
    playerPreferencesUpdateSchema.parse(req.body),
  ));
}));
playerRouter.get("/me/sessions", asyncRoute(async (req, res) => {
  sendSuccess(res, await listPlayerSessions(req.user!.sub, req.user!.sessionId));
}));
playerRouter.delete("/me/sessions", asyncRoute(async (req, res) => {
  sendSuccess(res, await revokeAllPlayerSessions(req.user!.sub));
}));
playerRouter.delete("/me/sessions/:id", asyncRoute(async (req, res) => {
  sendSuccess(res, await revokePlayerSession(req.user!.sub, text(req.params["id"])));
}));
playerRouter.get("/me/favorites", asyncRoute(async (req, res) => {
  sendSuccess(res, await listPlayerFavorites(req.user!.sub));
}));
playerRouter.get("/me/favorites/check", asyncRoute(async (req, res) => {
  sendSuccess(res, await checkPlayerFavorite(req.user!.sub,
    playerFavoriteInputSchema.parse({
      resourceKind: req.query["resourceKind"],
      resourceId: req.query["resourceId"],
    }),
  ));
}));
playerRouter.post("/me/favorites", asyncRoute(async (req, res) => {
  sendSuccess(res, await addPlayerFavorite(
    req.user!.sub,
    playerFavoriteInputSchema.parse(req.body),
  ), undefined, 201);
}));
playerRouter.delete("/me/favorites/:id", asyncRoute(async (req, res) => {
  sendSuccess(res, await removePlayerFavorite(req.user!.sub, text(req.params["id"])));
}));
playerRouter.get("/me/journey", asyncRoute(async (req, res) => {
  sendSuccess(res, await playerJourneyState(req.user!.sub));
}));
playerRouter.get("/me/fragments", asyncRoute(async (req, res) => {
  sendSuccess(res, await playerFragments(req.user!.sub));
}));
playerRouter.post("/me/journey/events", asyncRoute(async (req, res) => {
  sendSuccess(res, await recordPlayerJourneyEvent(
    req.user!.sub,
    playerJourneyEventSchema.parse(req.body),
  ), undefined, 201);
}));
playerRouter.get("/me/quiz-attempts", asyncRoute(async (req, res) => {
  const page = Number(req.query["page"] ?? 1);
  const pageSize = Number(req.query["pageSize"] ?? 20);
  if (!Number.isInteger(page) || page < 1 || page > 10_000
    || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new BadRequestError("Pagination invalide.", "INVALID_PAGINATION");
  }
  sendSuccess(res, await playerQuizHistory(req.user!.sub, page, pageSize));
}));
playerRouter.post("/me/player-mode", asyncRoute(async (req, res) => {
  if (req.body?.mode !== "PLAYER") throw new BadRequestError("Mode invalide.");
  sendSuccess(res, await activatePlayerMode(req.user!.sub));
}));
playerRouter.post("/me/affiliations", asyncRoute(async (req, res) => {
  sendSuccess(res, await PlayerRegistrationService.affiliate(
    req.user!.sub,
    await parseMultipartRequest(req),
  ), undefined, 201);
}));
playerRouter.post("/me/affiliations/reconcile", asyncRoute(async (req, res) => {
  const player = await requirePlayer(req.user!.sub);
  const affiliation = player.affiliations[0];
  if (!affiliation || affiliation.institutionId) {
    throw new BadRequestError("Aucun établissement déclaré à rapprocher.", "RECONCILIATION_NOT_AVAILABLE");
  }
  const institutionId = text(req.body?.institutionId);
  const institution = await prisma.adminInstitution.findFirst({
    where: {
      id: institutionId,
      status: "VERIFIED",
      accessType: player.type === "PUPIL" ? "SCHOOL_ADMIN" : "UNIVERSITY_ADMIN",
    },
  });
  if (!institution) throw new BadRequestError("Établissement introuvable.", "INSTITUTION_INVALID");
  await prisma.$transaction(async (tx) => {
    await tx.playerAffiliation.update({
      where: { id: affiliation.id },
      data: {
        institutionId: institution.id,
        declaredInstitutionName: institution.name,
        declaredInstitutionCity: institution.city,
        status: "DECLARED",
      },
    });
    await tx.playerAffiliationDecision.create({
      data: { affiliationId: affiliation.id, actorUserId: req.user!.sub, action: "RECONCILE" },
    });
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
            action: "Affiliation à examiner",
            resource: institution.name,
            resourceId: affiliation.id,
            category: "AFFILIATION",
            detail: "Un joueur a sélectionné votre établissement.",
            createdAt: new Date().toISOString(),
          },
        },
      });
    }
  });
  sendSuccess(res, await playerOverview(req.user!.sub));
}));
playerRouter.post("/me/affiliations/leave", asyncRoute(async (req, res) => {
  const player = await requirePlayer(req.user!.sub);
  const affiliation = player.affiliations[0];
  if (!affiliation) throw new BadRequestError("Aucune affiliation active.", "AFFILIATION_NOT_FOUND");
  const note = text(req.body?.reason).trim();
  if (note.length > 1000) throw new BadRequestError("Motif trop long.");
  await prisma.$transaction(async (tx) => {
    await tx.playerAffiliation.update({
      where: { id: affiliation.id },
      data: { status: "REVOKED", revokedAt: new Date(), reviewNote: note || null },
    });
    await tx.playerAffiliationDecision.create({
      data: {
        affiliationId: affiliation.id,
        actorUserId: req.user!.sub,
        action: "PLAYER_LEFT",
        note: note || null,
      },
    });
    if (affiliation.institutionId) {
      const admins = await tx.adminAccessAccount.findMany({
        where: { institutionId: affiliation.institutionId, status: "ACTIVE" },
        select: { userId: true },
      });
      for (const admin of admins) {
        await tx.adminRecord.create({
          data: {
            domain: "notifications",
            workspaceId: affiliation.institutionId,
            ownerUserId: admin.userId,
            data: {
              targetUserId: admin.userId,
              actor: player.user.profile?.displayName ?? "Joueur",
              action: "Départ d'un joueur",
              resource: affiliation.institution?.name ?? affiliation.declaredInstitutionName,
              resourceId: affiliation.id,
              category: "AFFILIATION",
              detail: note || "Le joueur a quitté l'établissement.",
              createdAt: new Date().toISOString(),
            },
          },
        });
      }
    }
  });
  sendSuccess(res, await playerOverview(req.user!.sub));
}));
playerRouter.post("/me/documents/:kind/replace", asyncRoute(async (req, res) => {
  const player = await requirePlayer(req.user!.sub);
  const affiliation = player.affiliations[0];
  const kind = text(req.params["kind"]);
  if (kind !== "ENROLLMENT_PROOF" && kind !== "LEARNER_CARD") {
    throw new BadRequestError("Type de justificatif invalide.");
  }
  const document = affiliation?.documents.find((item) => item.kind === kind);
  if (!affiliation || !document || !["REVISION_REQUIRED", "REJECTED"].includes(document.status)) {
    throw new BadRequestError("Cette pièce ne peut pas être remplacée.", "DOCUMENT_REPLACEMENT_NOT_ALLOWED");
  }
  const storageId = crypto.randomUUID();
  const [replacement] = await storeDocuments(await parseMultipartRequest(req), storageId, true, kind);
  if (!replacement) throw new BadRequestError("Justificatif manquant.");
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "player_affiliations" WHERE "id" = ${affiliation.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "player_documents" WHERE "id" = ${document.id} FOR UPDATE`;
      const current = await tx.playerDocument.findUniqueOrThrow({ where: { id: document.id } });
      const currentAffiliation = await tx.playerAffiliation.findUniqueOrThrow({ where: { id: affiliation.id } });
      if (currentAffiliation.status === "REVOKED"
        || !["REVISION_REQUIRED", "REJECTED"].includes(current.status)) {
        throw new BadRequestError("Cette pièce ne peut pas être remplacée.", "DOCUMENT_REPLACEMENT_NOT_ALLOWED");
      }
      await tx.playerDocumentRevision.create({
        data: {
          documentId: document.id,
          fileName: current.fileName,
          mimeType: current.mimeType,
          size: current.size,
          storageKey: current.storageKey,
        },
      });
      await tx.playerDocument.update({
        where: { id: document.id },
        data: {
          fileName: replacement.fileName,
          mimeType: replacement.mimeType,
          size: replacement.size,
          storageKey: replacement.storageKey,
          status: "PENDING_REVIEW",
          reviewNote: null,
          reviewedAt: null,
        },
      });
      await tx.playerAffiliationDecision.create({
        data: { affiliationId: affiliation.id, actorUserId: req.user!.sub, action: "DOCUMENT_REPLACED" },
      });
      if (affiliation.institutionId) {
        const admins = await tx.adminAccessAccount.findMany({
          where: { institutionId: affiliation.institutionId, status: "ACTIVE" },
          select: { userId: true },
        });
        for (const admin of admins) {
          await tx.adminRecord.create({
            data: {
              domain: "notifications",
              workspaceId: affiliation.institutionId,
              ownerUserId: admin.userId,
              data: {
                targetUserId: admin.userId,
                actor: player.user.profile?.displayName ?? "Joueur",
                action: "Justificatif remplacé",
                resource: replacement.fileName,
                resourceId: document.id,
                category: "DOCUMENT",
                detail: "Une nouvelle version est disponible pour examen.",
                createdAt: new Date().toISOString(),
              },
            },
          });
        }
      }
    });
  } catch (error) {
    await rm(path.join(env.PLAYER_DOCUMENT_STORAGE_DIR, storageId), { recursive: true, force: true });
    throw error;
  }
  sendSuccess(res, await playerOverview(req.user!.sub));
}));
playerRouter.get("/me/institution", asyncRoute(async (req, res) => {
  sendSuccess(res, await playerInstitutionSpace(req.user!.sub));
}));

function playerNotificationView(record: Record<string, unknown>) {
  return {
    id: text(record["id"]),
    category: text(record["category"]) || "SYSTEM",
    title: text(record["action"]) || text(record["title"]) || "Notification",
    detail: text(record["detail"]) || text(record["message"]),
    read: Boolean(record["read"]),
    createdAt: record["createdAt"],
    resourceId: text(record["resourceId"]),
    resourcePath: record["resourcePath"],
    actorName: record["actor"],
    institutionName: record["workspaceName"],
  };
}

playerRouter.get("/me/notifications", asyncRoute(async (req, res) => {
  await requirePlayer(req.user!.sub);
  const records = await listRecords("notifications", { ownerUserId: req.user!.sub });
  const items = records.map(playerNotificationView);
  sendSuccess(res, { items, unreadCount: items.filter((item) => !item.read).length });
}));
playerRouter.patch("/me/notifications/:id", asyncRoute(async (req, res) => {
  await requirePlayer(req.user!.sub);
  const id = text(req.params["id"]);
  const record = await prisma.adminRecord.findFirst({
    where: { id, domain: "notifications", ownerUserId: req.user!.sub },
  });
  if (!record) throw new NotFoundError("Notification");
  sendSuccess(res, playerNotificationView(await updateRecord("notifications", id, (current) => ({
    ...current,
    read: req.body?.read === true,
  }))));
}));
playerRouter.post("/me/notifications/mark-all", asyncRoute(async (req, res) => {
  await requirePlayer(req.user!.sub);
  const records = await prisma.adminRecord.findMany({
    where: { domain: "notifications", ownerUserId: req.user!.sub },
    select: { id: true },
  });
  await Promise.all(records.map((record) => updateRecord(
    "notifications", record.id, (current) => ({ ...current, read: true }),
  )));
  sendSuccess(res, { updated: records.length });
}));

function isParticipant(record: Record<string, unknown>, userId: string) {
  return text(record["senderId"]) === userId || strings(record["recipientIds"]).includes(userId);
}

playerRouter.get("/me/messages", asyncRoute(async (req, res) => {
  await requirePlayer(req.user!.sub);
  const folder = req.query["folder"];
  if (folder !== undefined && !["inbox", "sent", "unread", "important", "archived"].includes(text(folder))) {
    throw new BadRequestError("Dossier de messagerie inconnu.", "MESSAGE_FOLDER_INVALID");
  }
  const records = (await listRecords("messages"))
    .filter((item) => isParticipant(item, req.user!.sub));
  const participantIds = [...new Set(records.flatMap((item) => [
    text(item["senderId"]),
    ...strings(item["recipientIds"]),
  ]).filter(Boolean))];
  const participants = await prisma.user.findMany({
    where: { id: { in: participantIds } },
    include: { profile: true, playerProfile: true, adminAccessAccount: true },
  });
  const participantById = new Map(participants.map((user) => [user.id, user]));
  const participant = (id: string) => {
    const user = participantById.get(id);
    return {
      id,
      name: user?.profile?.displayName ?? user?.profile?.username ?? user?.email ?? id,
      kind: user?.playerProfile ? "PLAYER"
        : user?.adminAccessAccount?.institutionId ? "INSTITUTION_ADMIN"
          : "HERITIA_ADMIN",
    };
  };
  const threads = new Map<string, typeof records>();
  for (const item of records) {
    const id = text(item["threadId"]) || text(item["id"]);
    threads.set(id, [...(threads.get(id) ?? []), item]);
  }
  const items = [...threads].map(([threadId, messages]) => {
    const ordered = messages.sort((a, b) => text(a["createdAt"]).localeCompare(text(b["createdAt"])));
    const root = ordered[0]!;
    const threadParticipantIds = [...new Set(ordered.flatMap((message) => [
      text(message["senderId"]),
      ...strings(message["recipientIds"]),
    ]).filter(Boolean))];
    const important = ordered.some((message) => strings(message["importantBy"]).includes(req.user!.sub));
    const archived = ordered.some((message) => strings(message["archivedBy"]).includes(req.user!.sub));
    return {
      threadId,
      subject: text(root["subject"]),
      institutionName: text(root["workspaceName"]),
      participants: threadParticipantIds.map(participant),
      important,
      archived,
      messages: ordered.map((message) => ({
        id: text(message["id"]),
        threadId,
        parentMessageId: message["parentMessageId"],
        subject: text(message["subject"]),
        body: text(message["body"]),
        sender: { ...participant(text(message["senderId"])), name: text(message["senderName"]) || participant(text(message["senderId"])).name },
        recipients: strings(message["recipientIds"]).map(participant),
        createdAt: message["createdAt"],
        readAt: text(message["senderId"]) === req.user!.sub
          ? strings(message["recipientIds"]).map((id) => asObject(message["readAtBy"])[id]).find(Boolean)
          : asObject(message["readAtBy"])[req.user!.sub],
      })),
      unreadCount: ordered.filter((message) => strings(message["recipientIds"]).includes(req.user!.sub)
        && !asObject(message["readAtBy"])[req.user!.sub]).length,
      updatedAt: ordered.at(-1)?.["createdAt"],
    };
  });
  const counts = {
    inbox: items.filter((item) => !item.archived && item.messages.some((message) => message.sender.id !== req.user!.sub)).length,
    sent: items.filter((item) => !item.archived && item.messages.some((message) => message.sender.id === req.user!.sub)).length,
    unread: items.filter((item) => !item.archived && item.unreadCount > 0).length,
    important: items.filter((item) => !item.archived && item.important).length,
    archived: items.filter((item) => item.archived).length,
  };
  const filtered = folder === "archived" ? items.filter((item) => item.archived)
    : folder === "important" ? items.filter((item) => item.important && !item.archived)
    : folder === "unread" ? items.filter((item) => item.unreadCount > 0 && !item.archived)
    : folder === "sent" ? items.filter((item) => !item.archived && item.messages.some((message) => message.sender.id === req.user!.sub))
    : folder === "inbox" ? items.filter((item) => !item.archived && item.messages.some((message) => message.sender.id !== req.user!.sub))
    : items;
  sendSuccess(res, { items: filtered, counts });
}));

playerRouter.patch("/me/messages/threads/:threadId", asyncRoute(async (req, res) => {
  await requirePlayer(req.user!.sub);
  const threadId = text(req.params["threadId"]);
  if (!threadId || threadId.length > 200) throw new BadRequestError("Conversation invalide.", "MESSAGE_THREAD_INVALID");
  const input = playerMessageThreadStateSchema.parse(req.body);
  const messages = (await listRecords("messages"))
    .filter((message) => (text(message["threadId"]) || text(message["id"])) === threadId
      && isParticipant(message, req.user!.sub))
    .sort((left, right) => text(left["createdAt"]).localeCompare(text(right["createdAt"])));
  const root = messages[0];
  if (!root) throw new NotFoundError("Conversation");
  const updated = await updateRecord("messages", text(root["id"]), (current) => {
    const next = { ...current };
    for (const [key, value] of [["importantBy", input.important], ["archivedBy", input.archived]] as const) {
      if (value === undefined) continue;
      const members = new Set(strings(current[key]));
      if (value) members.add(req.user!.sub);
      else members.delete(req.user!.sub);
      next[key] = [...members];
    }
    return next;
  });
  sendSuccess(res, {
    threadId,
    important: strings(updated["importantBy"]).includes(req.user!.sub),
    archived: strings(updated["archivedBy"]).includes(req.user!.sub),
  });
}));

playerRouter.post("/me/messages", asyncRoute(async (req, res) => {
  const player = await requirePlayer(req.user!.sub);
  const input = sendPlayerMessageSchema.parse(req.body);
  const affiliation = player.affiliations[0];
  if (!affiliation?.institutionId || affiliation.status === "REVOKED") {
    throw new ForbiddenError("Affiliation institutionnelle requise.", "AFFILIATION_REQUIRED");
  }
  if (input.institutionId && input.institutionId !== affiliation.institutionId) {
    throw new ForbiddenError();
  }
  const admins = await prisma.adminAccessAccount.findMany({
    where: { institutionId: affiliation.institutionId, status: "ACTIVE" },
    select: { userId: true },
  });
  if (!admins.length) throw new NotFoundError("Administrateur institutionnel");
  let recipientId = admins[0]!.userId;
  if (input.threadId) {
    const messages = (await listRecords("messages", { workspaceId: affiliation.institutionId }))
      .filter((item) => text(item["threadId"]) === input.threadId && isParticipant(item, req.user!.sub));
    if (!messages.length) throw new ForbiddenError("Conversation inaccessible.");
    if (input.parentMessageId && !messages.some((item) => text(item["id"]) === input.parentMessageId)) {
      throw new BadRequestError("Message parent invalide.");
    }
    const adminIds = new Set(admins.map((admin) => admin.userId));
    const previousAdminId = messages.flatMap((message) => [
      text(message["senderId"]),
      ...strings(message["recipientIds"]),
    ]).find((id) => adminIds.has(id));
    if (previousAdminId) recipientId = previousAdminId;
  }
  const threadId = input.threadId ?? crypto.randomUUID();
  const item = await createRecord({
    domain: "messages",
    workspaceId: affiliation.institutionId,
    ownerUserId: req.user!.sub,
    data: {
      threadId,
      parentMessageId: input.parentMessageId,
      senderId: req.user!.sub,
      senderName: player.user.profile?.displayName ?? player.user.email,
      recipientIds: [recipientId],
      recipientNames: [affiliation.institution?.name ?? "Institution"],
      subject: input.subject,
      body: input.body,
      workspaceId: affiliation.institutionId,
      workspaceName: affiliation.institution?.name ?? "Institution",
      createdAt: new Date().toISOString(),
      readAtBy: {},
    },
  });
  await createNotificationRecord(prisma, {
    targetUserId: recipientId,
    actor: player.user.profile?.displayName ?? "Joueur",
    action: "Nouveau message",
    resource: input.subject,
    resourceId: text(item["id"]),
    workspaceId: affiliation.institutionId,
    workspaceName: affiliation.institution?.name ?? "Institution",
    category: "MESSAGE",
    detail: input.body.slice(0, 160),
  });
  sendSuccess(res, item, undefined, 201);
}));
playerRouter.post("/me/messages/:id/read", asyncRoute(async (req, res) => {
  await requirePlayer(req.user!.sub);
  const id = text(req.params["id"]);
  const record = await prisma.adminRecord.findFirst({ where: { id, domain: "messages" } });
  if (!record || !isParticipant(asObject(record.data), req.user!.sub)) throw new NotFoundError("Message");
  sendSuccess(res, await updateRecord("messages", id, (current) => ({
    ...current,
    readAtBy: { ...asObject(current["readAtBy"]), [req.user!.sub]: new Date().toISOString() },
  })));
}));

export { authRouter as playerAuthRouter, playerRouter };
