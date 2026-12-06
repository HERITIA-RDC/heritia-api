import { Router, type Request, type RequestHandler } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/requirePermission.js";
import { sendSuccess } from "../../utils/response.js";
import { parseExpeditionDraft, parseVersion } from "./content.schema.js";
import {
  contributionTransitions,
  type ContributionAction,
} from "./content-workflow.js";
import {
  createExpedition,
  getExpedition,
  listExpeditions,
  transitionExpedition,
  updateExpedition,
} from "./docs-expedition.repository.js";
import {
  assertContentWorkspace,
  contentActorFrom,
  isCentralContentActor,
} from "./content-actor.js";

const router = Router();
const asyncRoute = (
  handler: (req: Request, res: Parameters<RequestHandler>[1]) => Promise<void>,
): RequestHandler => (req, res, next) => {
  void handler(req, res).catch(next);
};

router.use(authenticate);

router.get("/", requirePermission("expeditions.read"), asyncRoute(async (req, res) => {
  const actor = await contentActorFrom(req);
  const workspaceId = isCentralContentActor(actor)
    ? typeof req.query["workspaceId"] === "string" ? req.query["workspaceId"] : undefined
    : actor.workspaceId;
  sendSuccess(res, { items: await listExpeditions(workspaceId) });
}));

router.post("/", requirePermission("expeditions.update"), asyncRoute(async (req, res) => {
  sendSuccess(
    res,
    await createExpedition(parseExpeditionDraft(req.body?.data), await contentActorFrom(req)),
    undefined,
    201,
  );
}));

router.get("/:id", requirePermission("expeditions.read"), asyncRoute(async (req, res) => {
  const [item, actor] = await Promise.all([
    getExpedition(String(req.params["id"] ?? "")),
    contentActorFrom(req),
  ]);
  assertContentWorkspace(item, actor);
  sendSuccess(res, item);
}));

router.patch("/:id", requirePermission("expeditions.update"), asyncRoute(async (req, res) => {
  const id = String(req.params["id"] ?? "");
  const actor = await contentActorFrom(req);
  assertContentWorkspace(await getExpedition(id), actor);
  sendSuccess(res, await updateExpedition(
    id,
    parseExpeditionDraft(req.body?.data),
    actor,
    parseVersion(req.body?.version),
  ));
}));

const expeditionActionPermissions: Record<ContributionAction, string> = {
  submit: "expeditions.update",
  "start-review": "expeditions.review",
  "request-revision": "expeditions.review",
  approve: "expeditions.approve",
  reject: "expeditions.review",
  publish: "expeditions.publish",
  unpublish: "expeditions.publish",
  archive: "expeditions.update",
};

for (const action of Object.keys(contributionTransitions) as ContributionAction[]) {
  router.post(
    `/:id/${action}`,
    requirePermission(expeditionActionPermissions[action]),
    asyncRoute(async (req, res) => {
      const id = String(req.params["id"] ?? "");
      const actor = await contentActorFrom(req);
      assertContentWorkspace(await getExpedition(id), actor);
      sendSuccess(res, await transitionExpedition(
        id,
        action,
        actor,
        typeof req.body?.comment === "string" ? req.body.comment : undefined,
        parseVersion(req.body?.version),
      ));
    }),
  );
}

export { router as expeditionRouter };
