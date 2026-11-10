import crypto from "node:crypto";
import { Router, type Request, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requireRole } from "../../middlewares/authenticate.js";
import { BadRequestError, ForbiddenError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import {
  asObject,
  createRecord,
  getRecord,
  getWorkspaceSettings,
  listRecords,
  saveWorkspaceSettings,
  updateRecord,
  type JsonObject,
} from "./admin.repository.js";

const router = Router();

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

function actorFrom(req: Request): Actor {
  const supplied = asObject(req.body?.actor);
  if (!req.user) throw new ForbiddenError();
  return {
    userId: req.user.sub,
    name: text(supplied["name"], req.user.email),
    workspaceId: text(supplied["workspaceId"], "heritia-platform"),
    workspaceName: text(
      supplied["workspaceName"],
      "Administration HERITIA",
    ),
    workspaceType: text(supplied["workspaceType"], "HERITIA"),
  };
}

function sourceType(workspaceType: string): string {
  if (workspaceType === "HERITIA") return "HERITIA";
  if (workspaceType === "EXPERT") return "EXPERT";
  if (workspaceType === "COMMUNITY") return "COMMUNITY";
  return "INSTITUTION";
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

async function createContribution(req: Request): Promise<JsonObject> {
  const actor = actorFrom(req);
  const input = asObject(req.body?.data);
  const now = new Date().toISOString();
  const item = await createRecord({
    domain: "contributions",
    workspaceId: actor.workspaceId,
    ownerUserId: actor.userId,
    status: "DRAFT",
    data: {
      ...input,
      contributorId: actor.userId,
      contributorName: actor.name,
      institution: actor.workspaceName,
      workspaceId: actor.workspaceId,
      workspaceName: actor.workspaceName,
      status: "DRAFT",
      priority: "NORMAL",
      provenance: {
        sourceType: sourceType(actor.workspaceType),
        sourceId: actor.workspaceId,
        sourceName: actor.workspaceName,
        authorId: actor.userId,
        authorName: actor.name,
        workspaceId: actor.workspaceId,
        workspaceName: actor.workspaceName,
        createdById: actor.userId,
        createdByName: actor.name,
      },
      history: [{
        id: crypto.randomUUID(),
        action: "Création",
        actor: actor.name,
        actorId: actor.userId,
        workspaceId: actor.workspaceId,
        timestamp: now,
      }],
      createdAt: now,
    },
  });
  await recordActivity(
    actor,
    "Création",
    "contribution",
    text(item["id"]),
    text(item["title"], "Contribution"),
  );
  return item;
}

async function createExpedition(req: Request): Promise<JsonObject> {
  const actor = actorFrom(req);
  const input = asObject(req.body?.data);
  const now = new Date().toISOString();
  const item = await createRecord({
    domain: "expeditions",
    workspaceId: actor.workspaceId,
    ownerUserId: actor.userId,
    status: "DRAFT",
    data: {
      ...input,
      organizer: actor.workspaceName,
      lifecycle: "UPCOMING",
      participants: [],
      status: "DRAFT",
      provenance: {
        sourceType: sourceType(actor.workspaceType),
        sourceId: actor.workspaceId,
        sourceName: actor.workspaceName,
        authorId: actor.userId,
        authorName: actor.name,
        workspaceId: actor.workspaceId,
        workspaceName: actor.workspaceName,
        createdById: actor.userId,
        createdByName: actor.name,
      },
      createdAt: now,
    },
  });
  await recordActivity(
    actor,
    "Création",
    "expedition",
    text(item["id"]),
    text(item["title"], "Expédition"),
  );
  return item;
}

async function transitionRecord(
  req: Request,
  domain: "contributions" | "expeditions",
  status: string,
): Promise<JsonObject> {
  const actor = actorFrom(req);
  const now = new Date().toISOString();
  const id = text(req.params["id"]);
  const comment = text(req.body?.comment);
  const item = await updateRecord(domain, id, (current) => {
    const previousStatus = text(current["status"], "DRAFT");
    const provenance = asObject(current["provenance"]);
    const history = Array.isArray(current["history"])
      ? current["history"]
      : [];
    const next: JsonObject = {
      ...current,
      status,
      ...(domain === "contributions"
        ? {
            history: [...history, {
              id: crypto.randomUUID(),
              action: status,
              actor: actor.name,
              actorId: actor.userId,
              workspaceId: actor.workspaceId,
              timestamp: now,
              ...(comment ? { comment } : {}),
            }],
          }
        : {}),
    };
    if (status === "SUBMITTED") {
      next["submittedAt"] = now;
      next["provenance"] = {
        ...provenance,
        submittedById: actor.userId,
        submittedByName: actor.name,
        submittedAt: now,
      };
    }
    if (status === "APPROVED" && domain === "contributions") {
      next["centralValidation"] = {
        validatedById: actor.userId,
        validatedByName: actor.name,
        validatedAt: now,
      };
    }
    if (status === "PUBLISHED") {
      const validation = asObject(next["centralValidation"]);
      next["officialPublication"] = {
        publisherId: "heritia",
        publisherName: "HERITIA",
        validatedById: text(validation["validatedById"], actor.userId),
        validatedByName: text(validation["validatedByName"], actor.name),
        validatedAt: text(validation["validatedAt"], now),
        publishedById: actor.userId,
        publishedByName: actor.name,
        publishedAt: now,
        visibleOnWeb: true,
      };
    }
    if (status === "ARCHIVED") next["archivedFromStatus"] = previousStatus;
    return next;
  }, status);
  await recordActivity(
    actor,
    status,
    domain === "contributions" ? "contribution" : "expedition",
    id,
    text(item["title"], domain),
  );
  return item;
}

// L'actualisation temps réel sera sécurisée par cookie HTTP-only dans une étape dédiée.
router.get("/events", (_req, res) => res.status(204).end());
router.use(authenticate, requireRole("ADMIN"));

router.get("/users", asyncRoute(async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { deletedAt: null },
    include: { profile: true, roles: { include: { role: true } } },
    orderBy: { createdAt: "desc" },
  });
  const items = users.map((user) => {
    const roles = user.roles.map(({ role }) => role.name);
    const isAdmin = roles.includes("ADMIN");
    return {
      id: user.id,
      name: user.profile?.displayName ?? user.profile?.username ?? user.email,
      emailPublic: user.email,
      profileType: isAdmin ? "HERITIA_ADMIN" : "EXPERT",
      role: roles.join(", ") || "LEARNER",
      institution: "HERITIA",
      workspaceId: "heritia-platform",
      workspaceName: "Administration HERITIA",
      status: user.status === "SUSPENDED"
        ? "SUSPENDED"
        : user.emailVerified ? "VERIFIED" : "PENDING_VERIFICATION",
      verification: user.emailVerified ? "VERIFIED" : "PENDING",
      joinedAt: user.createdAt.toISOString(),
      lastActiveAt: user.updatedAt.toISOString(),
      publicSummary: user.profile?.bio ?? "",
      privateDocuments: [],
    };
  });
  sendSuccess(res, page(items));
}));

