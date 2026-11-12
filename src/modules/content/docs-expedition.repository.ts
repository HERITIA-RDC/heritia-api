import crypto from "node:crypto";
import type { QueryResultRow } from "pg";
import {
  queryDocs,
  type DocsTransaction,
  withDocsTransaction,
} from "../../lib/docs-database.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors.js";
import type { ExpeditionDraft } from "./content.schema.js";
import {
  contributionStatusByDocs,
  docsStatusByContribution,
  transitionFor,
  type ContributionAction,
  type ContributionStatus,
} from "./content-workflow.js";
import type { ContentActor } from "./docs-content.repository.js";

type JsonObject = Record<string, unknown>;

interface ExpeditionRow extends QueryResultRow {
  item_id: string;
  external_id: string;
  title: string;
  latest_version: number;
  item_created_at: Date;
  item_updated_at: Date;
  revision_id: string;
  workflow_status: string;
  payload: unknown;
  submitted_at: Date | null;
  approved_at: Date | null;
  published_at: Date | null;
}

const selectExpedition = `
  SELECT i.id AS item_id, i."externalId" AS external_id, i.title,
    i."latestVersion" AS latest_version, i."createdAt" AS item_created_at,
    i."updatedAt" AS item_updated_at, r.id AS revision_id,
    r.status::text AS workflow_status, r.payload,
    r."submittedAt" AS submitted_at, r."approvedAt" AS approved_at,
    p."publishedAt" AS published_at
  FROM "EditorialItem" i
  JOIN "ContentRevision" r ON r."itemId" = i.id AND r.version = i."latestVersion"
  LEFT JOIN "PublicationTarget" p ON p."itemId" = i.id AND p.channel = 'WEB'
`;

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : {};
}

