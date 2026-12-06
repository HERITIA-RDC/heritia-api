import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/requirePermission.js";
import { BadRequestError, NotFoundError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import type { ContentActor } from "../content/docs-content.repository.js";
import {
  contentActorFrom,
  isCentralContentActor,
} from "../content/content-actor.js";
import { destroyTrash, emptyTrash, listTrash, moveAdminRecordToTrash, restoreTrash, type TrashActor } from "./trash.service.js";

const router = Router();
const asyncRoute = (handler: (req: Request, res: Parameters<RequestHandler>[1]) => Promise<void>): RequestHandler => (req, res, next) => { void handler(req, res).catch(next); };

function idsFrom(value: unknown): string[] {
  const ids = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
  if (!ids.length || ids.length > 100) throw new BadRequestError("Sélection de corbeille invalide.", "INVALID_TRASH_SELECTION");
  return [...new Set(ids)];
}

async function actorFrom(req: Request): Promise<TrashActor & ContentActor> {
  const actor = await contentActorFrom(req);
  return { ...actor, id: actor.userId };
}

async function assertTrashScope(
  ids: readonly string[],
  actor: ContentActor,
): Promise<void> {
  if (isCentralContentActor(actor)) return;
  const count = await prisma.adminRecord.count({
    where: {
      id: { in: [...ids] },
      domain: "trash",
      workspaceId: actor.workspaceId,
    },
  });
  if (count !== ids.length) throw new NotFoundError("Élément de corbeille");
}

router.use(authenticate);
router.get("/", requirePermission("archives.read"), asyncRoute(async (req, res) => {
  const actor = await actorFrom(req);
  const workspaceId = isCentralContentActor(actor)
    ? typeof req.query["workspaceId"] === "string" ? req.query["workspaceId"] : undefined
    : actor.workspaceId;
  sendSuccess(res, { items: await listTrash(workspaceId) });
}));
router.post("/restore", requirePermission("archives.restore"), asyncRoute(async (req, res) => {
  const ids = idsFrom(req.body?.ids);
  const actor = await actorFrom(req);
  await assertTrashScope(ids, actor);
  sendSuccess(res, { restored: await restoreTrash(ids, actor) });
}));
router.delete("/all", requirePermission("articles.delete"), asyncRoute(async (req, res) => {
  const actor = await actorFrom(req);
  const workspaceId = isCentralContentActor(actor)
    ? typeof req.body?.workspaceId === "string" ? req.body.workspaceId : undefined
    : actor.workspaceId;
  sendSuccess(res, { deleted: await emptyTrash(workspaceId) });
}));
router.delete("/admin-record/:domain/:id", requirePermission("articles.delete"), asyncRoute(async (req, res) => {
  const domain = String(req.params["domain"] ?? "");
  const id = String(req.params["id"] ?? "");
  const actor = await actorFrom(req);
  if (!isCentralContentActor(actor)) {
    const allowed = await prisma.adminRecord.findFirst({
      where: { id, domain, workspaceId: actor.workspaceId },
      select: { id: true },
    });
    if (!allowed) throw new NotFoundError("Élément administratif");
  }
  const item = await moveAdminRecordToTrash(domain, id, actor);
  sendSuccess(res, { trashed: true, trashId: item.id });
}));
router.delete("/", requirePermission("articles.delete"), asyncRoute(async (req, res) => {
  const ids = idsFrom(req.body?.ids);
  const actor = await actorFrom(req);
  await assertTrashScope(ids, actor);
  sendSuccess(res, { deleted: await destroyTrash(ids) });
}));

export { router as trashRouter };
