import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/requirePermission.js";
import { BadRequestError, ForbiddenError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import type { ContentActor } from "../content/docs-content.repository.js";
import { destroyTrash, emptyTrash, listTrash, moveAdminRecordToTrash, restoreTrash, type TrashActor } from "./trash.service.js";

const router = Router();
const asyncRoute = (handler: (req: Request, res: Parameters<RequestHandler>[1]) => Promise<void>): RequestHandler => (req, res, next) => { void handler(req, res).catch(next); };

function idsFrom(value: unknown): string[] {
  const ids = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
  if (!ids.length || ids.length > 100) throw new BadRequestError("Sélection de corbeille invalide.", "INVALID_TRASH_SELECTION");
  return [...new Set(ids)];
}

async function actorFrom(req: Request): Promise<TrashActor & ContentActor> {
  if (!req.user) throw new ForbiddenError();
  const user = await prisma.user.findUnique({ where: { id: req.user.sub }, include: { profile: true } });
  if (!user || user.deletedAt || user.status !== "ACTIVE") throw new ForbiddenError("Compte inactif.");
  const name = user.profile?.displayName || user.email;
  return {
    id: user.id,
    userId: user.id,
    email: user.email,
    name,
    roles: req.user.roles,
    workspaceId: "heritia-platform",
    workspaceName: "Administration HERITIA",
    workspaceType: "HERITIA",
  };
}

router.use(authenticate);
router.get("/", requirePermission("content:read"), asyncRoute(async (req, res) => {
  const workspaceId = typeof req.query["workspaceId"] === "string" ? req.query["workspaceId"] : undefined;
  sendSuccess(res, { items: await listTrash(workspaceId) });
}));
router.post("/restore", requirePermission("content:archive"), asyncRoute(async (req, res) => {
  sendSuccess(res, { restored: await restoreTrash(idsFrom(req.body?.ids), await actorFrom(req)) });
}));
router.delete("/all", requirePermission("content:delete"), asyncRoute(async (req, res) => {
  const workspaceId = typeof req.body?.workspaceId === "string" ? req.body.workspaceId : undefined;
  sendSuccess(res, { deleted: await emptyTrash(workspaceId) });
}));
router.delete("/admin-record/:domain/:id", requirePermission("content:delete"), asyncRoute(async (req, res) => {
  const item = await moveAdminRecordToTrash(String(req.params["domain"] ?? ""), String(req.params["id"] ?? ""), await actorFrom(req));
  sendSuccess(res, { trashed: true, trashId: item.id });
}));
router.delete("/", requirePermission("content:delete"), asyncRoute(async (req, res) => {
  sendSuccess(res, { deleted: await destroyTrash(idsFrom(req.body?.ids)) });
}));

export { router as trashRouter };