router.get("/settings", asyncRoute(async (req, res) => {
  const userId = text(req.query["userId"]);
  const workspaceId = text(req.query["workspaceId"]);
  if (!userId || !workspaceId) {
    throw new BadRequestError("userId and workspaceId are required");
  }
  if (userId !== req.user?.sub) throw new ForbiddenError();
  sendSuccess(res, await getWorkspaceSettings(userId, workspaceId));
}));

router.put("/settings", asyncRoute(async (req, res) => {
  const userId = text(req.body?.userId);
  const workspaceId = text(req.body?.workspaceId);
  if (!userId || !workspaceId || userId !== req.user?.sub) {
    throw new ForbiddenError();
  }
  const data = asObject(req.body?.data);
  sendSuccess(res, await saveWorkspaceSettings({ userId, workspaceId, data }));
}));

router.get("/institutions", asyncRoute(async (_req, res) => {
  sendSuccess(res, await listRecords("institutions"));
}));

router.patch("/institutions/:id/status", asyncRoute(async (req, res) => {
  const status = text(req.body?.status);
  const actor = actorFrom(req);
  const item = await updateRecord(
    "institutions",
    text(req.params["id"]),
    (current) => ({ ...current, status }),
    status,
  );
  await recordActivity(actor, status, "institution", text(item["id"]), text(item["name"]));
  sendSuccess(res, item);
}));

router.get("/activity", asyncRoute(async (req, res) => {
  const workspaceIds = text(req.query["workspaceIds"])
    .split(",")
    .filter(Boolean);
  const records = await listRecords("activity");
  const items = workspaceIds.length
    ? records.filter((item) => workspaceIds.includes(text(item["workspaceId"])))
    : records;
  sendSuccess(res, page(items));
}));

