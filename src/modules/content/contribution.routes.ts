import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/requirePermission.js";
import { BadRequestError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import { moveContributionToTrash } from "../admin/trash.service.js";
import { createNotificationRecord } from "../admin/notification-record.js";
import { parseContributionDraft, parseVersion } from "./content.schema.js";
import {
  createContribution,
  getContribution,
  listContributions,
  restoreContribution,
  transitionContribution,
  updateContribution,
} from "./docs-content.repository.js";
import {
  contributionTransitions,
  type ContributionAction,
} from "./content-workflow.js";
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

function positiveInteger(value: unknown, fallback: number, maximum = 100): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new BadRequestError(`Valeur de pagination invalide : ${String(value)}`);
  }
  return parsed;
}

router.use(authenticate);

router.get("/", requirePermission("articles.read"), asyncRoute(async (req, res) => {
  const actor = await contentActorFrom(req);
  const allItems = await listContributions({
    workspaceId: isCentralContentActor(actor)
      ? typeof req.query["workspaceId"] === "string" ? req.query["workspaceId"] : undefined
      : actor.workspaceId,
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

router.post("/", requirePermission("articles.create"), asyncRoute(async (req, res) => {
  const item = await createContribution(
    parseContributionDraft(req.body?.data),
    await contentActorFrom(req),
  );
  sendSuccess(res, item, undefined, 201);
}));

router.get("/:id", requirePermission("articles.read"), asyncRoute(async (req, res) => {
  const [item, actor] = await Promise.all([
    getContribution(String(req.params["id"] ?? "")),
    contentActorFrom(req),
  ]);
  assertContentWorkspace(item, actor);
  sendSuccess(res, item);
}));

router.patch("/:id", requirePermission("articles.update"), asyncRoute(async (req, res) => {
  const id = String(req.params["id"] ?? "");
  const actor = await contentActorFrom(req);
  assertContentWorkspace(await getContribution(id), actor);
  const item = await updateContribution(
    id,
    parseContributionDraft(req.body?.data),
    actor,
    parseVersion(req.body?.version),
  );
  sendSuccess(res, item);
}));

router.delete("/:id", requirePermission("articles.delete"), asyncRoute(async (req, res) => {
  const id = String(req.params["id"] ?? "");
  const item = await getContribution(id);
  const actor = await contentActorFrom(req);
  assertContentWorkspace(item, actor);
  const trash = await moveContributionToTrash(
    item,
    actor,
    parseVersion(req.body?.version),
  );
  sendSuccess(res, { trashed: true, trashId: trash.id });
}));

const contributionActionPermissions: Record<ContributionAction, string> = {
  submit: "articles.submit",
  "start-review": "articles.review",
  "request-revision": "articles.review",
  approve: "articles.approve",
  reject: "articles.review",
  publish: "articles.publish",
  unpublish: "articles.publish",
  archive: "articles.archive",
};

const contributionActionNotifications: Partial<Record<ContributionAction, {
  action: string;
  category: "REVIEW" | "REVISION_REQUIRED" | "APPROVAL" | "PUBLICATION" | "REJECTION";
}>> = {
  "start-review": { action: "Examen commencé", category: "REVIEW" },
  "request-revision": { action: "Corrections demandées", category: "REVISION_REQUIRED" },
  approve: { action: "Contribution approuvée", category: "APPROVAL" },
  reject: { action: "Contribution rejetée", category: "REJECTION" },
  publish: { action: "Contribution publiée", category: "PUBLICATION" },
};

for (const action of Object.keys(contributionTransitions) as ContributionAction[]) {
  router.post(
    `/:id/${action}`,
    requirePermission(contributionActionPermissions[action]),
    asyncRoute(async (req, res) => {
      const id = String(req.params["id"] ?? "");
      const actor = await contentActorFrom(req);
      assertContentWorkspace(await getContribution(id), actor);
      const item = await transitionContribution(
        id,
        action,
        actor,
        typeof req.body?.comment === "string" ? req.body.comment : undefined,
        parseVersion(req.body?.version),
      );
      if (action === "submit" && !isCentralContentActor(actor)) {
        await createNotificationRecord(prisma, {
          targetUserId: "*",
          actor: actor.name,
          action: "Nouvelle contribution à examiner",
          resource: String(item["title"] ?? "Contribution"),
          resourceId: id,
          resourcePath: `/contributions/${id}`,
          workspaceId: "heritia-platform",
          workspaceName: "Administration HERITIA",
          category: "REVIEW",
          detail: `${actor.workspaceName} a soumis une contribution.`,
        });
      }
      const notification = contributionActionNotifications[action];
      const ownerUserId = typeof item["contributorId"] === "string"
        ? item["contributorId"]
        : undefined;
      if (
        notification
        && isCentralContentActor(actor)
        && ownerUserId
        && ownerUserId !== actor.userId
      ) {
        await createNotificationRecord(prisma, {
          targetUserId: ownerUserId,
          actor: actor.name,
          action: notification.action,
          resource: String(item["title"] ?? "Contribution"),
          resourceId: id,
          resourcePath: `/contributions/${id}`,
          workspaceId: String(item["workspaceId"] ?? "heritia-platform"),
          workspaceName: String(item["institution"] ?? actor.workspaceName),
          category: notification.category,
          detail: typeof req.body?.comment === "string"
            ? req.body.comment
            : notification.action,
        });
      }
      sendSuccess(res, item);
    }),
  );
}

router.post("/:id/restore", requirePermission("articles.archive"), asyncRoute(async (req, res) => {
  const id = String(req.params["id"] ?? "");
  const actor = await contentActorFrom(req);
  assertContentWorkspace(await getContribution(id), actor);
  const item = await restoreContribution(
    id,
    actor,
    typeof req.body?.comment === "string" ? req.body.comment : undefined,
    parseVersion(req.body?.version),
  );
  sendSuccess(res, item);
}));

export { router as contributionRouter };
