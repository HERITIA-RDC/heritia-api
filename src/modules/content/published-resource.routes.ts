import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import {
  assertPermission,
  requirePermission,
} from "../../middlewares/requirePermission.js";
import { BadRequestError, ForbiddenError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import { parseResourceDraft } from "./content.schema.js";
import type { ContentActor } from "./docs-content.repository.js";
import {
  createPublishedResource,
  listPublishedResourcesAdmin,
  updatePublishedResourceStatus,
  type PublishedResourceDomain,
  type ResourceStatus,
} from "./docs-resource.repository.js";

const asyncRoute = (
  handler: (req: Request, res: Parameters<RequestHandler>[1]) => Promise<void>,
): RequestHandler => (req, res, next) => {
  void handler(req, res).catch(next);
};

async function actorFrom(req: Request): Promise<ContentActor> {
  if (!req.user) throw new ForbiddenError();
  const user = await prisma.user.findUnique({
    where: { id: req.user.sub },
    include: { profile: true },
  });
  if (!user || user.deletedAt || user.status !== "ACTIVE") {
    throw new ForbiddenError("Compte administrateur inactif.", "INACTIVE_ACCOUNT");
  }
  return {
    userId: user.id,
    email: user.email,
    name: user.profile?.displayName || user.email,
    roles: req.user.roles,
    workspaceId: "heritia-platform",
    workspaceName: "Administration HERITIA",
    workspaceType: "HERITIA",
  };
}

function parseStatus(value: unknown): ResourceStatus {
  const allowed: ResourceStatus[] = ["draft", "submitted", "under_review", "approved", "published", "archived"];
  if (typeof value !== "string" || !allowed.includes(value as ResourceStatus)) {
    throw new BadRequestError("Statut de ressource invalide.", "INVALID_STATUS");
  }
  return value as ResourceStatus;
}

function permissionFor(status: ResourceStatus): string {
  if (status === "draft" || status === "submitted") return "content:write";
  if (status === "under_review" || status === "approved") return "content:review";
  if (status === "published") return "content:publish";
  return "content:archive";
}

export function createPublishedResourceRouter(domain: PublishedResourceDomain): Router {
  const router = Router();
  router.use(authenticate);
  router.get("/", requirePermission("content:read"), asyncRoute(async (_req, res) => {
    sendSuccess(res, { items: await listPublishedResourcesAdmin(domain) });
  }));
  router.post("/", requirePermission("content:write"), asyncRoute(async (req, res) => {
    sendSuccess(
      res,
      await createPublishedResource(domain, parseResourceDraft(req.body?.data), await actorFrom(req)),
      undefined,
      201,
    );
  }));
  router.patch("/:id/status", asyncRoute(async (req, res) => {
    const status = parseStatus(req.body?.status);
    await assertPermission(req, permissionFor(status));
    sendSuccess(res, await updatePublishedResourceStatus(
      domain,
      String(req.params["id"] ?? ""),
      status,
      await actorFrom(req),
    ));
  }));
  return router;
}
