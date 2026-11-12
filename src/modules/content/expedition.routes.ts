import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/requirePermission.js";
import { ForbiddenError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import { parseExpeditionDraft, parseVersion } from "./content.schema.js";
import {
  contributionTransitions,
  type ContributionAction,
} from "./content-workflow.js";
import type { ContentActor } from "./docs-content.repository.js";
import {
  createExpedition,
  getExpedition,
  listExpeditions,
  transitionExpedition,
  updateExpedition,
} from "./docs-expedition.repository.js";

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

router.use(authenticate);

router.get("/", requirePermission("content:read"), asyncRoute(async (req, res) => {
  const workspaceId = typeof req.query["workspaceId"] === "string"
    ? req.query["workspaceId"]
    : undefined;
  sendSuccess(res, { items: await listExpeditions(workspaceId) });
}));

router.post("/", requirePermission("content:write"), asyncRoute(async (req, res) => {
  sendSuccess(
    res,
    await createExpedition(parseExpeditionDraft(req.body?.data), await actorFrom(req)),
    undefined,
    201,
  );
}));

router.get("/:id", requirePermission("content:read"), asyncRoute(async (req, res) => {
  sendSuccess(res, await getExpedition(String(req.params["id"] ?? "")));
}));

router.patch("/:id", requirePermission("content:write"), asyncRoute(async (req, res) => {
  sendSuccess(res, await updateExpedition(
    String(req.params["id"] ?? ""),
    parseExpeditionDraft(req.body?.data),
    await actorFrom(req),
    parseVersion(req.body?.version),
  ));
}));

for (const [action, transition] of Object.entries(contributionTransitions)) {
  router.post(
    `/:id/${action}`,
    requirePermission(transition.permission),
    asyncRoute(async (req, res) => {
      sendSuccess(res, await transitionExpedition(
        String(req.params["id"] ?? ""),
        action as ContributionAction,
        await actorFrom(req),
        typeof req.body?.comment === "string" ? req.body.comment : undefined,
        parseVersion(req.body?.version),
      ));
    }),
  );
}

export { router as expeditionRouter };
