import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/requirePermission.js";
import { BadRequestError, ForbiddenError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import { moveContributionToTrash } from "../admin/trash.service.js";
import { parseContributionDraft, parseVersion } from "./content.schema.js";
import {
  createContribution,
  getContribution,
  listContributions,
  restoreContribution,
  transitionContribution,
  updateContribution,
  type ContentActor,
} from "./docs-content.repository.js";
import {
  contributionTransitions,
  type ContributionAction,
} from "./content-workflow.js";

const router = Router();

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

function positiveInteger(value: unknown, fallback: number, maximum = 100): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new BadRequestError(`Valeur de pagination invalide : ${String(value)}`);
  }
  return parsed;
}

router.use(authenticate);

router.get("/", requirePermission("content:read"), asyncRoute(async (req, res) => {
  const allItems = await listContributions({
    workspaceId: typeof req.query["workspaceId"] === "string" ? req.query["workspaceId"] : undefined,
    status: typeof req.query["status"] === "string" ? req.query["status"] : undefined,
    type: typeof req.query["type"] === "string" ? req.query["type"] : undefined,
    search: typeof req.query["search"] === "string" ? req.query["search"] : undefined,
  });
  const page = positiveInteger(req.query["page"], 1, 10_000);
  const pageSize = positiveInteger(req.query["pageSize"], 100);
  const start = (page - 1) * pageSize;
  sendSuccess(res, {
    items: allItems.slice(start, start + pageSize),
    pagination: {
      page,
      pageSize,
      total: allItems.length,
      totalPages: Math.ceil(allItems.length / pageSize),
    },
  });
}));

router.post("/", requirePermission("content:write"), asyncRoute(async (req, res) => {
  const item = await createContribution(
    parseContributionDraft(req.body?.data),
    await actorFrom(req),
  );
  sendSuccess(res, item, undefined, 201);
}));

router.get("/:id", requirePermission("content:read"), asyncRoute(async (req, res) => {
  sendSuccess(res, await getContribution(String(req.params["id"] ?? "")));
}));

router.patch("/:id", requirePermission("content:write"), asyncRoute(async (req, res) => {
  const item = await updateContribution(
    String(req.params["id"] ?? ""),
    parseContributionDraft(req.body?.data),
    await actorFrom(req),
    parseVersion(req.body?.version),
  );
  sendSuccess(res, item);
}));

router.delete("/:id", requirePermission("content:delete"), asyncRoute(async (req, res) => {
  const id = String(req.params["id"] ?? "");
  const item = await getContribution(id);
  const trash = await moveContributionToTrash(
    item,
    await actorFrom(req),
    parseVersion(req.body?.version),
  );
  sendSuccess(res, { trashed: true, trashId: trash.id });
}));

for (const [action, transition] of Object.entries(contributionTransitions)) {
  router.post(
    `/:id/${action}`,
    requirePermission(transition.permission),
    asyncRoute(async (req, res) => {
      const item = await transitionContribution(
        String(req.params["id"] ?? ""),
        action as ContributionAction,
        await actorFrom(req),
        typeof req.body?.comment === "string" ? req.body.comment : undefined,
        parseVersion(req.body?.version),
      );
      sendSuccess(res, item);
    }),
  );
}

router.post("/:id/restore", requirePermission("content:archive"), asyncRoute(async (req, res) => {
  const item = await restoreContribution(
    String(req.params["id"] ?? ""),
    await actorFrom(req),
    typeof req.body?.comment === "string" ? req.body.comment : undefined,
    parseVersion(req.body?.version),
  );
  sendSuccess(res, item);
}));

export { router as contributionRouter };
