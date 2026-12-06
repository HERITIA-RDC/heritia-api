import crypto from "node:crypto";
import type { QueryResultRow } from "pg";
import {
  queryDocs,
  type DocsTransaction,
  withDocsTransaction,
} from "../../lib/docs-database.js";
import { BadRequestError, NotFoundError } from "../../utils/errors.js";
import type { ContentActor } from "./docs-content.repository.js";

export const publishedResourceDomains = [
  "articles",
  "museum",
  "parks",
  "explorer",
  "chronology",
] as const;

export type PublishedResourceDomain = typeof publishedResourceDomains[number];
export type ResourceStatus = "draft" | "submitted" | "under_review" | "approved" | "published" | "archived";
type JsonObject = Record<string, unknown>;

interface ResourceRow extends QueryResultRow {
  item_id: string;
  external_id: string;
  title: string;
  latest_version: number;
  item_created_at: Date;
  item_updated_at: Date;
  revision_id: string;
  workflow_status: string;
  payload: unknown;
  published_at: Date | null;
}

const selectResource = `
  SELECT i.id AS item_id, i."externalId" AS external_id, i.title,
    i."latestVersion" AS latest_version, i."createdAt" AS item_created_at,
    i."updatedAt" AS item_updated_at, r.id AS revision_id,
    r.status::text AS workflow_status, r.payload,
    p."publishedAt" AS published_at
  FROM "EditorialItem" i
  JOIN "ContentRevision" r ON r."itemId"=i.id AND r.version=i."latestVersion"
  LEFT JOIN "PublicationTarget" p ON p."itemId"=i.id AND p.channel='WEB'
`;

const docsStatus: Readonly<Record<ResourceStatus, string>> = {
  draft: "DRAFT",
  submitted: "SUBMITTED",
  under_review: "IN_REVIEW",
  approved: "APPROVED",
  published: "PUBLISHED",
  archived: "ARCHIVED",
};

const statusFromDocs: Readonly<Record<string, ResourceStatus>> = {
  DRAFT: "draft",
  SUBMITTED: "submitted",
  IN_REVIEW: "under_review",
  APPROVED: "approved",
  PUBLISHED: "published",
  ARCHIVED: "archived",
};

const nextStatuses: Readonly<Record<ResourceStatus, readonly ResourceStatus[]>> = {
  draft: ["submitted", "archived"],
  submitted: ["under_review", "archived"],
  under_review: ["approved", "archived"],
  approved: ["published", "archived"],
  published: ["archived"],
  archived: [],
};

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : {};
}