function hash(payload: JsonObject): string {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function dateValue(value: Date | string | null | undefined): string | undefined {
  if (!value) return undefined;
  return value instanceof Date ? value.toISOString() : value;
}

function fromRow(row: ExpeditionRow, publicView = false): JsonObject {
  const payload = asObject(row.payload);
  const status = contributionStatusByDocs[row.workflow_status] ?? "DRAFT";
  const item: JsonObject = {
    ...payload,
    id: row.external_id,
    title: row.title,
    status,
    version: row.latest_version,
    createdAt: payload["createdAt"] ?? row.item_created_at.toISOString(),
    updatedAt: row.item_updated_at.toISOString(),
    ...(dateValue(row.published_at)
      ? {
          officialPublication: {
            ...asObject(payload["officialPublication"]),
            publishedAt: dateValue(row.published_at),
            visibleOnWeb: true,
          },
        }
      : {}),
  };
  if (publicView) {
    delete item["history"];
    delete item["participants"];
  }
  return item;
}

async function identity(client: DocsTransaction, actor: ContentActor): Promise<string> {
  const result = await client.query<{ id: string }>(`
    INSERT INTO "AdminIdentity"
      (id, "externalSubject", "displayName", roles, active, "createdAt", "updatedAt")
    VALUES ($1, $2, $3, $4::text[], true, NOW(), NOW())
    ON CONFLICT ("externalSubject") DO UPDATE SET
      "displayName" = EXCLUDED."displayName", roles = EXCLUDED.roles,
      active = true, "updatedAt" = NOW()
    RETURNING id
  `, [crypto.randomUUID(), actor.userId, actor.name, [...actor.roles]]);
  return result.rows[0]!.id;
}

async function audit(
  client: DocsTransaction,
  actorId: string,
  action: string,
  id: string,
  metadata: JsonObject,
): Promise<void> {
  await client.query(`
    INSERT INTO "AdminAuditEvent"
      (id, "actorId", action, "entityType", "entityId", metadata, "createdAt")
    VALUES ($1, $2, $3::"AuditAction", 'EXPEDITION', $4, $5::jsonb, NOW())
  `, [crypto.randomUUID(), actorId, action, id, JSON.stringify(metadata)]);
}

async function revision(
  client: DocsTransaction,
  input: {
    itemId: string;
    externalId: string;
    version: number;
    status: ContributionStatus;
    payload: JsonObject;
    actorId: string;
    submittedAt?: string;
    approvedAt?: string;
  },
): Promise<string> {
  const id = crypto.randomUUID();
  await client.query(`
    INSERT INTO "ContentRevision"
      (id, "externalId", "itemId", version, origin, status, "schemaVersion",
       payload, checksum, "createdById", "createdAt", "submittedAt", "approvedAt")
    VALUES ($1, $2, $3, $4, 'ADMIN_EDITOR', $5::"WorkflowStatus",
      'heritia-admin.expedition.v1', $6::jsonb, $7, $8, NOW(), $9::timestamptz, $10::timestamptz)
  `, [
    id, input.externalId, input.itemId, input.version,
    docsStatusByContribution[input.status], JSON.stringify(input.payload),
    hash(input.payload), input.actorId, input.submittedAt ?? null,
    input.approvedAt ?? null,
  ]);
  return id;
}

async function load(
  client: DocsTransaction,
  id: string,
  lock = false,
): Promise<ExpeditionRow> {
  const result = await client.query<ExpeditionRow>(`
    ${selectExpedition}
    WHERE i."externalId" = $1 AND r.payload->>'resourceKind' = 'EXPEDITION'
    ${lock ? "FOR UPDATE OF i" : ""}
  `, [id]);
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Expédition");
  return row;
}

function checkVersion(row: ExpeditionRow, expected?: number): void {
  if (expected !== undefined && row.latest_version !== expected) {
    throw new ConflictError(
      "L’expédition a changé depuis votre dernière lecture.",
      "VERSION_CONFLICT",
    );
  }
}

function event(action: string, actor: ContentActor, comment?: string): JsonObject {
  return {
    id: crypto.randomUUID(), action, actor: actor.name, actorId: actor.userId,
    workspaceId: actor.workspaceId, timestamp: new Date().toISOString(),
    ...(comment ? { comment } : {}),
  };
}

function addHistory(payload: JsonObject, value: JsonObject): JsonObject[] {
  return [...(Array.isArray(payload["history"]) ? payload["history"] : []), value] as JsonObject[];
}

async function publish(
  client: DocsTransaction,
  itemId: string,
  revisionId: string,
  actorId: string,
): Promise<void> {
  await client.query(`
    INSERT INTO "PublicationTarget"
      ("itemId", channel, "revisionId", "publishedById", "publishedAt")
    VALUES ($1, 'WEB', $2, $3, NOW())
    ON CONFLICT ("itemId", channel) DO UPDATE SET
      "revisionId" = EXCLUDED."revisionId",
      "publishedById" = EXCLUDED."publishedById",
      "publishedAt" = NOW(), "scheduledFor" = NULL
  `, [itemId, revisionId, actorId]);
}

export async function createExpedition(
  draft: ExpeditionDraft,
  actor: ContentActor,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const actorId = await identity(client, actor);
    const externalId = `expedition-${crypto.randomUUID()}`;
    const itemId = crypto.randomUUID();
    const now = new Date().toISOString();
    const payload: JsonObject = {
      ...draft,
      resourceKind: "EXPEDITION",
      organizer: actor.workspaceName,
      lifecycle: "UPCOMING",
      participants: [],
      status: "DRAFT",
      provenance: {
        sourceType: "HERITIA", sourceId: actor.workspaceId,
        sourceName: actor.workspaceName, authorId: actor.userId,
        authorName: actor.name, workspaceId: actor.workspaceId,
        workspaceName: actor.workspaceName, createdById: actor.userId,
        createdByName: actor.name,
      },
      history: [event("Création", actor)],
      createdAt: now,
    };
    await client.query(`
      INSERT INTO "EditorialItem"
        (id, "externalId", "contentType", "targetExternalId", title, locale,
         "latestVersion", "createdAt", "updatedAt")
      VALUES ($1, $2, 'EXPERIENCE', $2, $3, 'fr-CD', 1, NOW(), NOW())
    `, [itemId, externalId, draft.title]);
    await revision(client, {
      itemId, externalId: `${externalId}:v1`, version: 1,
      status: "DRAFT", payload, actorId,
    });
    await audit(client, actorId, "CREATE", externalId, { workspaceId: actor.workspaceId });
    return fromRow(await load(client, externalId));
  });
}

export async function listExpeditions(workspaceId?: string): Promise<JsonObject[]> {
  const result = await queryDocs<ExpeditionRow>(`
    ${selectExpedition}
    WHERE r.payload->>'resourceKind' = 'EXPEDITION'
    ORDER BY i."updatedAt" DESC
  `);
  return result.rows.map((row) => fromRow(row)).filter((item) => {
    const provenance = asObject(item["provenance"]);
    return !workspaceId || provenance["workspaceId"] === workspaceId;
  });
}

export async function getExpedition(id: string): Promise<JsonObject> {
  const result = await queryDocs<ExpeditionRow>(`
    ${selectExpedition}
    WHERE i."externalId" = $1 AND r.payload->>'resourceKind' = 'EXPEDITION'
  `, [id]);
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Expédition");
  return fromRow(row);
}

