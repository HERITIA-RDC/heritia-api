import crypto from "node:crypto";
import path from "node:path";
import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { rateLimit } from "../../middlewares/rateLimit.js";
import {
  assertPermission,
  requirePermission,
} from "../../middlewares/requirePermission.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import {
  asObject,
  createRecord,
  getWorkspaceSettings,
  listRecords,
  saveWorkspaceSettings,
  updateRecord,
  type JsonObject,
} from "./admin.repository.js";
import { contributionRouter } from "../content/contribution.routes.js";
import { expeditionRouter } from "../content/expedition.routes.js";
import { mediaRouter } from "../content/media.routes.js";
import { weeklyTreasureAdminRouter } from "../content/weekly-treasure.routes.js";
import { trashRouter } from "./trash.routes.js";
import { createPublishedResourceRouter } from "../content/published-resource.routes.js";
import { AdminAccessService } from "../admin-access/admin-access.service.js";
import { createNotificationRecord } from "./notification-record.js";
import { listInstitutionPlayers } from "../player/player.service.js";
import { normalizePassportSearch } from "../player/passport.service.js";
import { env } from "../../config/env.js";

const router = Router();
const institutionMessageAdminTypes: ("SCHOOL_ADMIN" | "UNIVERSITY_ADMIN" | "MUSEUM_ADMIN" | "NATIONAL_PARK_ADMIN" | "COMMUNITY_ADMIN")[] = [
  "SCHOOL_ADMIN", "UNIVERSITY_ADMIN", "MUSEUM_ADMIN", "NATIONAL_PARK_ADMIN", "COMMUNITY_ADMIN",
];

type Actor = {
  userId: string;
  name: string;
  workspaceId: string;
  workspaceName: string;
  workspaceType: string;
};

const asyncRoute = (
  handler: (req: Request, res: Parameters<RequestHandler>[1]) => Promise<void>,
): RequestHandler => (req, res, next) => {
  void handler(req, res).catch(next);
};

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

type WorkspaceContext = {
  id: string;
  name: string;
  type: string;
};

async function workspacesFor(req: Request): Promise<WorkspaceContext[]> {
  if (!req.user) throw new ForbiddenError();
  if (req.user.roles.some((role) => ["ADMIN", "HERITIA_ADMIN"].includes(role))) {
    return [{
      id: "heritia-platform",
      name: "Administration HERITIA",
      type: "HERITIA",
    }];
  }

  const context = await AdminAccessService.getAuthenticationContext(req.user.sub);
  return context?.memberships.map(({ workspace }) => ({
    id: workspace.id,
    name: workspace.name,
    type: workspace.type,
  })) ?? [];
}

async function trustedActorFrom(req: Request): Promise<Actor> {
  if (!req.user) throw new ForbiddenError();
  const [profile, workspaces] = await Promise.all([
    prisma.profile.findUnique({
      where: { userId: req.user.sub },
      select: { displayName: true, username: true },
    }),
    workspacesFor(req),
  ]);
  const requestedWorkspaceId = text(
    asObject(req.body?.actor)["workspaceId"],
    workspaces[0]?.id,
  );
  const workspace = workspaces.find(({ id }) => id === requestedWorkspaceId);
  if (!workspace) {
    throw new ForbiddenError(
      "Cet espace de travail n'est pas accessible avec ce compte.",
      "WORKSPACE_FORBIDDEN",
    );
  }
  return {
    userId: req.user.sub,
    name: profile?.displayName ?? profile?.username ?? req.user.email,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    workspaceType: workspace.type,
  };
}

async function assertWorkspaceAccess(
  req: Request,
  workspaceId: string,
): Promise<void> {
  const workspaces = await workspacesFor(req);
  if (!workspaces.some(({ id }) => id === workspaceId)) {
    throw new ForbiddenError(
      "Cet espace de travail n'est pas accessible avec ce compte.",
      "WORKSPACE_FORBIDDEN",
    );
  }
}

function institutionType(accessType: string): string {
  const types: Record<string, string> = {
    SCHOOL_ADMIN: "SCHOOL",
    UNIVERSITY_ADMIN: "UNIVERSITY",
    MUSEUM_ADMIN: "MUSEUM",
    NATIONAL_PARK_ADMIN: "NATIONAL_PARK",
    COMMUNITY_ADMIN: "COMMUNITY",
  };
  return types[accessType] ?? "COMMUNITY";
}

function institutionView(institution: {
  id: string;
  accessType: string;
  name: string;
  description: string;
  country: string;
  city: string;
  address: string;
  officialEmail: string;
  phone: string;
  website: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  accounts: { administrativeIdentifier: string; status: string }[];
  applications: {
    status: string;
    documents: { id: string; name: string; status: string }[];
  }[];
}): JsonObject {
  const application = institution.applications[0];
  const status = application?.status === "REVISION_REQUIRED"
    ? "REVISION_REQUIRED"
    : institution.status;
  return {
    id: institution.id,
    name: institution.name,
    type: institutionType(institution.accessType),
    address: [institution.address, institution.city, institution.country]
      .filter(Boolean)
      .join(", "),
    registrationNumber: institution.accounts[0]?.administrativeIdentifier
      ?? institution.id,
    foundedYear: institution.createdAt.getUTCFullYear(),
    description: institution.description,
    publicEmail: institution.officialEmail,
    phone: institution.phone,
    website: institution.website ?? "",
    status,
    members: institution.accounts.length,
    contributions: 0,
    admins: institution.accounts.filter(({ status: value }) => value === "ACTIVE").length,
    contentCount: 0,
    expeditionCount: 0,
    lastActivityAt: institution.updatedAt.toISOString(),
    legalDocuments: application?.documents.map((document) => ({
      id: document.id,
      name: document.name,
      status: document.status,
    })) ?? [],
  };
}

