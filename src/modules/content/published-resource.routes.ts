import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import {
  assertPermission,
  requirePermission,
} from "../../middlewares/requirePermission.js";
import { BadRequestError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import { createNotificationRecord } from "../admin/notification-record.js";
import { parseResourceDraft } from "./content.schema.js";
import {
  contentActorFrom,
  isCentralContentActor,
} from "./content-actor.js";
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

function parseStatus(value: unknown): ResourceStatus {
  const allowed: ResourceStatus[] = ["draft", "submitted", "under_review", "approved", "published", "archived"];
  if (typeof value !== "string" || !allowed.includes(value as ResourceStatus)) {
    throw new BadRequestError("Statut de ressource invalide.", "INVALID_STATUS");
  }
  return value as ResourceStatus;
}

const domainPermissions: Record<PublishedResourceDomain, {
  read: string;
  create: string;
  update: string;
}> = {
  articles: { read: "articles.read", create: "articles.create", update: "articles.update" },
  museum: { read: "museum.read", create: "museum.update", update: "museum.update" },
  parks: { read: "parks.read", create: "parks.update", update: "parks.update" },
  explorer: { read: "explorer.read", create: "explorer.update", update: "explorer.update" },
  chronology: { read: "chronology.read", create: "chronology.update", update: "chronology.update" },
};

function permissionFor(
  domain: PublishedResourceDomain,
  status: ResourceStatus,
): string {
  if (domain !== "articles") return domainPermissions[domain].update;
  if (status === "draft") return "articles.update";
  if (status === "submitted") return "articles.submit";
  if (status === "under_review") return "articles.review";
  if (status === "approved") return "articles.approve";
  if (status === "published") return "articles.publish";
  return "articles.archive";
}

export function createPublishedResourceRouter(domain: PublishedResourceDomain): Router {
  const router = Router();
  router.use(authenticate);
  router.get("/", requirePermission(domainPermissions[domain].read), asyncRoute(async (req, res) => {
    const actor = await contentActorFrom(req);
    const central = isCentralContentActor(actor);
    sendSuccess(res, {
      items: await listPublishedResourcesAdmin(
        domain,
        central ? undefined : actor.workspaceId,
      ),
    });
  }));
  router.post("/", requirePermission(domainPermissions[domain].create), asyncRoute(async (req, res) => {
    sendSuccess(
      res,
      await createPublishedResource(
        domain,
        parseResourceDraft(req.body?.data, domain),
        await contentActorFrom(req),
      ),
      undefined,
      201,
    );
  }));
  router.patch("/:id/status", asyncRoute(async (req, res) => {
    const status = parseStatus(req.body?.status);
    await assertPermission(req, permissionFor(domain, status));
    const actor = await contentActorFrom(req);
    const central = isCentralContentActor(actor);
    const item = await updatePublishedResourceStatus(
      domain,
      String(req.params["id"] ?? ""),
      status,
      actor,
      central ? undefined : actor.workspaceId,
    );
    const resourceId = String(req.params["id"] ?? "");
    if (status === "submitted" && !central) {
      await createNotificationRecord(prisma, {
        targetUserId: "*",
        actor: actor.name,
        action: "Nouvel article à examiner",
        resource: String(item["title"] ?? "Article"),
        resourceId,
        resourcePath: "/articles",
        workspaceId: "heritia-platform",
        workspaceName: "Administration HERITIA",
        category: "REVIEW",
        detail: `${actor.workspaceName} a soumis un article.`,
      });
    }
    const ownerUserId = typeof item["ownerUserId"] === "string"
      ? item["ownerUserId"]
      : undefined;
    const ownerNotifications = {
      under_review: { action: "Examen de l'article commencé", category: "REVIEW" as const },
      approved: { action: "Article approuvé", category: "APPROVAL" as const },
      published: { action: "Article publié", category: "PUBLICATION" as const },
      archived: { action: "Article archivé", category: "SYSTEM" as const },
    };
    const ownerNotification = status in ownerNotifications
      ? ownerNotifications[status as keyof typeof ownerNotifications]
      : undefined;
    if (central && ownerUserId && ownerUserId !== actor.userId && ownerNotification) {
      await createNotificationRecord(prisma, {
        targetUserId: ownerUserId,
        actor: actor.name,
        action: ownerNotification.action,
        resource: String(item["title"] ?? "Article"),
        resourceId,
        resourcePath: "/articles",
        workspaceId: String(item["workspaceId"] ?? "heritia-platform"),
        workspaceName: actor.workspaceName,
        category: ownerNotification.category,
        detail: ownerNotification.action,
      });
    }
    sendSuccess(res, item);
  }));
  return router;
}