router.get("/players", asyncRoute(async (req, res) => {
  const workspaceId = text(req.query["workspaceId"]);
  sendSuccess(res, page(await listRecords(
    "players",
    workspaceId ? { workspaceId } : {},
  )));
}));

router.get("/communities", asyncRoute(async (req, res) => {
  const workspaceId = text(req.query["workspaceId"]);
  const records = await listRecords("communities");
  const items = workspaceId
    ? records.filter((item) => text(item["id"]) === workspaceId)
    : records;
  sendSuccess(res, page(items));
}));

router.post("/communities/:id/challenges", asyncRoute(async (req, res) => {
  const actor = actorFrom(req);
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

router.get("/notifications", asyncRoute(async (req, res) => {
  const userId = text(req.query["userId"]);
  const workspaceIds = text(req.query["workspaceIds"])
    .split(",")
    .filter(Boolean);
  const records = await listRecords("notifications");
  const items = records.filter((item) =>
    text(item["targetUserId"]) === userId
    || (text(item["targetUserId"]) === "*"
      && workspaceIds.includes(text(item["workspaceId"])))
  );
  sendSuccess(res, page(items));
}));

router.patch("/notifications/:id", asyncRoute(async (req, res) => {
  const read = Boolean(req.body?.read);
  sendSuccess(res, await updateRecord(
    "notifications",
    text(req.params["id"]),
    (current) => ({ ...current, read }),
  ));
}));

router.post("/notifications/mark-all", asyncRoute(async (req, res) => {
  const userId = text(req.body?.userId);
  const workspaceIds = stringArray(req.body?.workspaceIds);
  const records = await listRecords("notifications");
  const targets = records.filter((item) =>
    text(item["targetUserId"]) === userId
    || (text(item["targetUserId"]) === "*"
      && workspaceIds.includes(text(item["workspaceId"])))
  );
  await Promise.all(targets.map((item) => updateRecord(
    "notifications",
    text(item["id"]),
    (current) => ({ ...current, read: true }),
  )));
  sendSuccess(res, { updated: true });
}));

router.get("/assignments", asyncRoute(async (_req, res) => {
  sendSuccess(res, await listRecords("assignments"));
}));

router.post("/assignments", asyncRoute(async (req, res) => {
  const actor = actorFrom(req);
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

router.patch("/assignments/:id", asyncRoute(async (req, res) => {
  const status = text(req.body?.status);
  sendSuccess(res, await updateRecord(
    "assignments",
    text(req.params["id"]),
    (current) => ({ ...current, status }),
    status,
  ));
}));

router.get("/messages", asyncRoute(async (_req, res) => {
  sendSuccess(res, page(await listRecords("messages")));
}));

router.post("/messages", asyncRoute(async (req, res) => {
  const actor = actorFrom(req);
  const now = new Date().toISOString();
  const item = await createRecord({
    domain: "messages",
    workspaceId: actor.workspaceId,
    ownerUserId: actor.userId,
    data: {
      threadId: text(req.body?.threadId) || crypto.randomUUID(),
      parentMessageId: text(req.body?.parentMessageId) || undefined,
      senderId: actor.userId,
      senderName: actor.name,
      recipientIds: stringArray(req.body?.recipientIds),
      recipientNames: stringArray(req.body?.recipientNames),
      subject: text(req.body?.subject),
      body: text(req.body?.body),
      relatedResource: text(req.body?.relatedResource) || undefined,
      workspaceId: actor.workspaceId,
      workspaceName: actor.workspaceName,
      priority: text(req.body?.priority, "NORMAL"),
      createdAt: now,
      readAtBy: {},
      importantBy: [],
      archivedBy: [],
    },
  });
  await recordActivity(actor, "Envoi", "message", text(item["id"]), text(item["subject"]));
  sendSuccess(res, item, undefined, 201);
}));

for (const action of ["read", "important", "archive"] as const) {
  router.post(`/messages/:id/${action}`, asyncRoute(async (req, res) => {
    const userId = text(req.body?.userId);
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

router.get("/user-update-requests", asyncRoute(async (_req, res) => {
  sendSuccess(res, await listRecords("user-update-requests"));
}));

router.post("/user-update-requests", asyncRoute(async (req, res) => {
  const actor = actorFrom(req);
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

router.post("/user-update-requests/:id/review", asyncRoute(async (req, res) => {
  const actor = actorFrom(req);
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

router.get("/internal-admins", asyncRoute(async (_req, res) => {
  sendSuccess(res, await listRecords("internal-admins"));
}));

router.post("/internal-admins", asyncRoute(async (req, res) => {
  const actor = actorFrom(req);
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

router.patch("/internal-admins/:id/permissions", asyncRoute(async (req, res) => {
  sendSuccess(res, await updateRecord(
    "internal-admins",
    text(req.params["id"]),
    (current) => ({
      ...current,
      permissions: stringArray(req.body?.permissions),
    }),
  ));
}));

router.get("/contributions", asyncRoute(async (req, res) => {
  const workspaceId = text(req.query["workspaceId"]);
  sendSuccess(res, page(await listRecords(
    "contributions",
    workspaceId ? { workspaceId } : {},
  )));
}));

router.get("/contributions/:id", asyncRoute(async (req, res) => {
  sendSuccess(res, await getRecord("contributions", text(req.params["id"])));
}));

router.post("/contributions", asyncRoute(async (req, res) => {
  sendSuccess(res, await createContribution(req), undefined, 201);
}));

router.patch("/contributions/:id", asyncRoute(async (req, res) => {
  const actor = actorFrom(req);
  const input = asObject(req.body?.data);
  const id = text(req.params["id"]);
  const item = await updateRecord(
    "contributions",
    id,
    (current) => ({ ...current, ...input }),
  );
  await recordActivity(actor, "Modification", "contribution", id, text(item["title"]));
  sendSuccess(res, item);
}));

const contributionTransitions: Readonly<Record<string, string>> = {
  "submit": "SUBMITTED",
  "start-review": "UNDER_REVIEW",
  "request-revision": "REVISION_REQUIRED",
  "approve": "APPROVED",
  "publish": "PUBLISHED",
  "reject": "REJECTED",
  "archive": "ARCHIVED",
};

for (const [path, status] of Object.entries(contributionTransitions)) {
  router.post(`/contributions/:id/${path}`, asyncRoute(async (req, res) => {
    sendSuccess(res, await transitionRecord(req, "contributions", status));
  }));
}

router.post("/contributions/:id/restore", asyncRoute(async (req, res) => {
  const current = await getRecord("contributions", text(req.params["id"]));
  const status = text(current["archivedFromStatus"], "DRAFT");
  sendSuccess(res, await transitionRecord(req, "contributions", status));
}));

router.get("/expeditions", asyncRoute(async (req, res) => {
  const workspaceId = text(req.query["workspaceId"]);
  sendSuccess(res, page(await listRecords(
    "expeditions",
    workspaceId ? { workspaceId } : {},
  )));
}));

router.get("/expeditions/:id", asyncRoute(async (req, res) => {
  sendSuccess(res, await getRecord("expeditions", text(req.params["id"])));
}));

router.post("/expeditions", asyncRoute(async (req, res) => {
  sendSuccess(res, await createExpedition(req), undefined, 201);
}));

router.patch("/expeditions/:id", asyncRoute(async (req, res) => {
  const actor = actorFrom(req);
  const input = asObject(req.body?.data);
  const id = text(req.params["id"]);
  const item = await updateRecord(
    "expeditions",
    id,
    (current) => ({ ...current, ...input }),
  );
  await recordActivity(actor, "Modification", "expedition", id, text(item["title"]));
  sendSuccess(res, item);
}));

for (const [path, status] of Object.entries(contributionTransitions)) {
  router.post(`/expeditions/:id/${path}`, asyncRoute(async (req, res) => {
    sendSuccess(res, await transitionRecord(req, "expeditions", status));
  }));
}

const genericDomains = new Set([
  "verification",
  "articles",
  "museum",
  "parks",
  "explorer",
  "chronology",
  "moderation",
]);

router.get("/:domain", asyncRoute(async (req, res) => {
  const domain = text(req.params["domain"]);
  if (!genericDomains.has(domain)) throw new BadRequestError("Unknown domain");
  sendSuccess(res, page(await listRecords(domain)));
}));

router.post("/:domain", asyncRoute(async (req, res) => {
  const domain = text(req.params["domain"]);
  if (!genericDomains.has(domain)) throw new BadRequestError("Unknown domain");
  const actor = actorFrom(req);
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
  const status = text(req.body?.status);
  const actor = actorFrom(req);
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
