import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/requirePermission.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import { moveWeeklyTreasureToTrash } from "../admin/trash.service.js";
import { parseWeeklyTreasureDraft, weekStartAt } from "./weekly-treasure.schema.js";

function publicData(item: Awaited<ReturnType<typeof prisma.weeklyTreasure.findFirst>>): Record<string, unknown> {
  if (!item) throw new NotFoundError("Trésor de la semaine");
  return {
    ...item,
    weekStart: item.weekStart.toISOString().slice(0, 10),
    slug: `tresor-${item.id}`,
  };
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function owner(item: { authorId: string }, req: Request): void {
  if (!req.user || item.authorId !== req.user.sub) {
    throw new ForbiddenError("Seul l’auteur peut modifier cette publication.", "TREASURE_NOT_OWNER");
  }
}

const asyncRoute = (
  handler: (req: Request, res: Parameters<RequestHandler>[1]) => Promise<void>,
): RequestHandler => (req, res, next) => {
  void handler(req, res).catch(next);
};

const adminRouter = Router();
adminRouter.use(authenticate);

adminRouter.get("/", requirePermission("content:read"), asyncRoute(async (req, res) => {
  const workspaceId = typeof req.query["workspaceId"] === "string" ? req.query["workspaceId"] : undefined;
  const items = await prisma.weeklyTreasure.findMany({
    where: workspaceId ? { workspaceId } : undefined,
    orderBy: [{ weekStart: "desc" }, { createdAt: "desc" }],
  });
  sendSuccess(res, { items: items.map(publicData) });
}));

adminRouter.post("/", requirePermission("content:write"), asyncRoute(async (req, res) => {
  if (!req.user) throw new ForbiddenError();
  const draft = parseWeeklyTreasureDraft(req.body?.data);
  const actor = req.body?.actor;
  const user = await prisma.user.findUnique({ where: { id: req.user.sub }, include: { profile: true } });
  if (!user || user.deletedAt || user.status !== "ACTIVE") throw new ForbiddenError("Compte inactif.");
  try {
    const item = await prisma.weeklyTreasure.create({ data: {
      ...draft,
      linkedArticleSlug: draft.linkedArticleSlug || null,
      authorId: user.id,
      authorName: user.profile?.displayName || user.email,
      workspaceId: typeof actor?.workspaceId === "string" ? actor.workspaceId.slice(0, 120) : "heritia-platform",
      workspaceName: typeof actor?.workspaceName === "string" ? actor.workspaceName.slice(0, 160) : "Administration HERITIA",
      weekStart: weekStartAt(new Date()),
    } });
    sendSuccess(res, publicData(item), undefined, 201);
  } catch (error) {
    if (isUniqueConflict(error)) throw new ConflictError("Vous avez déjà un trésor pour cette semaine. Modifiez son brouillon existant.", "WEEKLY_TREASURE_EXISTS");
    throw error;
  }
}));

adminRouter.patch("/:id", requirePermission("content:write"), asyncRoute(async (req, res) => {
  const draft = parseWeeklyTreasureDraft(req.body?.data);
  const id = String(req.params["id"] ?? "");
  const existing = await prisma.weeklyTreasure.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Trésor de la semaine");
  owner(existing, req);
  if (existing.status !== "DRAFT") throw new ConflictError("Une publication déjà publiée ne peut plus être modifiée.", "TREASURE_ALREADY_PUBLISHED");
  const version = Number(req.body?.version);
  if (!Number.isInteger(version) || version < 1) throw new BadRequestError("Version invalide.", "INVALID_VERSION");
  const changed = await prisma.weeklyTreasure.updateMany({
    where: { id, version, status: "DRAFT" },
    data: { ...draft, linkedArticleSlug: draft.linkedArticleSlug || null, version: { increment: 1 } },
  });
  if (!changed.count) throw new ConflictError("Ce brouillon a été modifié entre-temps.", "VERSION_CONFLICT");
  sendSuccess(res, publicData(await prisma.weeklyTreasure.findUnique({ where: { id } })));
}));

adminRouter.post("/:id/publish", requirePermission("content:publish"), asyncRoute(async (req, res) => {
  const id = String(req.params["id"] ?? "");
  const existing = await prisma.weeklyTreasure.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Trésor de la semaine");
  owner(existing, req);
  if (existing.status !== "DRAFT") throw new ConflictError("Ce trésor n’est plus un brouillon.", "TREASURE_NOT_DRAFT");
  if (existing.weekStart.getTime() !== weekStartAt(new Date()).getTime()) {
    throw new ConflictError("La semaine de ce brouillon est terminée. Il ne peut plus être publié.", "TREASURE_WEEK_ENDED");
  }
  const version = Number(req.body?.version);
  if (!Number.isInteger(version) || version < 1) throw new BadRequestError("Version invalide.", "INVALID_VERSION");
  const changed = await prisma.weeklyTreasure.updateMany({
    where: { id, version, status: "DRAFT" },
    data: { status: "PUBLISHED", publishedAt: new Date(), version: { increment: 1 } },
  });
  if (!changed.count) throw new ConflictError("Ce brouillon a été modifié entre-temps.", "VERSION_CONFLICT");
  sendSuccess(res, publicData(await prisma.weeklyTreasure.findUnique({ where: { id } })));
}));

adminRouter.post("/:id/archive", requirePermission("content:archive"), asyncRoute(async (req, res) => {
  const id = String(req.params["id"] ?? "");
  const existing = await prisma.weeklyTreasure.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Trésor de la semaine");
  owner(existing, req);
  if (existing.status === "ARCHIVED") throw new ConflictError("Ce trésor est déjà archivé.", "TREASURE_ALREADY_ARCHIVED");
  const version = Number(req.body?.version);
  if (!Number.isInteger(version) || version < 1) throw new BadRequestError("Version invalide.", "INVALID_VERSION");
  const changed = await prisma.weeklyTreasure.updateMany({
    where: { id, version, status: existing.status },
    data: { status: "ARCHIVED", version: { increment: 1 } },
  });
  if (!changed.count) throw new ConflictError("Ce trésor a été modifié entre-temps.", "VERSION_CONFLICT");
  sendSuccess(res, publicData(await prisma.weeklyTreasure.findUnique({ where: { id } })));
}));

adminRouter.post("/:id/republish", requirePermission("content:publish"), asyncRoute(async (req, res) => {
  const id = String(req.params["id"] ?? "");
  const existing = await prisma.weeklyTreasure.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Trésor de la semaine");
  owner(existing, req);
  if (existing.status !== "ARCHIVED") throw new ConflictError("Seul un trésor archivé peut être republié.", "TREASURE_NOT_ARCHIVED");
  const currentWeek = weekStartAt(new Date());
  if (existing.weekStart.getTime() >= currentWeek.getTime()) {
    throw new ConflictError("Ce trésor pourra être republié à partir de la semaine prochaine.", "TREASURE_REPUBLISH_TOO_EARLY");
  }
  const version = Number(req.body?.version);
  if (!Number.isInteger(version) || version !== existing.version) throw new ConflictError("Cette archive a été modifiée entre-temps.", "VERSION_CONFLICT");
  try {
    const item = await prisma.weeklyTreasure.create({ data: {
      authorId: existing.authorId,
      authorName: existing.authorName,
      workspaceId: existing.workspaceId,
      workspaceName: existing.workspaceName,
      title: existing.title,
      description: existing.description,
      story: existing.story,
      imageUrl: existing.imageUrl,
      sourceDate: existing.sourceDate,
      sourcePlace: existing.sourcePlace,
      sourceReference: existing.sourceReference,
      linkedArticleSlug: existing.linkedArticleSlug,
      weekStart: currentWeek,
      status: "PUBLISHED",
      publishedAt: new Date(),
    } });
    sendSuccess(res, publicData(item), undefined, 201);
  } catch (error) {
    if (isUniqueConflict(error)) throw new ConflictError("Vous avez déjà un trésor pour la semaine en cours.", "WEEKLY_TREASURE_EXISTS");
    throw error;
  }
}));

adminRouter.delete("/:id", requirePermission("content:delete"), asyncRoute(async (req, res) => {
  const id = String(req.params["id"] ?? "");
  const existing = await prisma.weeklyTreasure.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Trésor de la semaine");
  owner(existing, req);
  if (existing.status !== "ARCHIVED") throw new ConflictError("Archivez ce trésor avant de le déplacer vers la corbeille.", "TREASURE_NOT_ARCHIVED");
  const version = Number(req.body?.version);
  if (!Number.isInteger(version) || version !== existing.version) throw new ConflictError("Cette archive a été modifiée entre-temps.", "VERSION_CONFLICT");
  const trash = await moveWeeklyTreasureToTrash(existing, { id: existing.authorId, name: existing.authorName });
  sendSuccess(res, { trashed: true, trashId: trash.id });
}));

const publicRouter = Router();
publicRouter.get("/", asyncRoute(async (req, res) => {
  const currentWeek = req.query["currentWeek"] === "true";
  const items = await prisma.weeklyTreasure.findMany({
    where: { status: "PUBLISHED", ...(currentWeek ? { weekStart: weekStartAt(new Date()) } : {}) },
    orderBy: [{ publishedAt: "asc" }, { id: "asc" }],
  });
  res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  sendSuccess(res, { items: items.map(publicData) });
}));

export { adminRouter as weeklyTreasureAdminRouter, publicRouter as weeklyTreasurePublicRouter };