type StoredAdminRecord = {
  id: string;
  workspaceId: string | null;
  ownerUserId: string | null;
  data: unknown;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

function notificationView(
  record: StoredAdminRecord,
  userId: string,
): JsonObject {
  const data = asObject(record.data);
  const targetUserId = text(
    data["targetUserId"],
    record.ownerUserId ?? "*",
  );
  const readBy = asObject(data["readBy"]);
  return {
    ...data,
    id: record.id,
    targetUserId,
    actor: text(data["actor"], "HERITIA"),
    action: text(data["action"], text(data["title"], "Notification")),
    resource: text(data["resource"], "Administration HERITIA"),
    workspaceId: text(data["workspaceId"], record.workspaceId ?? "heritia-platform"),
    workspaceName: text(data["workspaceName"], "Administration HERITIA"),
    category: text(data["category"], "SYSTEM"),
    detail: text(data["detail"], text(data["message"])),
    read: targetUserId === "*"
      ? Boolean(readBy[userId])
      : Boolean(data["read"]),
    createdAt: text(data["createdAt"], record.createdAt.toISOString()),
    updatedAt: record.updatedAt.toISOString(),
    version: record.version,
  };
}

function canReadNotification(
  item: JsonObject,
  userId: string,
  workspaceIds: readonly string[],
): boolean {
  const targetUserId = text(item["targetUserId"]);
  return targetUserId === userId
    || (targetUserId === "*" && workspaceIds.includes(text(item["workspaceId"])));
}

function isMessageParticipant(item: JsonObject, userId: string): boolean {
  return text(item["senderId"]) === userId
    || stringArray(item["recipientIds"]).includes(userId);
}

function isCentralRequest(req: Request): boolean {
  return Boolean(req.user?.roles.some((role) =>
    ["ADMIN", "HERITIA_ADMIN"].includes(role)
  ));
}

async function teacherMessagingInstitutionId(userId: string): Promise<string | null> {
  const account = await prisma.adminAccessAccount.findFirst({
    where: { userId, accessType: "TEACHER", status: "ACTIVE" },
    select: { professionalProfile: { select: { affiliation: {
      select: { mode: true, status: true, institutionId: true },
    } } } },
  });
  const affiliation = account?.professionalProfile?.affiliation;
  return affiliation?.mode === "REGISTERED" && affiliation.status === "APPROVED"
    ? affiliation.institutionId : null;
}

function page(items: readonly JsonObject[]): { items: readonly JsonObject[] } {
  return { items };
}

async function recordActivity(
  actor: Actor,
  action: string,
  resourceType: string,
  resourceId: string,
  resourceLabel: string,
): Promise<void> {
  const timestamp = new Date().toISOString();
  await createRecord({
    domain: "activity",
    workspaceId: actor.workspaceId,
    ownerUserId: actor.userId,
    data: {
      actorId: actor.userId,
      actorName: actor.name,
      action,
      resourceType,
      resourceId,
      resourceLabel,
      workspaceId: actor.workspaceId,
      workspaceName: actor.workspaceName,
      timestamp,
      metadata: {},
      createdAt: timestamp,
    },
  });
}

// L'actualisation temps réel sera sécurisée par cookie HTTP-only dans une étape dédiée.
router.get("/events", (_req, res) => res.status(204).end());
router.use("/contributions", contributionRouter);
router.use("/expeditions", expeditionRouter);
router.use("/media", mediaRouter);
router.use("/weekly-treasures", weeklyTreasureAdminRouter);
router.use("/trash", trashRouter);
router.use("/articles", createPublishedResourceRouter("articles"));
router.use("/museum", createPublishedResourceRouter("museum"));
router.use("/parks", createPublishedResourceRouter("parks"));
router.use("/explorer", createPublishedResourceRouter("explorer"));
router.use("/chronology", createPublishedResourceRouter("chronology"));
router.use(authenticate);

router.get("/users", requirePermission("users.read"), asyncRoute(async (req, res) => {
  if (!req.user) throw new ForbiddenError();
  const isCentralAdmin = req.user.roles.some((role) =>
    ["ADMIN", "HERITIA_ADMIN"].includes(role)
  );
  const includesCentralMessageRecipients = req.query["messageRecipients"] === "1";
  const workspaces = await workspacesFor(req);
  const workspaceIds = workspaces.map(({ id }) => id);
  const users = await prisma.user.findMany({
    where: {
      deletedAt: null,
      ...(!isCentralAdmin
        ? {
            OR: [
              { adminAccessAccount: { is: { institutionId: { in: workspaceIds } } } },
              { playerProfile: { is: { affiliations: { some: {
                institutionId: { in: workspaceIds },
                status: { not: "REVOKED" },
              } } } } },
              ...(includesCentralMessageRecipients ? [{
                adminProfessionalProfile: { is: {
                  affiliation: { is: {
                    institutionId: { in: workspaceIds },
                    mode: "REGISTERED" as const,
                    status: "APPROVED" as const,
                  } },
                } },
                adminAccessAccount: { is: { accessType: "TEACHER" as const, status: "ACTIVE" as const } },
              }] : []),
               ...(includesCentralMessageRecipients
                 ? [{ roles: { some: { role: { name: { in: ["ADMIN", "HERITIA_ADMIN"] } } } } }]
                 : []),
            ],
          }
        : {}),
    },
    include: {
      profile: true,
      roles: { include: { role: true } },
      adminAccessAccount: { include: { institution: true } },
      adminProfessionalProfile: { include: { affiliation: { include: { institution: true } } } },
      playerProfile: { include: { affiliations: {
        where: { status: { not: "REVOKED" } },
        include: { institution: true, documents: true },
        take: 1,
        orderBy: { createdAt: "desc" },
      } } },
    },
    orderBy: { createdAt: "desc" },
  });
  const items = users.map((user) => {
    const roles = user.roles.map(({ role }) => role.name);
    const isAdmin = roles.some((role) => ["ADMIN", "HERITIA_ADMIN"].includes(role));
    const affiliation = user.playerProfile?.affiliations[0];
    const teacherAffiliation = user.adminProfessionalProfile?.affiliation;
    const institution = affiliation?.institution
      ?? (includesCentralMessageRecipients && teacherAffiliation?.status === "APPROVED"
        ? teacherAffiliation.institution : null)
      ?? user.adminAccessAccount?.institution;
    const documentStatuses = affiliation?.documents.map((document) => document.status) ?? [];
    const verification = !affiliation
      ? user.emailVerified ? "VERIFIED" : "PENDING"
      : affiliation.status === "VERIFIED" && documentStatuses.every((status) => status === "VERIFIED")
        ? "VERIFIED"
        : "PENDING";
    return {
      id: user.id,
      name: user.profile?.displayName ?? user.profile?.username ?? user.email,
      emailPublic: isCentralAdmin ? user.email : undefined,
      profileType: isAdmin ? "HERITIA_ADMIN"
        : user.adminAccessAccount?.accessType === "COMMUNITY_ADMIN" ? "COMMUNITY_ADMIN"
        : user.adminAccessAccount?.accessType === "TEACHER" ? "TEACHER"
        : user.adminAccessAccount ? "INSTITUTION_ADMIN"
        : user.playerProfile?.type === "PUPIL" ? "PUPIL"
        : user.playerProfile?.type === "STUDENT" ? "STUDENT"
        : user.playerProfile ? "INDEPENDENT" : "EXPERT",
      role: roles.join(", ") || "LEARNER",
      institution: institution?.name ?? affiliation?.declaredInstitutionName ?? (isAdmin ? "HERITIA" : ""),
      workspaceId: institution?.id ?? (isAdmin ? "heritia-platform" : ""),
      workspaceName: institution?.name ?? (isAdmin ? "Administration HERITIA" : ""),
      status: user.status,
      verification,
      verificationOwner: affiliation
        ? affiliation.institutionId ? "INSTITUTION" : "HERITIA"
        : user.emailVerified ? null : "HERITIA_API",
      verificationReason: affiliation
        ? "AFFILIATION_AND_DOCUMENTS"
        : user.emailVerified ? null : "EMAIL_OTP_REQUIRED",
      emailVerificationStatus: user.emailVerified ? "VERIFIED" : "UNVERIFIED",
      joinedAt: user.createdAt.toISOString(),
      lastActiveAt: user.updatedAt.toISOString(),
      publicSummary: user.profile?.bio ?? "",
      privateDocuments: affiliation?.documents.map((document) => ({
        id: document.id,
        name: document.fileName,
        status: document.status,
      })) ?? [],
      playerMode: user.playerProfile?.mode,
      affiliationStatus: affiliation?.status ?? "NONE",
      registeredInstitution: Boolean(affiliation?.institutionId),
    };
  });
  sendSuccess(res, page(items));
}));

router.get("/settings", requirePermission("settings.read"), asyncRoute(async (req, res) => {
  const userId = text(req.query["userId"]);
  const workspaceId = text(req.query["workspaceId"]);
  if (!userId || !workspaceId) {
    throw new BadRequestError("userId and workspaceId are required");
  }
  if (userId !== req.user?.sub) throw new ForbiddenError();
  await assertWorkspaceAccess(req, workspaceId);
  sendSuccess(res, await getWorkspaceSettings(userId, workspaceId));
}));

router.put("/settings", requirePermission("settings.update"), asyncRoute(async (req, res) => {
  const userId = text(req.body?.userId);
  const workspaceId = text(req.body?.workspaceId);
  if (!userId || !workspaceId || userId !== req.user?.sub) {
    throw new ForbiddenError();
  }
  await assertWorkspaceAccess(req, workspaceId);
  const data = asObject(req.body?.data);
  sendSuccess(res, await saveWorkspaceSettings({ userId, workspaceId, data }));
}));

router.get("/institutions", requirePermission("institutions.read"), asyncRoute(async (req, res) => {
  if (!req.user) throw new ForbiddenError();
  const isCentralAdmin = req.user.roles.some((role) =>
    ["ADMIN", "HERITIA_ADMIN"].includes(role)
  );
  const institutions = await prisma.adminInstitution.findMany({
    where: isCentralAdmin
      ? undefined
      : {
          OR: [
            { representativeUserId: req.user.sub },
            { accounts: { some: { userId: req.user.sub } } },
          ],
        },
    include: {
      accounts: {
        select: {
          administrativeIdentifier: true,
          status: true,
        },
      },
      applications: {
        orderBy: { updatedAt: "desc" },
        take: 1,
        select: {
          status: true,
          documents: {
            select: { id: true, name: true, status: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
  sendSuccess(res, institutions.map(institutionView));
}));

router.patch("/institutions/:id/status", requirePermission("institutions.update"), asyncRoute(async (req, res) => {
  if (!isCentralRequest(req)) {
    throw new ForbiddenError(
      "Seule l'administration centrale peut modifier le statut d'une institution.",
      "CENTRAL_ADMIN_REQUIRED",
    );
  }
  const status = text(req.body?.status);
  if (!["PENDING", "VERIFIED", "REVISION_REQUIRED", "SUSPENDED"].includes(status)) {
    throw new BadRequestError("Statut d'institution invalide.", "INVALID_INSTITUTION_STATUS");
  }
  const actor = await trustedActorFrom(req);
  const institutionId = text(req.params["id"]);
  const item = await prisma.$transaction(async (tx) => {
    const current = await tx.adminInstitution.findUnique({
      where: { id: institutionId },
      include: {
        accounts: {
          select: {
            id: true,
            userId: true,
            administrativeIdentifier: true,
            status: true,
          },
        },
        applications: {
          orderBy: { updatedAt: "desc" },
          take: 1,
          select: {
            id: true,
            applicantUserId: true,
            status: true,
            documents: {
              select: { id: true, name: true, status: true },
              orderBy: { createdAt: "asc" },
            },
          },
        },
      },
    });
    if (!current) throw new NotFoundError("Institution");

    const application = current.applications[0];
    const institutionStatus = status === "REVISION_REQUIRED" ? "PENDING" : status;
    const updated = await tx.adminInstitution.update({
      where: { id: current.id },
      data: { status: institutionStatus as "PENDING" | "VERIFIED" | "SUSPENDED" },
      include: {
        accounts: {
          select: { administrativeIdentifier: true, status: true },
        },
        applications: {
          orderBy: { updatedAt: "desc" },
          take: 1,
          select: {
            status: true,
            documents: {
              select: { id: true, name: true, status: true },
              orderBy: { createdAt: "asc" },
            },
          },
        },
      },
    });

    if (application && status === "REVISION_REQUIRED") {
      await tx.adminAccessApplication.update({
        where: { id: application.id },
        data: {
          status: "REVISION_REQUIRED",
          reviewNote: text(req.body?.justification) || "Des corrections sont requises.",
        },
      });
      await createNotificationRecord(tx, {
        targetUserId: application.applicantUserId,
        actor: actor.name,
        action: "Corrections requises",
        resource: current.name,
        resourceId: application.id,
        resourcePath: "/access-status",
        workspaceId: "heritia-platform",
        workspaceName: "Administration HERITIA",
        category: "REVISION_REQUIRED",
        detail: text(req.body?.justification) || "Des corrections sont requises sur votre dossier.",
      });
      updated.applications[0]!.status = "REVISION_REQUIRED";
    }

    if (status === "SUSPENDED") {
      await tx.adminAccessAccount.updateMany({
        where: { institutionId: current.id },
        data: { status: "SUSPENDED", suspendedAt: new Date() },
      });
    } else if (status === "VERIFIED" && application?.status === "ACTIVE") {
      await tx.adminAccessAccount.updateMany({
        where: { institutionId: current.id },
        data: { status: "ACTIVE", suspendedAt: null },
      });
    }
    return institutionView(updated);
  });
  await recordActivity(actor, status, "institution", institutionId, text(item["name"]));
  sendSuccess(res, item);
}));

router.get("/activity", requirePermission("dashboard.read"), asyncRoute(async (req, res) => {
  const workspaceIds = isCentralRequest(req)
    ? text(req.query["workspaceIds"]).split(",").filter(Boolean)
    : (await workspacesFor(req)).map(({ id }) => id);
  const records = await listRecords("activity");
  const items = workspaceIds.length
    ? records.filter((item) => workspaceIds.includes(text(item["workspaceId"])))
    : records;
  sendSuccess(res, page(items));
}));

const passportSearchLimit = rateLimit({
  scope: "admin-passport-search", limit: 20, windowMs: 60 * 1000,
});

router.get("/players", requirePermission("players.read"), (req, res, next) => {
  if (text(req.query["passportNumber"])) {
    passportSearchLimit(req, res, next);
  } else {
    next();
  }
}, asyncRoute(async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const requestedWorkspaceId = text(req.query["workspaceId"]);
  const institutionIds = isCentralRequest(req)
    ? requestedWorkspaceId ? [requestedWorkspaceId] : undefined
    : (await workspacesFor(req)).map(({ id }) => id);
  const requestedPassport = text(req.query["passportNumber"]);
  if (requestedPassport) {
    const passportNumber = normalizePassportSearch(requestedPassport);
    const passport = await prisma.culturalPassport.findUnique({ where: { passportNumber } });
    sendSuccess(res, page(passport
      ? await listInstitutionPlayers(institutionIds, passport.userId)
      : []));
    return;
  }
  sendSuccess(res, page(await listInstitutionPlayers(institutionIds)));
}));

router.get(
  "/players/passport/:number",
  requirePermission("players.read"),
  passportSearchLimit,
  asyncRoute(async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const passportNumber = normalizePassportSearch(text(req.params["number"]));
    const passport = await prisma.culturalPassport.findUnique({ where: { passportNumber } });
    if (!passport) throw new NotFoundError("Passeport culturel", "PASSPORT_NOT_FOUND");
    const institutionIds = isCentralRequest(req)
      ? undefined
      : (await workspacesFor(req)).map(({ id }) => id);
    const [player] = await listInstitutionPlayers(institutionIds, passport.userId);
    if (!player || player.playerMode !== "PLAYER") {
      throw new NotFoundError("Passeport culturel", "PASSPORT_NOT_FOUND");
    }
    sendSuccess(res, player);
  }),
);

async function scopedPlayerAffiliation(req: Request, playerUserId: string) {
  const affiliation = await prisma.playerAffiliation.findFirst({
    where: {
      playerUserId,
      ...(!isCentralRequest(req) ? { status: { not: "REVOKED" as const } } : {}),
    },
    include: {
      institution: true,
      documents: { include: { revisions: { orderBy: { replacedAt: "desc" } } } },
      decisions: { orderBy: { createdAt: "desc" } },
      player: { include: { user: { include: { profile: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!affiliation) throw new NotFoundError("Affiliation");
  if (!isCentralRequest(req)) {
    const workspaceIds = (await workspacesFor(req)).map(({ id }) => id);
    if (!affiliation.institutionId || !workspaceIds.includes(affiliation.institutionId)) {
      throw new ForbiddenError("Joueur hors de votre établissement.", "PLAYER_SCOPE_FORBIDDEN");
    }
  }
  return affiliation;
}

router.get("/players/:id", requirePermission("players.read"), asyncRoute(async (req, res) => {
  const playerUserId = text(req.params["id"]);
  if (isCentralRequest(req)) {
    const independent = await prisma.playerProfile.findUnique({
      where: { userId: playerUserId },
      include: { user: { include: { profile: true } }, affiliations: { take: 1 } },
    });
    if (independent && !independent.affiliations.length) {
      sendSuccess(res, {
        id: playerUserId,
        name: independent.user.profile?.displayName,
        avatarUrl: independent.user.profile?.avatarUrl,
        profileType: independent.type.toLowerCase(),
        playerMode: independent.mode,
        accountStatus: independent.user.status,
        emailVerified: independent.user.emailVerified,
        affiliationStatus: "NONE",
        joinedAt: independent.user.createdAt.toISOString(),
        experiencePoints: independent.experiencePoints,
        documents: [],
        decisions: [],
      });
      return;
    }
  }
  const affiliation = await scopedPlayerAffiliation(req, playerUserId);
  sendSuccess(res, {
    id: affiliation.playerUserId,
    name: affiliation.player.user.profile?.displayName,
    avatarUrl: affiliation.player.user.profile?.avatarUrl,
    profileType: affiliation.player.type.toLowerCase(),
    playerMode: affiliation.player.mode,
    accountStatus: affiliation.player.user.status,
    emailVerified: affiliation.player.user.emailVerified,
    institutionId: affiliation.institutionId,
    institutionName: affiliation.institution?.name ?? affiliation.declaredInstitutionName,
    affiliationStatus: affiliation.status,
    educationLevel: affiliation.educationLevel,
    className: affiliation.className,
    studyField: affiliation.studyField,
    faculty: affiliation.faculty,
    program: affiliation.program,
    academicYear: affiliation.academicYear,
    studentNumber: affiliation.studentNumber,
    joinedAt: affiliation.player.user.createdAt.toISOString(),
    affiliatedAt: affiliation.createdAt.toISOString(),
    documents: affiliation.documents.map((document) => ({
      id: document.id,
      kind: document.kind,
      fileName: document.fileName,
      status: document.status,
      reviewNote: document.reviewNote,
      uploadedAt: document.createdAt.toISOString(),
      revisions: document.revisions.map((revision) => ({
        id: revision.id,
        fileName: revision.fileName,
        replacedAt: revision.replacedAt.toISOString(),
      })),
    })),
    decisions: affiliation.decisions,
    experiencePoints: affiliation.player.experiencePoints,
  });
}));

router.get("/players/:id/documents/:documentId/download", requirePermission("players.read"), asyncRoute(async (req, res) => {
  const affiliation = await scopedPlayerAffiliation(req, text(req.params["id"]));
  const document = affiliation.documents.find((item) => item.id === text(req.params["documentId"]));
  if (!document) throw new NotFoundError("Justificatif");
  const root = path.resolve(env.PLAYER_DOCUMENT_STORAGE_DIR);
  const filePath = path.resolve(root, document.storageKey);
  if (!filePath.startsWith(`${root}${path.sep}`)) throw new ForbiddenError();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", document.mimeType);
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(document.fileName)}`);
  res.sendFile(filePath);
}));

router.get("/players/:id/documents/:documentId/revisions/:revisionId/download", requirePermission("players.read"), asyncRoute(async (req, res) => {
  const affiliation = await scopedPlayerAffiliation(req, text(req.params["id"]));
  const document = affiliation.documents.find((item) => item.id === text(req.params["documentId"]));
  const revision = document?.revisions.find((item) => item.id === text(req.params["revisionId"]));
  if (!revision) throw new NotFoundError("Version de justificatif");
  const root = path.resolve(env.PLAYER_DOCUMENT_STORAGE_DIR);
  const filePath = path.resolve(root, revision.storageKey);
  if (!filePath.startsWith(`${root}${path.sep}`)) throw new ForbiddenError();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", revision.mimeType);
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(revision.fileName)}`);
  res.sendFile(filePath);
}));

router.post("/players/:id/documents/:documentId/review", requirePermission("players.review"), asyncRoute(async (req, res) => {
  const affiliation = await scopedPlayerAffiliation(req, text(req.params["id"]));
  if (affiliation.status === "REVOKED") throw new BadRequestError("Affiliation révoquée.");
  const document = affiliation.documents.find((item) => item.id === text(req.params["documentId"]));
  if (!document) throw new NotFoundError("Justificatif");
  const status = text(req.body?.status);
  if (!["VERIFIED", "REVISION_REQUIRED", "REJECTED"].includes(status)) {
    throw new BadRequestError("Décision documentaire invalide.");
  }
  const note = text(req.body?.note).trim();
  if (status !== "VERIFIED" && !note) throw new BadRequestError("Une explication est requise.");
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "player_affiliations" WHERE "id" = ${affiliation.id} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "player_documents" WHERE "id" = ${document.id} FOR UPDATE`;
    const currentAffiliation = await tx.playerAffiliation.findUniqueOrThrow({ where: { id: affiliation.id } });
    if (currentAffiliation.status === "REVOKED") throw new BadRequestError("Affiliation révoquée.");
    const current = await tx.playerDocument.findUniqueOrThrow({ where: { id: document.id } });
    if (current.storageKey !== document.storageKey) {
      throw new BadRequestError("La pièce a été remplacée. Rechargez le dossier.", "DOCUMENT_CHANGED");
    }
    const updated = await tx.playerDocument.update({
      where: { id: document.id },
      data: {
        status: status as "VERIFIED" | "REVISION_REQUIRED" | "REJECTED",
        reviewNote: note || null,
        reviewedAt: new Date(),
      },
    });
    if (status !== "VERIFIED" && currentAffiliation.status === "VERIFIED") {
      await tx.playerAffiliation.update({
        where: { id: affiliation.id },
        data: { status: "DECLARED", verifiedAt: null },
      });
    }
    await tx.playerAffiliationDecision.create({
      data: { affiliationId: affiliation.id, actorUserId: req.user!.sub, action: `DOCUMENT_${status}`, note: note || null },
    });
    await createNotificationRecord(tx, {
      targetUserId: affiliation.playerUserId,
      actor: affiliation.institution?.name ?? "HERITIA",
      action: status === "VERIFIED" ? "Justificatif vérifié" : "Correction de justificatif demandée",
      resource: document.fileName,
      resourceId: document.id,
      workspaceId: affiliation.institutionId ?? "heritia-platform",
      workspaceName: affiliation.institution?.name ?? "Administration HERITIA",
      category: "DOCUMENT",
      detail: note || "Votre justificatif a été examiné.",
    });
    return updated;
  });
  sendSuccess(res, result);
}));

router.post("/players/:id/affiliation/review", requirePermission("players.review"), asyncRoute(async (req, res) => {
  const affiliation = await scopedPlayerAffiliation(req, text(req.params["id"]));
  const action = text(req.body?.action);
  const note = text(req.body?.note).trim();
  if (!["VERIFY", "REQUEST_REVISION", "REVOKE"].includes(action)) {
    throw new BadRequestError("Décision d'affiliation invalide.");
  }
  if (action !== "VERIFY" && !note) throw new BadRequestError("Une explication est requise.");
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "player_affiliations" WHERE "id" = ${affiliation.id} FOR UPDATE`;
    const current = await tx.playerAffiliation.findUniqueOrThrow({
      where: { id: affiliation.id },
      include: { documents: true },
    });
    if (current.status === "REVOKED") throw new BadRequestError("Affiliation révoquée.");
    if (action === "VERIFY" && (
      !current.institutionId
      || !current.documents.length
      || current.documents.some((document) => document.status !== "VERIFIED")
    )) {
      throw new BadRequestError("Vérifiez d'abord les justificatifs et l'établissement.", "DOCUMENT_REVIEW_REQUIRED");
    }
    const updated = await tx.playerAffiliation.update({
      where: { id: affiliation.id },
      data: {
        status: action === "REVOKE" ? "REVOKED" : action === "VERIFY" ? "VERIFIED" : "DECLARED",
        reviewerId: req.user!.sub,
        reviewNote: note || null,
        verifiedAt: action === "VERIFY" ? new Date() : null,
        revokedAt: action === "REVOKE" ? new Date() : null,
      },
    });
    await tx.playerAffiliationDecision.create({
      data: { affiliationId: affiliation.id, actorUserId: req.user!.sub, action, note: note || null },
    });
    await createNotificationRecord(tx, {
      targetUserId: affiliation.playerUserId,
      actor: affiliation.institution?.name ?? "HERITIA",
      action: action === "VERIFY" ? "Affiliation vérifiée" : action === "REVOKE" ? "Affiliation révoquée" : "Correction demandée",
      resource: affiliation.institution?.name ?? affiliation.declaredInstitutionName,
      resourceId: affiliation.id,
      workspaceId: affiliation.institutionId ?? "heritia-platform",
      workspaceName: affiliation.institution?.name ?? "Administration HERITIA",
      category: "AFFILIATION",
      detail: note || "Votre affiliation a été vérifiée.",
    });
    return updated;
  });
  sendSuccess(res, result);
}));

router.post("/players/:id/notifications", requirePermission("messages.create"), asyncRoute(async (req, res) => {
  const affiliation = await scopedPlayerAffiliation(req, text(req.params["id"]));
  if (affiliation.status === "REVOKED") throw new BadRequestError("Affiliation révoquée.");
  const title = text(req.body?.title).trim();
  const detail = text(req.body?.detail).trim();
  if (!title || !detail || title.length > 200 || detail.length > 2000) {
    throw new BadRequestError("Titre ou contenu de notification invalide.");
  }
  const sent = await prisma.$transaction(async (tx) => {
    return createNotificationRecord(tx, {
      targetUserId: affiliation.playerUserId,
      actor: affiliation.institution?.name ?? "HERITIA",
      action: title,
      resource: affiliation.institution?.name ?? affiliation.declaredInstitutionName,
      resourceId: affiliation.id,
      workspaceId: affiliation.institutionId ?? "heritia-platform",
      workspaceName: affiliation.institution?.name ?? "Administration HERITIA",
      category: "INSTITUTION",
      detail,
    });
  });
  sendSuccess(res, { sent }, undefined, 201);
}));

router.post("/player-notifications", requirePermission("messages.create"), asyncRoute(async (req, res) => {
  if (isCentralRequest(req)) {
    throw new BadRequestError("Choisissez un joueur depuis sa fiche pour une notification centrale.");
  }
  const actor = await trustedActorFrom(req);
  const audience = text(req.body?.audience);
  const title = text(req.body?.title).trim();
  const detail = text(req.body?.detail).trim();
  const className = text(req.body?.className).trim();
  const educationLevel = text(req.body?.educationLevel).trim();
  if (!title || !detail || title.length > 200 || detail.length > 2000) {
    throw new BadRequestError("Titre ou contenu de notification invalide.");
  }
  if (!["ALL", "CLASS", "LEVEL"].includes(audience)
    || audience === "CLASS" && !className
    || audience === "LEVEL" && !educationLevel) {
    throw new BadRequestError("Audience institutionnelle invalide.");
  }
  const affiliations = await prisma.playerAffiliation.findMany({
    where: {
      institutionId: actor.workspaceId,
      status: { not: "REVOKED" },
      player: {
        notificationInstitutionEnabled: true,
        user: { status: "ACTIVE", deletedAt: null },
      },
      ...(audience === "CLASS" ? { className } : {}),
      ...(audience === "LEVEL" ? { educationLevel } : {}),
    },
    select: { playerUserId: true },
  });
  const recipientIds = [...new Set(affiliations.map(({ playerUserId }) => playerUserId))];
  const createdAt = new Date().toISOString();
  for (let index = 0; index < recipientIds.length; index += 500) {
    await prisma.adminRecord.createMany({
      data: recipientIds.slice(index, index + 500).map((targetUserId) => ({
        domain: "notifications",
        workspaceId: actor.workspaceId,
        ownerUserId: targetUserId,
        status: "UNREAD",
        data: {
          targetUserId,
          actor: actor.name,
          action: title,
          resource: actor.workspaceName,
          workspaceId: actor.workspaceId,
          workspaceName: actor.workspaceName,
          category: "INSTITUTION",
          detail,
          read: false,
          readBy: {},
          createdAt,
        },
      })),
    });
  }
  await recordActivity(actor, "Envoi", "player-notification", actor.workspaceId, `${title} (${recipientIds.length})`);
  sendSuccess(res, { sentCount: recipientIds.length }, undefined, 201);
}));

router.get("/player-verifications", requirePermission("players.read"), asyncRoute(async (req, res) => {
  const institutionIds = isCentralRequest(req)
    ? undefined
    : (await workspacesFor(req)).map(({ id }) => id);
  const affiliations = await prisma.playerAffiliation.findMany({
    where: {
      status: "DECLARED",
      ...(institutionIds ? { institutionId: { in: institutionIds } } : {}),
    },
    include: {
      institution: true,
      documents: true,
      player: { include: { user: { include: { profile: true } } } },
      decisions: { orderBy: { createdAt: "desc" } },
    },
    orderBy: { createdAt: "desc" },
  });
  sendSuccess(res, page(affiliations.map((affiliation) => ({
    id: affiliation.id,
    playerUserId: affiliation.playerUserId,
    playerName: affiliation.player.user.profile?.displayName,
    profileType: affiliation.player.type.toLowerCase(),
    reason: affiliation.institutionId
      ? "Appartenance et justificatifs à examiner"
      : "Établissement non enregistré à rapprocher",
    responsible: affiliation.institutionId ? "INSTITUTION" : "HERITIA",
    institutionId: affiliation.institutionId,
    institutionName: affiliation.institution?.name ?? affiliation.declaredInstitutionName,
    requestedAt: affiliation.createdAt.toISOString(),
    documents: affiliation.documents.map((document) => ({
      id: document.id,
      kind: document.kind,
      status: document.status,
    })),
    decisions: affiliation.decisions,
  }))));
}));

router.get("/player-statistics", requirePermission("players.read"), asyncRoute(async (req, res) => {
  const institutionIds = isCentralRequest(req)
    ? text(req.query["workspaceId"]) ? [text(req.query["workspaceId"])] : undefined
    : (await workspacesFor(req)).map(({ id }) => id);
  const scopedAffiliations = await prisma.playerAffiliation.findMany({
    where: {
      status: { not: "REVOKED" },
      ...(institutionIds ? { institutionId: { in: institutionIds } } : {}),
    },
    select: {
      playerUserId: true,
      institutionId: true,
      status: true,
      createdAt: true,
      className: true,
      educationLevel: true,
      player: { select: { type: true, mode: true, user: { select: { status: true } } } },
    },
  });
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  if (institutionIds) {
    const distribution = (field: "className" | "educationLevel") => {
      const counts = new Map<string, number>();
      for (const affiliation of scopedAffiliations) {
        const key = affiliation[field] ?? "Non renseigné";
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return [...counts].map(([label, count]) => ({ label, count }));
    };
    sendSuccess(res, {
      totalPlayers: scopedAffiliations.length,
      verifiedPlayers: scopedAffiliations.filter((item) => item.status === "VERIFIED").length,
      pendingPlayers: scopedAffiliations.filter((item) => item.status === "DECLARED").length,
      newPlayers: scopedAffiliations.filter((item) => item.createdAt >= since).length,
      activePlayers: scopedAffiliations.filter((item) => item.player.user.status === "ACTIVE").length,
      byClass: distribution("className"),
      byLevel: distribution("educationLevel"),
    });
    return;
  }
  const [totalUsers, totalPlayers, independentExplorers, independentPlayers, pupils, students, activePlayers, newPlayers] = await Promise.all([
    prisma.user.count({ where: { deletedAt: null } }),
    prisma.playerProfile.count({ where: { mode: "PLAYER", user: { deletedAt: null } } }),
    prisma.playerProfile.count({ where: { type: "INDEPENDENT", mode: "EXPLORER", user: { deletedAt: null } } }),
    prisma.playerProfile.count({ where: { type: "INDEPENDENT", mode: "PLAYER", user: { deletedAt: null } } }),
    prisma.playerProfile.count({ where: { type: "PUPIL", user: { deletedAt: null } } }),
    prisma.playerProfile.count({ where: { type: "STUDENT", user: { deletedAt: null } } }),
    prisma.playerProfile.count({ where: { mode: "PLAYER", user: { deletedAt: null, status: "ACTIVE" } } }),
    prisma.playerProfile.count({ where: { mode: "PLAYER", createdAt: { gte: since }, user: { deletedAt: null } } }),
  ]);
  sendSuccess(res, {
    totalUsers,
    totalPlayers,
    independentExplorers,
    independentPlayers,
    institutionalPlayers: pupils + students,
    pupils,
    students,
    affiliatedPlayers: scopedAffiliations.filter((item) => item.institutionId).length,
    verifiedAffiliations: scopedAffiliations.filter((item) => item.status === "VERIFIED").length,
    pendingVerifications: scopedAffiliations.filter((item) => item.status === "DECLARED").length,
    unregisteredInstitutionPlayers: scopedAffiliations.filter((item) => !item.institutionId).length,
    activePlayers,
    newPlayers,
  });
}));

router.get("/communities", requirePermission("communities.read"), asyncRoute(async (req, res) => {
  const workspaceId = isCentralRequest(req)
    ? text(req.query["workspaceId"])
    : (await workspacesFor(req))[0]?.id ?? "";
  const records = await listRecords("communities");
  const items = workspaceId
    ? records.filter((item) => text(item["id"]) === workspaceId)
    : records;
  sendSuccess(res, page(items));
}));

router.post("/communities/:id/challenges", requirePermission("communities.moderate"), asyncRoute(async (req, res) => {
  const actor = await trustedActorFrom(req);
  if (!isCentralRequest(req) && text(req.params["id"]) !== actor.workspaceId) {
    throw new ForbiddenError();
  }
  const challenge: JsonObject = {
    ...asObject(req.body?.data),
    id: crypto.randomUUID(),
    status: "DRAFT",
    progress: 0,
  };
  const item = await updateRecord(
    "communities",
    text(req.params["id"]),
    (current) => ({
      ...current,
      challenges: [
        ...(Array.isArray(current["challenges"]) ? current["challenges"] : []),
        challenge,
      ],
    }),
  );
  await recordActivity(
    actor,
    "Création",
    "challenge",
    text(challenge["id"]),
    text(challenge["title"]),
  );
  sendSuccess(res, item, undefined, 201);
}));

router.get("/notifications", requirePermission("notifications.read"), asyncRoute(async (req, res) => {
  if (!req.user) throw new ForbiddenError();
  const workspaceIds = (await workspacesFor(req)).map(({ id }) => id);
  const records = await prisma.adminRecord.findMany({
    where: { domain: "notifications" },
    orderBy: { updatedAt: "desc" },
  });
  const items = records
    .map((record) => notificationView(record, req.user!.sub))
    .filter((item) => canReadNotification(item, req.user!.sub, workspaceIds));
  sendSuccess(res, page(items));
}));

router.patch("/notifications/:id", requirePermission("notifications.update"), asyncRoute(async (req, res) => {
  if (!req.user) throw new ForbiddenError();
  const read = Boolean(req.body?.read);
  const record = await prisma.adminRecord.findFirst({
    where: { id: text(req.params["id"]), domain: "notifications" },
  });
  if (!record) throw new NotFoundError("Notification");
  const workspaceIds = (await workspacesFor(req)).map(({ id }) => id);
  const currentView = notificationView(record, req.user.sub);
  if (!canReadNotification(currentView, req.user.sub, workspaceIds)) {
    throw new ForbiddenError();
  }
  const targetUserId = text(currentView["targetUserId"]);
  const updated = await updateRecord(
    "notifications",
    record.id,
    (current) => targetUserId === "*"
      ? {
          ...current,
          readBy: {
            ...asObject(current["readBy"]),
            [req.user!.sub]: read,
          },
        }
      : { ...current, read },
  );
  sendSuccess(res, notificationView({
    ...record,
    data: updated,
    version: Number(updated["version"]),
    updatedAt: new Date(text(updated["updatedAt"])),
  }, req.user.sub));
}));

router.post("/notifications/mark-all", requirePermission("notifications.update"), asyncRoute(async (req, res) => {
  if (!req.user) throw new ForbiddenError();
  const userId = req.user.sub;
  const workspaceIds = (await workspacesFor(req)).map(({ id }) => id);
  const records = await prisma.adminRecord.findMany({
    where: { domain: "notifications" },
  });
  const targets = records
    .map((record) => ({ record, view: notificationView(record, userId) }))
    .filter(({ view }) => canReadNotification(view, userId, workspaceIds));
  await Promise.all(targets.map(({ record, view }) => updateRecord(
    "notifications",
    record.id,
    (current) => text(view["targetUserId"]) === "*"
      ? {
          ...current,
          readBy: {
            ...asObject(current["readBy"]),
            [userId]: true,
          },
        }
      : { ...current, read: true },
  )));
  sendSuccess(res, { updated: targets.length });
}));

router.get("/assignments", requirePermission("assignments.read"), asyncRoute(async (req, res) => {
  const workspaceId = isCentralRequest(req)
    ? undefined
    : (await workspacesFor(req))[0]?.id;
  sendSuccess(res, await listRecords(
    "assignments",
    workspaceId ? { workspaceId } : {},
  ));
}));

router.post("/assignments", requirePermission("assignments.create"), asyncRoute(async (req, res) => {
  const actor = await trustedActorFrom(req);
  const now = new Date().toISOString();
  const item = await createRecord({
    domain: "assignments",
    workspaceId: actor.workspaceId,
    ownerUserId: text(req.body?.assigneeId),
    status: "ASSIGNED",
    data: {
      title: text(req.body?.title),
      description: text(req.body?.description),
      authorId: actor.userId,
      authorName: actor.name,
      assigneeId: text(req.body?.assigneeId),
      assigneeName: text(req.body?.assigneeName),
      workspaceId: actor.workspaceId,
      workspaceName: actor.workspaceName,
      relatedResource: text(req.body?.relatedResource) || undefined,
      priority: text(req.body?.priority, "NORMAL"),
      dueAt: text(req.body?.dueAt) || undefined,
      status: "ASSIGNED",
      createdAt: now,
    },
  });
  await recordActivity(actor, "Création", "assignment", text(item["id"]), text(item["title"]));
  sendSuccess(res, item, undefined, 201);
}));

router.patch("/assignments/:id", requirePermission("assignments.update"), asyncRoute(async (req, res) => {
  const status = text(req.body?.status);
  sendSuccess(res, await updateRecord(
    "assignments",
    text(req.params["id"]),
    (current) => ({ ...current, status }),
    status,
  ));
}));

router.get("/messages/recipients", requirePermission("messages.read"), asyncRoute(async (req, res) => {
  if (!req.user) throw new ForbiddenError();
  const account = await prisma.adminAccessAccount.findUnique({
    where: { userId: req.user.sub },
    select: { accessType: true, status: true, professionalProfile: { select: { id: true } } },
  });
  if (account?.status !== "ACTIVE" || !account.professionalProfile) throw new ForbiddenError();
  const institutionId = account.accessType === "TEACHER"
    ? await teacherMessagingInstitutionId(req.user.sub) : null;
  const users = await prisma.user.findMany({
    where: {
      id: { not: req.user.sub }, deletedAt: null, status: "ACTIVE",
      OR: [
        { roles: { some: { role: { name: { in: ["ADMIN", "HERITIA_ADMIN"] } } } } },
        ...(institutionId ? [{ adminAccessAccount: { is: {
          institutionId, status: "ACTIVE" as const,
          accessType: { in: institutionMessageAdminTypes },
        } } }] : []),
      ],
    },
    include: { profile: true, roles: { include: { role: true } }, adminAccessAccount: { include: { institution: true } } },
  });
  sendSuccess(res, page(users.map((user) => {
    const central = user.roles.some(({ role }) => ["ADMIN", "HERITIA_ADMIN"].includes(role.name));
    const institution = user.adminAccessAccount?.institution;
    return {
      id: user.id,
      name: user.profile?.displayName ?? user.profile?.username ?? user.email,
      profileType: central ? "HERITIA_ADMIN" : "INSTITUTION_ADMIN",
      role: user.roles.map(({ role }) => role.name).join(", "),
      institution: institution?.name ?? "HERITIA",
      workspaceId: institution?.id ?? "heritia-platform",
      workspaceName: institution?.name ?? "Administration HERITIA",
      status: user.status,
      verification: "VERIFIED",
      joinedAt: user.createdAt.toISOString(),
      lastActiveAt: user.updatedAt.toISOString(),
      publicSummary: "",
      privateDocuments: [],
    };
  })));
}));

router.get("/messages", requirePermission("messages.read"), asyncRoute(async (req, res) => {
  if (!req.user) throw new ForbiddenError();
  const items = (await listRecords("messages"))
    .filter((item) => isMessageParticipant(item, req.user!.sub));
  sendSuccess(res, page(items));
}));

router.post("/messages", requirePermission("messages.create"), asyncRoute(async (req, res) => {
  const actor = await trustedActorFrom(req);
  const subject = text(req.body?.subject).trim();
  const body = text(req.body?.body).trim();
  const recipientIds = [...new Set(stringArray(req.body?.recipientIds))]
    .filter((userId) => userId !== actor.userId);
  if (!subject || !body || recipientIds.length === 0) {
    throw new BadRequestError(
      "Le sujet, le contenu et au moins un destinataire sont requis.",
      "INVALID_MESSAGE",
    );
  }
  const recipients = await prisma.user.findMany({
    where: {
      id: { in: recipientIds },
      deletedAt: null,
      status: "ACTIVE",
    },
    include: { profile: true, playerProfile: true },
  });
  if (recipients.length !== recipientIds.length) {
    throw new BadRequestError(
      "Un ou plusieurs destinataires sont introuvables ou inactifs.",
      "INVALID_MESSAGE_RECIPIENT",
    );
  }
  let centralAdminIds = new Set<string>();
  const teacherInstitutionId = await teacherMessagingInstitutionId(actor.userId);
  let teacherInstitutionRecipientIds = new Set<string>();
  if (!isCentralRequest(req)) {
    const allowedPlayers = await prisma.playerAffiliation.findMany({
      where: {
        playerUserId: { in: recipientIds },
        institutionId: actor.workspaceId,
        status: { not: "REVOKED" },
      },
      select: { playerUserId: true },
    });
    const allowedAdmins = await prisma.adminAccessAccount.findMany({
      where: { userId: { in: recipientIds }, institutionId: actor.workspaceId, status: "ACTIVE" },
      select: { userId: true },
    });
    const teacherInstitutionAdmins = teacherInstitutionId
      ? await prisma.adminAccessAccount.findMany({
        where: { userId: { in: recipientIds }, institutionId: teacherInstitutionId,
          status: "ACTIVE", accessType: { in: institutionMessageAdminTypes } },
        select: { userId: true },
      }) : [];
    teacherInstitutionRecipientIds = new Set(teacherInstitutionAdmins.map(({ userId }) => userId));
    const affiliatedTeachers = await prisma.adminAccessAccount.findMany({
      where: {
        userId: { in: recipientIds }, accessType: "TEACHER", status: "ACTIVE",
        professionalProfile: { is: { affiliation: { is: {
          mode: "REGISTERED", status: "APPROVED", institutionId: actor.workspaceId,
        } } } },
      },
      select: { userId: true },
    });
    const centralAdmins = await prisma.userRole.findMany({
      where: {
        userId: { in: recipientIds },
        role: { name: { in: ["ADMIN", "HERITIA_ADMIN"] } },
      },
      select: { userId: true },
    });
    centralAdminIds = new Set(centralAdmins.map(({ userId }) => userId));
    const allowedIds = new Set([
      ...allowedPlayers.map(({ playerUserId }) => playerUserId),
      ...allowedAdmins.map(({ userId }) => userId),
      ...teacherInstitutionRecipientIds,
      ...affiliatedTeachers.map(({ userId }) => userId),
      ...centralAdmins.map(({ userId }) => userId),
    ]);
    if (recipientIds.some((id) => !allowedIds.has(id))) {
      throw new ForbiddenError("Un destinataire ne relève pas de votre établissement.", "MESSAGE_SCOPE_FORBIDDEN");
    }
  }
  const requestedThreadId = text(req.body?.threadId);
  let threadContext: JsonObject | undefined;
  if (requestedThreadId) {
    const thread = (await listRecords("messages"))
      .filter((message) => text(message["threadId"]) === requestedThreadId);
    threadContext = thread.find((message) => isMessageParticipant(message, actor.userId));
    const replyToCentralAdmin = threadContext
      && text(threadContext["workspaceId"]) === "heritia-platform"
      && recipientIds.every((id) => centralAdminIds.has(id))
      && thread.some((message) => recipientIds.includes(text(message["senderId"]))
        && stringArray(message["recipientIds"]).includes(actor.userId));
    const replyToTeacherInstitution = threadContext
      && teacherInstitutionId === text(threadContext["workspaceId"])
      && recipientIds.every((id) => teacherInstitutionRecipientIds.has(id));
    if (!threadContext || (!isCentralRequest(req)
      && text(threadContext["workspaceId"]) !== actor.workspaceId
      && !replyToCentralAdmin && !replyToTeacherInstitution)) {
      throw new ForbiddenError("Conversation inaccessible.", "MESSAGE_THREAD_FORBIDDEN");
    }
    const participants = new Set(thread.flatMap((message) => [
      text(message["senderId"]), ...stringArray(message["recipientIds"]),
    ]));
    if (recipientIds.some((id) => !participants.has(id))) {
      throw new ForbiddenError("Le destinataire ne participe pas à cette conversation.", "MESSAGE_THREAD_RECIPIENT_FORBIDDEN");
    }
    const parentMessageId = text(req.body?.parentMessageId);
    if (parentMessageId && !thread.some((message) => text(message["id"]) === parentMessageId)) {
      throw new BadRequestError("Message parent invalide.", "MESSAGE_PARENT_INVALID");
    }
  } else if (text(req.body?.parentMessageId)) {
    throw new BadRequestError("Une conversation est requise pour répondre.", "MESSAGE_THREAD_REQUIRED");
  }
  const teacherInstitution = !threadContext && teacherInstitutionId
    && recipientIds.every((id) => teacherInstitutionRecipientIds.has(id))
    ? await prisma.adminInstitution.findUnique({ where: { id: teacherInstitutionId }, select: { id: true, name: true } })
    : null;
  const messageWorkspaceId = text(threadContext?.["workspaceId"], teacherInstitution?.id ?? actor.workspaceId);
  const messageWorkspaceName = text(threadContext?.["workspaceName"], teacherInstitution?.name ?? actor.workspaceName);
  const recipientById = new Map(recipients.map((recipient) => [
    recipient.id,
    recipient.profile?.displayName ?? recipient.profile?.username ?? recipient.email,
  ]));
  const now = new Date().toISOString();
  const item = await createRecord({
    domain: "messages",
    workspaceId: messageWorkspaceId,
    ownerUserId: actor.userId,
    data: {
      threadId: requestedThreadId || crypto.randomUUID(),
      parentMessageId: text(req.body?.parentMessageId) || undefined,
      senderId: actor.userId,
      senderName: actor.name,
      recipientIds,
      recipientNames: recipientIds.map((id) => recipientById.get(id) ?? id),
      subject,
      body,
      relatedResource: text(req.body?.relatedResource) || undefined,
      workspaceId: messageWorkspaceId,
      workspaceName: messageWorkspaceName,
      priority: text(req.body?.priority, "NORMAL"),
      createdAt: now,
      readAtBy: {},
      importantBy: [],
      archivedBy: [],
    },
  });
  await prisma.$transaction(async (tx) => {
    await Promise.all(recipientIds.map((targetUserId) =>
      createNotificationRecord(tx, {
        targetUserId,
        actor: actor.name,
        action: "Nouveau message",
        resource: subject,
        resourceId: text(item["id"]),
        resourcePath: recipients.find((recipient) => recipient.id === targetUserId)?.playerProfile
          ? "/profile/messages" : undefined,
        workspaceId: messageWorkspaceId,
        workspaceName: messageWorkspaceName,
        category: "MESSAGE",
        detail: body.length > 160 ? `${body.slice(0, 157)}...` : body,
      })
    ));
  });
  await recordActivity(actor, "Envoi", "message", text(item["id"]), text(item["subject"]));
  sendSuccess(res, item, undefined, 201);
}));

for (const action of ["read", "important", "archive"] as const) {
  router.post(`/messages/:id/${action}`, requirePermission("messages.read"), asyncRoute(async (req, res) => {
    if (!req.user) throw new ForbiddenError();
    const userId = req.user.sub;
    const current = (await listRecords("messages"))
      .find((message) => text(message["id"]) === text(req.params["id"]));
    if (!current) throw new NotFoundError("Message");
    if (!isMessageParticipant(current, userId)) throw new ForbiddenError();
    const item = await updateRecord(
      "messages",
      text(req.params["id"]),
      (current) => {
        if (action === "read") {
          return {
            ...current,
            readAtBy: {
              ...asObject(current["readAtBy"]),
              [userId]: new Date().toISOString(),
            },
          };
        }
        const field = action === "important" ? "importantBy" : "archivedBy";
        const values = stringArray(current[field]);
        return {
          ...current,
          [field]: values.includes(userId)
            ? values.filter((id) => id !== userId)
            : [...values, userId],
        };
      },
    );
    sendSuccess(res, item);
  }));
}

router.get("/user-update-requests", requirePermission("users.read"), asyncRoute(async (_req, res) => {
  sendSuccess(res, await listRecords("user-update-requests"));
}));

router.post("/user-update-requests", requirePermission("users.update"), asyncRoute(async (req, res) => {
  const actor = await trustedActorFrom(req);
  const now = new Date().toISOString();
  const item = await createRecord({
    domain: "user-update-requests",
    workspaceId: actor.workspaceId,
    ownerUserId: text(req.body?.targetUserId),
    status: "PENDING",
    data: {
      targetUserId: text(req.body?.targetUserId),
      targetUserName: text(req.body?.targetUserName),
      field: text(req.body?.field),
      previousValue: text(req.body?.previousValue),
      proposedValue: text(req.body?.proposedValue),
      justification: text(req.body?.justification),
      requestedById: actor.userId,
      requestedByName: actor.name,
      workspaceId: actor.workspaceId,
      workspaceName: actor.workspaceName,
      status: "PENDING",
      createdAt: now,
    },
  });
  sendSuccess(res, item, undefined, 201);
}));

router.post("/user-update-requests/:id/review", requirePermission("users.update"), asyncRoute(async (req, res) => {
  const actor = await trustedActorFrom(req);
  const approved = Boolean(req.body?.approved);
  const status = approved ? "APPROVED" : "REJECTED";
  sendSuccess(res, await updateRecord(
    "user-update-requests",
    text(req.params["id"]),
    (current) => ({
      ...current,
      status,
      reviewedAt: new Date().toISOString(),
      reviewedBy: actor.name,
    }),
    status,
  ));
}));

router.get("/internal-admins", requirePermission("users.read"), asyncRoute(async (req, res) => {
  const workspaceId = isCentralRequest(req)
    ? undefined
    : (await workspacesFor(req))[0]?.id;
  sendSuccess(res, await listRecords(
    "internal-admins",
    workspaceId ? { workspaceId } : {},
  ));
}));

router.post("/internal-admins", requirePermission("internal-admins.manage"), asyncRoute(async (req, res) => {
  const actor = await trustedActorFrom(req);
  const item = await createRecord({
    domain: "internal-admins",
    workspaceId: actor.workspaceId,
    ownerUserId: text(req.body?.userId),
    status: "INVITED",
    data: {
      userId: text(req.body?.userId),
      name: text(req.body?.name),
      email: text(req.body?.email),
      title: text(req.body?.title),
      role: text(req.body?.role),
      workspaceId: actor.workspaceId,
      scope: text(req.body?.scope),
      permissions: stringArray(req.body?.permissions),
      status: "INVITED",
    },
  });
  sendSuccess(res, item, undefined, 201);
}));

router.patch("/internal-admins/:id/permissions", requirePermission("internal-admins.manage"), asyncRoute(async (req, res) => {
  if (!isCentralRequest(req)) {
    const workspaceId = (await workspacesFor(req))[0]?.id;
    const record = await prisma.adminRecord.findFirst({
      where: {
        id: text(req.params["id"]),
        domain: "internal-admins",
        workspaceId,
      },
      select: { id: true },
    });
    if (!record) throw new NotFoundError("Administrateur interne");
  }
  sendSuccess(res, await updateRecord(
    "internal-admins",
    text(req.params["id"]),
    (current) => ({
      ...current,
      permissions: stringArray(req.body?.permissions),
    }),
  ));
}));


const genericDomains = new Set([
  "verification",
  "moderation",
]);

const genericDomainPermissions: Record<string, {
  read: string;
  write: string;
}> = {
  verification: {
    read: "verification.read",
    write: "verification.review",
  },
  moderation: {
    read: "moderation.read",
    write: "moderation.decide",
  },
};

router.get("/:domain", asyncRoute(async (req, res) => {
  const domain = text(req.params["domain"]);
  if (!genericDomains.has(domain)) throw new BadRequestError("Unknown domain");
  await assertPermission(req, genericDomainPermissions[domain]!.read);
  const workspaceId = isCentralRequest(req)
    ? undefined
    : (await workspacesFor(req))[0]?.id;
  sendSuccess(res, page(await listRecords(
    domain,
    workspaceId ? { workspaceId } : {},
  )));
}));

router.post("/:domain", asyncRoute(async (req, res) => {
  const domain = text(req.params["domain"]);
  if (!genericDomains.has(domain)) throw new BadRequestError("Unknown domain");
  await assertPermission(req, genericDomainPermissions[domain]!.write);
  const actor = await trustedActorFrom(req);
  const input = asObject(req.body?.data);
  const item = await createRecord({
    domain,
    workspaceId: actor.workspaceId,
    ownerUserId: actor.userId,
    status: "draft",
    data: {
      ...input,
      subtitle: actor.workspaceName,
      owner: actor.name,
      status: "draft",
    },
  });
  await recordActivity(actor, "Création", domain, text(item["id"]), text(item["title"]));
  sendSuccess(res, item, undefined, 201);
}));

router.patch("/:domain/:id/status", asyncRoute(async (req, res) => {
  const domain = text(req.params["domain"]);
  if (!genericDomains.has(domain)) throw new BadRequestError("Unknown domain");
  await assertPermission(req, genericDomainPermissions[domain]!.write);
  const status = text(req.body?.status);
  const actor = await trustedActorFrom(req);
  if (!isCentralRequest(req)) {
    const record = await prisma.adminRecord.findFirst({
      where: {
        id: text(req.params["id"]),
        domain,
        workspaceId: actor.workspaceId,
      },
      select: { id: true },
    });
    if (!record) throw new NotFoundError("Élément administratif");
  }
  const item = await updateRecord(
    domain,
    text(req.params["id"]),
    (current) => ({ ...current, status }),
    status,
  );
  await recordActivity(actor, status, domain, text(item["id"]), text(item["title"]));
  sendSuccess(res, item);
}));

export { router as adminRouter };