export async function updateExpedition(
  id: string,
  draft: ExpeditionDraft,
  actor: ContentActor,
  expectedVersion?: number,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const row = await load(client, id, true);
    checkVersion(row, expectedVersion);
    const current = contributionStatusByDocs[row.workflow_status] ?? "DRAFT";
    if (!["DRAFT", "REVISION_REQUIRED"].includes(current)) {
      throw new BadRequestError(`Modification impossible au statut ${current}.`, "CONTENT_NOT_EDITABLE");
    }
    const actorId = await identity(client, actor);
    const old = asObject(row.payload);
    const version = row.latest_version + 1;
    const payload: JsonObject = {
      ...old, ...draft, status: "DRAFT",
      history: addHistory(old, event("Modification", actor)),
    };
    await revision(client, {
      itemId: row.item_id, externalId: `${id}:v${version}`,
      version, status: "DRAFT", payload, actorId,
    });
    await client.query(`UPDATE "EditorialItem" SET title=$2, "latestVersion"=$3, "updatedAt"=NOW() WHERE id=$1`, [row.item_id, draft.title, version]);
    await audit(client, actorId, "UPDATE", id, { version });
    return fromRow(await load(client, id));
  });
}

export async function transitionExpedition(
  id: string,
  action: ContributionAction,
  actor: ContentActor,
  comment?: string,
  expectedVersion?: number,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const row = await load(client, id, true);
    checkVersion(row, expectedVersion);
    const current = contributionStatusByDocs[row.workflow_status] ?? "DRAFT";
    const transition = transitionFor(action, current);
    const actorId = await identity(client, actor);
    const old = asObject(row.payload);
    const version = row.latest_version + 1;
    const now = new Date().toISOString();
    const payload: JsonObject = {
      ...old, status: transition.to,
      history: addHistory(old, event(transition.to, actor, comment)),
    };
    let submittedAt = dateValue(row.submitted_at);
    let approvedAt = dateValue(row.approved_at);
    if (transition.to === "SUBMITTED") submittedAt = now;
    if (transition.to === "APPROVED" && action === "approve") approvedAt = now;
    if (transition.to === "PUBLISHED") {
      payload["officialPublication"] = {
        publisherId: "heritia", publisherName: "HERITIA",
        validatedById: actor.userId, validatedByName: actor.name,
        validatedAt: approvedAt ?? now, publishedById: actor.userId,
        publishedByName: actor.name, publishedAt: now, visibleOnWeb: true,
      };
    }
    if (action === "unpublish") delete payload["officialPublication"];
    if (transition.to === "ARCHIVED") payload["archivedFromStatus"] = current;
    const revisionId = await revision(client, {
      itemId: row.item_id, externalId: `${id}:v${version}`, version,
      status: transition.to, payload, actorId, submittedAt, approvedAt,
    });
    await client.query(`UPDATE "EditorialItem" SET "latestVersion"=$2, "updatedAt"=NOW() WHERE id=$1`, [row.item_id, version]);
    if (transition.to === "PUBLISHED") await publish(client, row.item_id, revisionId, actorId);
    if (action === "unpublish" || transition.to === "ARCHIVED") {
      await client.query(`DELETE FROM "PublicationTarget" WHERE "itemId"=$1 AND channel='WEB'`, [row.item_id]);
    }
    if (["approve", "request-revision", "reject"].includes(action)) {
      const decision = action === "approve" ? "APPROVE" : action === "request-revision" ? "REQUEST_CHANGES" : "REJECT";
      await client.query(`
        INSERT INTO "EditorialReview" (id, "revisionId", "reviewerId", decision, comment, "createdAt")
        VALUES ($1,$2,$3,$4::"ReviewDecision",$5,NOW())
      `, [crypto.randomUUID(), revisionId, actorId, decision, comment ?? null]);
    }
    await audit(client, actorId, transition.auditAction, id, { from: current, to: transition.to, version });
    return fromRow(await load(client, id));
  });
}

export async function listPublishedExpeditions(): Promise<JsonObject[]> {
  const result = await queryDocs<ExpeditionRow>(`
    ${selectExpedition}
    WHERE r.payload->>'resourceKind' = 'EXPEDITION'
      AND r.status='PUBLISHED' AND p.channel='WEB'
    ORDER BY p."publishedAt" DESC
  `);
  return result.rows.map((row) => fromRow(row, true));
}

export async function getPublishedExpedition(id: string): Promise<JsonObject> {
  const result = await queryDocs<ExpeditionRow>(`
    ${selectExpedition}
    WHERE i."externalId"=$1 AND r.payload->>'resourceKind'='EXPEDITION'
      AND r.status='PUBLISHED' AND p.channel='WEB'
  `, [id]);
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Expédition publiée");
  return fromRow(row, true);
}