function checksum(payload: JsonObject): string {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function fromRow(row: ResourceRow, publicView = false): JsonObject {
  const payload = asObject(row.payload);
  const item: JsonObject = {
    ...payload,
    id: row.external_id,
    title: row.title,
    status: statusFromDocs[row.workflow_status] ?? "draft",
    version: row.latest_version,
    createdAt: payload["createdAt"] ?? row.item_created_at.toISOString(),
    updatedAt: row.item_updated_at.toISOString(),
    ...(row.published_at ? { publishedAt: row.published_at.toISOString() } : {}),
  };
  if (publicView) {
    delete item["history"];
    delete item["ownerUserId"];
    delete item["workspaceId"];
  }
  return item;
}

async function ensureIdentity(client: DocsTransaction, actor: ContentActor): Promise<string> {
  const result = await client.query<{ id: string }>(`
    INSERT INTO "AdminIdentity"
      (id,"externalSubject","displayName",roles,active,"createdAt","updatedAt")
    VALUES ($1,$2,$3,$4::text[],true,NOW(),NOW())
    ON CONFLICT ("externalSubject") DO UPDATE SET
      "displayName"=EXCLUDED."displayName", roles=EXCLUDED.roles,
      active=true, "updatedAt"=NOW()
    RETURNING id
  `, [crypto.randomUUID(), actor.userId, actor.name, [...actor.roles]]);
  return result.rows[0]!.id;
}

async function load(client: DocsTransaction, id: string, lock = false): Promise<ResourceRow> {
  const result = await client.query<ResourceRow>(`
    ${selectResource}
    WHERE i."externalId"=$1 AND r.payload->>'resourceKind'='ADMIN_RESOURCE'
    ${lock ? "FOR UPDATE OF i" : ""}
  `, [id]);
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Ressource");
  return row;
}

async function addAudit(
  client: DocsTransaction,
  actorId: string,
  action: string,
  id: string,
  metadata: JsonObject,
): Promise<void> {
  await client.query(`
    INSERT INTO "AdminAuditEvent"
      (id,"actorId",action,"entityType","entityId",metadata,"createdAt")
    VALUES ($1,$2,$3::"AuditAction",'ADMIN_RESOURCE',$4,$5::jsonb,NOW())
  `, [crypto.randomUUID(), actorId, action, id, JSON.stringify(metadata)]);
}

function auditAction(status: ResourceStatus): string {
  return ({
    draft: "UPDATE",
    submitted: "SUBMIT",
    under_review: "START_REVIEW",
    approved: "APPROVE",
    published: "PUBLISH",
    archived: "ARCHIVE",
  } satisfies Record<ResourceStatus, string>)[status];
}

export async function createPublishedResource(
  domain: PublishedResourceDomain,
  input: JsonObject & { title: string; category: string; detail: string },
  actor: ContentActor,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const actorId = await ensureIdentity(client, actor);
    const itemId = crypto.randomUUID();
    const externalId = `${domain}-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const payload: JsonObject = {
      ...input,
      resourceKind: "ADMIN_RESOURCE",
      domain,
      subtitle: actor.workspaceName,
      owner: actor.name,
      ownerUserId: actor.userId,
      workspaceId: actor.workspaceId,
      status: "draft",
      history: [{ id: crypto.randomUUID(), action: "CREATE", actor: actor.name, timestamp: now }],
      createdAt: now,
    };
    await client.query(`
      INSERT INTO "EditorialItem"
        (id,"externalId","contentType","targetExternalId",title,locale,"latestVersion","createdAt","updatedAt")
      VALUES ($1,$2,'KNOWLEDGE_NODE',$2,$3,'fr-CD',1,NOW(),NOW())
    `, [itemId, externalId, input.title]);
    const revisionId = crypto.randomUUID();
    await client.query(`
      INSERT INTO "ContentRevision"
        (id,"externalId","itemId",version,origin,status,"schemaVersion",payload,checksum,"createdById","createdAt")
      VALUES ($1,$2,$3,1,'ADMIN_EDITOR','DRAFT','heritia-admin.resource.v1',$4::jsonb,$5,$6,NOW())
    `, [revisionId, `${externalId}:v1`, itemId, JSON.stringify(payload), checksum(payload), actorId]);
    await addAudit(client, actorId, "CREATE", externalId, { domain });
    return fromRow(await load(client, externalId));
  });
}

export async function listPublishedResourcesAdmin(
  domain: PublishedResourceDomain,
  workspaceId?: string,
): Promise<JsonObject[]> {
  const result = await queryDocs<ResourceRow>(`
    ${selectResource}
    WHERE r.payload->>'resourceKind'='ADMIN_RESOURCE' AND r.payload->>'domain'=$1
      ${workspaceId ? "AND r.payload->>'workspaceId'=$2" : ""}
    ORDER BY i."updatedAt" DESC
  `, workspaceId ? [domain, workspaceId] : [domain]);
  return result.rows.map((row) => fromRow(row));
}

export async function updatePublishedResourceStatus(
  domain: PublishedResourceDomain,
  id: string,
  targetStatus: ResourceStatus,
  actor: ContentActor,
  workspaceId?: string,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const row = await load(client, id, true);
    const old = asObject(row.payload);
    if (old["domain"] !== domain) throw new NotFoundError("Ressource");
    if (workspaceId && old["workspaceId"] !== workspaceId) {
      throw new NotFoundError("Ressource");
    }
    const current = statusFromDocs[row.workflow_status] ?? "draft";
    if (!nextStatuses[current].includes(targetStatus)) {
      throw new BadRequestError(
        `Transition impossible de ${current} vers ${targetStatus}.`,
        "INVALID_STATUS_TRANSITION",
      );
    }
    const actorId = await ensureIdentity(client, actor);
    const version = row.latest_version + 1;
    const now = new Date().toISOString();
    const payload: JsonObject = {
      ...old,
      status: targetStatus,
      history: [
        ...(Array.isArray(old["history"]) ? old["history"] : []),
        { id: crypto.randomUUID(), action: targetStatus, actor: actor.name, timestamp: now },
      ],
      ...(targetStatus === "archived" ? { archivedFromStatus: current } : {}),
    };
    const revisionId = crypto.randomUUID();
    await client.query(`
      INSERT INTO "ContentRevision"
        (id,"externalId","itemId",version,origin,status,"schemaVersion",payload,checksum,
         "createdById","createdAt","submittedAt","approvedAt")
      VALUES ($1,$2,$3,$4,'ADMIN_EDITOR',$5::"WorkflowStatus",'heritia-admin.resource.v1',
        $6::jsonb,$7,$8,NOW(),$9::timestamptz,$10::timestamptz)
    `, [
      revisionId, `${id}:v${version}`, row.item_id, version, docsStatus[targetStatus],
      JSON.stringify(payload), checksum(payload), actorId,
      targetStatus === "submitted" ? now : null,
      targetStatus === "approved" ? now : null,
    ]);
    await client.query(`UPDATE "EditorialItem" SET "latestVersion"=$2,"updatedAt"=NOW() WHERE id=$1`, [row.item_id, version]);
    if (targetStatus === "published") {
      await client.query(`
        INSERT INTO "PublicationTarget" ("itemId",channel,"revisionId","publishedById","publishedAt")
        VALUES ($1,'WEB',$2,$3,NOW())
        ON CONFLICT ("itemId",channel) DO UPDATE SET
          "revisionId"=EXCLUDED."revisionId","publishedById"=EXCLUDED."publishedById","publishedAt"=NOW()
      `, [row.item_id, revisionId, actorId]);
    }
    if (targetStatus === "archived") {
      await client.query(`DELETE FROM "PublicationTarget" WHERE "itemId"=$1 AND channel='WEB'`, [row.item_id]);
    }
    if (targetStatus === "approved") {
      await client.query(`
        INSERT INTO "EditorialReview" (id,"revisionId","reviewerId",decision,"createdAt")
        VALUES ($1,$2,$3,'APPROVE',NOW())
      `, [crypto.randomUUID(), revisionId, actorId]);
    }
    await addAudit(client, actorId, auditAction(targetStatus), id, { domain, from: current, to: targetStatus, version });
    return fromRow(await load(client, id));
  });
}

export async function listResourcesPublic(domain: PublishedResourceDomain): Promise<JsonObject[]> {
  const result = await queryDocs<ResourceRow>(`
    ${selectResource}
    WHERE r.payload->>'resourceKind'='ADMIN_RESOURCE'
      AND r.payload->>'domain'=$1 AND r.status='PUBLISHED' AND p.channel='WEB'
    ORDER BY p."publishedAt" DESC
  `, [domain]);
  return result.rows.map((row) => fromRow(row, true));
}
