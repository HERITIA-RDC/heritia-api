import crypto from "node:crypto";
import type { QueryResultRow } from "pg";
import {
  queryDocs,
  type DocsTransaction,
  withDocsTransaction,
} from "../../lib/docs-database.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../utils/errors.js";
import type { ContributionDraft } from "./content.schema.js";
import {
  contributionStatusByDocs,
  docsStatusByContribution,
  transitionFor,
  type ContributionAction,
  type ContributionStatus,
} from "./content-workflow.js";
import type { WorkspaceType } from "../admin-access/admin-access.catalog.js";

export type ContentActor = {
  userId: string;
  name: string;
  email: string;
  roles: readonly string[];
  workspaceId: string;
  workspaceName: string;
  workspaceType: WorkspaceType;
};

type JsonObject = Record<string, unknown>;

interface ContributionRow extends QueryResultRow {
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
  revision_created_at: Date;
  published_at: Date | null;
}

const contributionSelect = `
  SELECT
    i.id AS item_id,
    i."externalId" AS external_id,
    i.title,
    i."latestVersion" AS latest_version,
    i."createdAt" AS item_created_at,
    i."updatedAt" AS item_updated_at,
    r.id AS revision_id,
    r.status::text AS workflow_status,
    r.payload,
    r."submittedAt" AS submitted_at,
    r."approvedAt" AS approved_at,
    r."createdAt" AS revision_created_at,
    p."publishedAt" AS published_at
  FROM "EditorialItem" i
  JOIN "ContentRevision" r
    ON r."itemId" = i.id AND r.version = i."latestVersion"
  LEFT JOIN "PublicationTarget" p
    ON p."itemId" = i.id AND p.channel = 'WEB'
`;

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : {};
}

function checksum(payload: JsonObject): string {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function iso(value: Date | string | null | undefined): string | undefined {
  if (!value) return undefined;
  return value instanceof Date ? value.toISOString() : value;
}

function contributionFromRow(row: ContributionRow): JsonObject {
  const payload = asObject(row.payload);
  const status = contributionStatusByDocs[row.workflow_status] ?? "DRAFT";
  const publishedAt = iso(row.published_at);
  const officialPublication = asObject(payload["officialPublication"]);
  return {
    ...payload,
    id: row.external_id,
    title: row.title,
    status,
    version: row.latest_version,
    createdAt: payload["createdAt"] ?? row.item_created_at.toISOString(),
    updatedAt: row.item_updated_at.toISOString(),
    ...(iso(row.submitted_at) ? { submittedAt: iso(row.submitted_at) } : {}),
    ...(publishedAt
      ? {
          officialPublication: {
            ...officialPublication,
            publishedAt,
            visibleOnWeb: true,
          },
        }
      : {}),
  };
}

function publicContribution(row: ContributionRow): JsonObject {
  const contribution = contributionFromRow(row);
  delete contribution["internalNotes"];
  delete contribution["history"];
  delete contribution["reviewer"];
  delete contribution["priority"];
  return contribution;
}

async function ensureIdentity(
  client: DocsTransaction,
  actor: ContentActor,
): Promise<string> {
  const result = await client.query<{ id: string }>(`
    INSERT INTO "AdminIdentity"
      (id, "externalSubject", "displayName", roles, active, "createdAt", "updatedAt")
    VALUES ($1, $2, $3, $4::text[], true, NOW(), NOW())
    ON CONFLICT ("externalSubject") DO UPDATE SET
      "displayName" = EXCLUDED."displayName",
      roles = EXCLUDED.roles,
      active = true,
      "updatedAt" = NOW()
    RETURNING id
  `, [crypto.randomUUID(), actor.userId, actor.name, [...actor.roles]]);
  return result.rows[0]!.id;
}

async function insertAudit(
  client: DocsTransaction,
  actorId: string,
  action: string,
  entityId: string,
  metadata: JsonObject,
): Promise<void> {
  await client.query(`
    INSERT INTO "AdminAuditEvent"
      (id, "actorId", action, "entityType", "entityId", metadata, "createdAt")
    VALUES ($1, $2, $3::"AuditAction", 'CONTRIBUTION', $4, $5::jsonb, NOW())
  `, [crypto.randomUUID(), actorId, action, entityId, JSON.stringify(metadata)]);
}

async function insertRevision(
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
    sourceRevision?: string;
  },
): Promise<string> {
  const revisionId = crypto.randomUUID();
  await client.query(`
    INSERT INTO "ContentRevision"
      (id, "externalId", "itemId", version, origin, status, "schemaVersion",
       payload, checksum, "sourceRevision", "createdById", "createdAt", "submittedAt", "approvedAt")
    VALUES
      ($1, $2, $3, $4, 'ADMIN_EDITOR', $5::"WorkflowStatus", 'heritia-admin.contribution.v1',
       $6::jsonb, $7, $8, $9, NOW(), $10::timestamptz, $11::timestamptz)
  `, [
    revisionId,
    input.externalId,
    input.itemId,
    input.version,
    docsStatusByContribution[input.status],
    JSON.stringify(input.payload),
    checksum(input.payload),
    input.sourceRevision ?? null,
    input.actorId,
    input.submittedAt ?? null,
    input.approvedAt ?? null,
  ]);
  return revisionId;
}

async function loadContribution(
  client: DocsTransaction,
  externalId: string,
  lock = false,
): Promise<ContributionRow> {
  const result = await client.query<ContributionRow>(`
    ${contributionSelect}
    WHERE i."externalId" = $1
      AND r.payload->>'resourceKind' = 'CONTRIBUTION'
    ${lock ? "FOR UPDATE OF i" : ""}
  `, [externalId]);
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Contribution");
  return row;
}

function assertVersion(row: ContributionRow, expected?: number): void {
  if (expected !== undefined && row.latest_version !== expected) {
    throw new ConflictError(
      "Le contenu a changé depuis votre dernière lecture.",
      "VERSION_CONFLICT",
    );
  }
}

function historyEvent(
  action: string,
  actor: ContentActor,
  comment?: string,
): JsonObject {
  return {
    id: crypto.randomUUID(),
    action,
    actor: actor.name,
    actorId: actor.userId,
    workspaceId: actor.workspaceId,
    timestamp: new Date().toISOString(),
    ...(comment ? { comment } : {}),
  };
}

function withHistory(payload: JsonObject, event: JsonObject): JsonObject[] {
  const history = Array.isArray(payload["history"]) ? payload["history"] : [];
  return [...history, event] as JsonObject[];
}

async function upsertWebPublication(
  client: DocsTransaction,
  row: ContributionRow,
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
      "publishedAt" = NOW(),
      "scheduledFor" = NULL
  `, [row.item_id, revisionId, actorId]);
}

export async function createContribution(
  draft: ContributionDraft,
  actor: ContentActor,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const actorId = await ensureIdentity(client, actor);
    const externalId = `contribution-${crypto.randomUUID()}`;
    const itemId = crypto.randomUUID();
    const now = new Date().toISOString();
    const payload: JsonObject = {
      ...draft,
      resourceKind: "CONTRIBUTION",
      contributorId: actor.userId,
      contributorName: actor.name,
      institution: actor.workspaceName,
      workspaceId: actor.workspaceId,
      workspaceName: actor.workspaceName,
      status: "DRAFT",
      priority: "NORMAL",
      provenance: {
        sourceType: "HERITIA",
        sourceId: actor.workspaceId,
        sourceName: actor.workspaceName,
        authorId: actor.userId,
        authorName: actor.name,
        workspaceId: actor.workspaceId,
        workspaceName: actor.workspaceName,
        createdById: actor.userId,
        createdByName: actor.name,
      },
      history: [historyEvent("Création", actor)],
      createdAt: now,
    };

    await client.query(`
      INSERT INTO "EditorialItem"
        (id, "externalId", "contentType", "targetExternalId", title, locale,
         "latestVersion", "createdAt", "updatedAt")
      VALUES ($1, $2, 'KNOWLEDGE_NODE', $3, $4, $5, 1, NOW(), NOW())
    `, [itemId, externalId, draft.slug, draft.title, draft.language]);

    await insertRevision(client, {
      itemId,
      externalId: `${externalId}:v1`,
      version: 1,
      status: "DRAFT",
      payload,
      actorId,
    });
    await insertAudit(client, actorId, "CREATE", externalId, { workspaceId: actor.workspaceId });
    return contributionFromRow(await loadContribution(client, externalId));
  });
}

export async function listContributions(filters: {
  workspaceId?: string;
  status?: string;
  type?: string;
  search?: string;
} = {}): Promise<JsonObject[]> {
  const result = await queryDocs<ContributionRow>(`
    ${contributionSelect}
    WHERE r.payload->>'resourceKind' = 'CONTRIBUTION'
    ORDER BY i."updatedAt" DESC
  `);
  const search = filters.search?.toLocaleLowerCase("fr").trim();
  return result.rows
    .map(contributionFromRow)
    .filter((item) => !item["trashedAt"])
    .filter((item) => !filters.workspaceId || item["workspaceId"] === filters.workspaceId)
    .filter((item) => !filters.status || item["status"] === filters.status)
    .filter((item) => !filters.type || item["type"] === filters.type)
    .filter((item) => {
      if (!search) return true;
      return [item["title"], item["shortDescription"], item["contributorName"]]
        .filter((value): value is string => typeof value === "string")
        .join(" ")
        .toLocaleLowerCase("fr")
        .includes(search);
    });
}

export async function getContribution(externalId: string): Promise<JsonObject> {
  const result = await queryDocs<ContributionRow>(`
    ${contributionSelect}
    WHERE i."externalId" = $1
      AND r.payload->>'resourceKind' = 'CONTRIBUTION'
      AND r.payload->>'trashedAt' IS NULL
  `, [externalId]);
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Contribution");
  return contributionFromRow(row);
}

export async function updateContribution(
  externalId: string,
  draft: ContributionDraft,
  actor: ContentActor,
  expectedVersion?: number,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const row = await loadContribution(client, externalId, true);
    assertVersion(row, expectedVersion);
    const currentStatus = contributionStatusByDocs[row.workflow_status] ?? "DRAFT";
    if (!["DRAFT", "REVISION_REQUIRED"].includes(currentStatus)) {
      throw new BadRequestError(
        `Modification impossible au statut ${currentStatus}.`,
        "CONTENT_NOT_EDITABLE",
      );
    }
    const actorId = await ensureIdentity(client, actor);
    const previous = asObject(row.payload);
    const version = row.latest_version + 1;
    const payload: JsonObject = {
      ...previous,
      ...draft,
      status: "DRAFT",
      history: withHistory(previous, historyEvent("Modification", actor)),
    };
    await insertRevision(client, {
      itemId: row.item_id,
      externalId: `${externalId}:v${version}`,
      version,
      status: "DRAFT",
      payload,
      actorId,
    });
    await client.query(`
      UPDATE "EditorialItem"
      SET title = $2, "targetExternalId" = $3, locale = $4,
          "latestVersion" = $5, "updatedAt" = NOW()
      WHERE id = $1
    `, [row.item_id, draft.title, draft.slug, draft.language, version]);
    await insertAudit(client, actorId, "UPDATE", externalId, { version });
    return contributionFromRow(await loadContribution(client, externalId));
  });
}

export async function transitionContribution(
  externalId: string,
  action: ContributionAction,
  actor: ContentActor,
  comment?: string,
  expectedVersion?: number,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const row = await loadContribution(client, externalId, true);
    assertVersion(row, expectedVersion);
    const currentStatus = contributionStatusByDocs[row.workflow_status] ?? "DRAFT";
    const transition = transitionFor(action, currentStatus);
    const actorId = await ensureIdentity(client, actor);
    const previous = asObject(row.payload);
    const version = row.latest_version + 1;
    const now = new Date().toISOString();
    const payload: JsonObject = {
      ...previous,
      status: transition.to,
      history: withHistory(previous, historyEvent(transition.to, actor, comment)),
    };
    let submittedAt = iso(row.submitted_at);
    let approvedAt = iso(row.approved_at);

    if (transition.to === "SUBMITTED") {
      submittedAt = now;
      payload["submittedAt"] = now;
      payload["provenance"] = {
        ...asObject(previous["provenance"]),
        submittedById: actor.userId,
        submittedByName: actor.name,
        submittedAt: now,
      };
    }
    if (transition.to === "APPROVED" && action === "approve") {
      approvedAt = now;
      payload["centralValidation"] = {
        validatedById: actor.userId,
        validatedByName: actor.name,
        validatedAt: now,
      };
    }
    if (transition.to === "PUBLISHED") {
      const validation = asObject(payload["centralValidation"]);
      payload["officialPublication"] = {
        publisherId: "heritia",
        publisherName: "HERITIA",
        validatedById: validation["validatedById"] ?? actor.userId,
        validatedByName: validation["validatedByName"] ?? actor.name,
        validatedAt: validation["validatedAt"] ?? now,
        publishedById: actor.userId,
        publishedByName: actor.name,
        publishedAt: now,
        visibleOnWeb: true,
      };
    }
    if (action === "unpublish") delete payload["officialPublication"];
    if (transition.to === "ARCHIVED") payload["archivedFromStatus"] = currentStatus;

    const revisionId = await insertRevision(client, {
      itemId: row.item_id,
      externalId: `${externalId}:v${version}`,
      version,
      status: transition.to,
      payload,
      actorId,
      submittedAt,
      approvedAt,
    });
    await client.query(`
      UPDATE "EditorialItem" SET "latestVersion" = $2, "updatedAt" = NOW() WHERE id = $1
    `, [row.item_id, version]);

    if (transition.to === "PUBLISHED") {
      await upsertWebPublication(client, row, revisionId, actorId);
    } else if (action === "unpublish" || transition.to === "ARCHIVED") {
      await client.query(
        `DELETE FROM "PublicationTarget" WHERE "itemId" = $1 AND channel = 'WEB'`,
        [row.item_id],
      );
    }

    if (["approve", "request-revision", "reject"].includes(action)) {
      const decision = action === "approve"
        ? "APPROVE"
        : action === "request-revision" ? "REQUEST_CHANGES" : "REJECT";
      await client.query(`
        INSERT INTO "EditorialReview"
          (id, "revisionId", "reviewerId", decision, comment, "createdAt")
        VALUES ($1, $2, $3, $4::"ReviewDecision", $5, NOW())
      `, [crypto.randomUUID(), revisionId, actorId, decision, comment ?? null]);
    }

    await insertAudit(client, actorId, transition.auditAction, externalId, {
      from: currentStatus,
      to: transition.to,
      version,
      ...(comment ? { comment } : {}),
    });
    return contributionFromRow(await loadContribution(client, externalId));
  });
}

export async function restoreContribution(
  externalId: string,
  actor: ContentActor,
  comment?: string,
  expectedVersion?: number,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const row = await loadContribution(client, externalId, true);
    assertVersion(row, expectedVersion);
    const currentStatus = contributionStatusByDocs[row.workflow_status] ?? "DRAFT";
    if (currentStatus !== "ARCHIVED") {
      throw new BadRequestError("Seule une contribution archivée peut être restaurée.", "INVALID_STATUS_TRANSITION");
    }
    const previous = asObject(row.payload);
    if (previous["trashedAt"]) {
      throw new BadRequestError("Restaurez d’abord cette contribution depuis la corbeille.", "CONTRIBUTION_IN_TRASH");
    }
    const archivedFrom = previous["archivedFromStatus"];
    const allowed: ContributionStatus[] = ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "REVISION_REQUIRED", "APPROVED", "PUBLISHED", "REJECTED"];
    const status = typeof archivedFrom === "string" && allowed.includes(archivedFrom as ContributionStatus)
      ? archivedFrom as ContributionStatus
      : "DRAFT";
    const actorId = await ensureIdentity(client, actor);
    const version = row.latest_version + 1;
    const payload: JsonObject = {
      ...previous,
      status,
      history: withHistory(previous, historyEvent("RESTAURATION", actor, comment)),
    };
    delete payload["archivedFromStatus"];
    const revisionId = await insertRevision(client, {
      itemId: row.item_id,
      externalId: `${externalId}:v${version}`,
      version,
      status,
      payload,
      actorId,
      submittedAt: iso(row.submitted_at),
      approvedAt: iso(row.approved_at),
    });
    await client.query(`UPDATE "EditorialItem" SET "latestVersion" = $2, "updatedAt" = NOW() WHERE id = $1`, [row.item_id, version]);
    if (status === "PUBLISHED") await upsertWebPublication(client, row, revisionId, actorId);
    await insertAudit(client, actorId, "UPDATE", externalId, { restoredTo: status, version });
    return contributionFromRow(await loadContribution(client, externalId));
  });
}

export async function trashContribution(
  externalId: string,
  actor: ContentActor,
  expectedVersion?: number,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const row = await loadContribution(client, externalId, true);
    assertVersion(row, expectedVersion);
    const currentStatus = contributionStatusByDocs[row.workflow_status] ?? "DRAFT";
    if (currentStatus !== "ARCHIVED") {
      throw new BadRequestError(
        "Seule une contribution archivée peut être envoyée à la corbeille.",
        "CONTRIBUTION_NOT_ARCHIVED",
      );
    }
    const previous = asObject(row.payload);
    if (previous["trashedAt"]) {
      throw new ConflictError("Cette contribution se trouve déjà dans la corbeille.", "CONTRIBUTION_ALREADY_TRASHED");
    }
    const actorId = await ensureIdentity(client, actor);
    const version = row.latest_version + 1;
    const payload: JsonObject = {
      ...previous,
      status: "ARCHIVED",
      trashedAt: new Date().toISOString(),
      trashedById: actor.userId,
      trashedByName: actor.name,
      history: withHistory(previous, historyEvent("MISE EN CORBEILLE", actor)),
    };
    await insertRevision(client, {
      itemId: row.item_id,
      externalId: `${externalId}:v${version}`,
      version,
      status: "ARCHIVED",
      payload,
      actorId,
      submittedAt: iso(row.submitted_at),
      approvedAt: iso(row.approved_at),
    });
    await client.query(
      `UPDATE "EditorialItem" SET "latestVersion" = $2, "updatedAt" = NOW() WHERE id = $1`,
      [row.item_id, version],
    );
    await client.query(`DELETE FROM "PublicationTarget" WHERE "itemId" = $1`, [row.item_id]);
    await insertAudit(client, actorId, "ARCHIVE", externalId, { movedToTrash: true, version });
    return contributionFromRow(await loadContribution(client, externalId));
  });
}

export async function isContributionTrashed(externalId: string): Promise<boolean> {
  const result = await queryDocs<ContributionRow>(`
    ${contributionSelect}
    WHERE i."externalId" = $1
      AND r.payload->>'resourceKind' = 'CONTRIBUTION'
  `, [externalId]);
  return Boolean(result.rows[0] && asObject(result.rows[0].payload)["trashedAt"]);
}

export async function restoreTrashedContribution(
  externalId: string,
  actor: ContentActor,
): Promise<JsonObject> {
  return withDocsTransaction(async (client) => {
    const row = await loadContribution(client, externalId, true);
    const previous = asObject(row.payload);
    if (!previous["trashedAt"]) {
      throw new ConflictError("Cette contribution n’est plus dans la corbeille.", "CONTRIBUTION_NOT_TRASHED");
    }
    const actorId = await ensureIdentity(client, actor);
    const version = row.latest_version + 1;
    const payload: JsonObject = {
      ...previous,
      status: "ARCHIVED",
      history: withHistory(previous, historyEvent("RESTAURATION DEPUIS LA CORBEILLE", actor)),
    };
    delete payload["trashedAt"];
    delete payload["trashedById"];
    delete payload["trashedByName"];
    await insertRevision(client, {
      itemId: row.item_id,
      externalId: `${externalId}:v${version}`,
      version,
      status: "ARCHIVED",
      payload,
      actorId,
      submittedAt: iso(row.submitted_at),
      approvedAt: iso(row.approved_at),
    });
    await client.query(
      `UPDATE "EditorialItem" SET "latestVersion" = $2, "updatedAt" = NOW() WHERE id = $1`,
      [row.item_id, version],
    );
    await insertAudit(client, actorId, "UPDATE", externalId, { restoredFromTrash: true, version });
    return contributionFromRow(await loadContribution(client, externalId));
  });
}

export async function destroyTrashedContribution(externalId: string): Promise<boolean> {
  return withDocsTransaction(async (client) => {
    const result = await client.query<{ item_id: string; payload: unknown }>(`
      SELECT i.id AS item_id, r.payload
      FROM "EditorialItem" i
      JOIN "ContentRevision" r
        ON r."itemId" = i.id AND r.version = i."latestVersion"
      WHERE i."externalId" = $1
        AND r.payload->>'resourceKind' = 'CONTRIBUTION'
      FOR UPDATE OF i
    `, [externalId]);
    const row = result.rows[0];
    if (!row) return false;
    if (!asObject(row.payload)["trashedAt"]) {
      throw new ConflictError(
        "Cette contribution n’est pas dans la corbeille et ne peut pas être supprimée définitivement.",
        "CONTRIBUTION_NOT_TRASHED",
      );
    }
    await client.query(`DELETE FROM "PublicationTarget" WHERE "itemId" = $1`, [row.item_id]);
    await client.query(`DELETE FROM "EditorialItem" WHERE id = $1`, [row.item_id]);
    return true;
  });
}

export async function listPublishedContributions(input: {
  search?: string;
  type?: string;
  page: number;
  pageSize: number;
}): Promise<{ items: JsonObject[]; pagination: JsonObject }> {
  const result = await queryDocs<ContributionRow>(`
    ${contributionSelect}
    WHERE r.payload->>'resourceKind' = 'CONTRIBUTION'
      AND r.status = 'PUBLISHED'
      AND p.channel = 'WEB'
    ORDER BY p."publishedAt" DESC
  `);
  const search = input.search?.toLocaleLowerCase("fr").trim();
  const filtered = result.rows
    .filter((row) => !input.type || asObject(row.payload)["type"] === input.type)
    .filter((row) => {
      if (!search) return true;
      const payload = asObject(row.payload);
      return [row.title, payload["shortDescription"], payload["category"]]
        .filter((value): value is string => typeof value === "string")
        .join(" ")
        .toLocaleLowerCase("fr")
        .includes(search);
    });
  const start = (input.page - 1) * input.pageSize;
  return {
    items: filtered.slice(start, start + input.pageSize).map(publicContribution),
    pagination: {
      page: input.page,
      pageSize: input.pageSize,
      total: filtered.length,
      totalPages: Math.ceil(filtered.length / input.pageSize),
    },
  };
}

export async function getPublishedContribution(idOrSlug: string): Promise<JsonObject> {
  const result = await queryDocs<ContributionRow>(`
    ${contributionSelect}
    WHERE (i."externalId" = $1 OR i."targetExternalId" = $1)
      AND r.payload->>'resourceKind' = 'CONTRIBUTION'
      AND r.status = 'PUBLISHED'
      AND p.channel = 'WEB'
    LIMIT 1
  `, [idOrSlug]);
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Publication");
  return publicContribution(row);
}

export async function importLegacyContribution(input: {
  id: string;
  ownerUserId?: string | null;
  status?: string | null;
  version: number;
  data: unknown;
  createdAt: Date;
  updatedAt: Date;
}): Promise<void> {
  const source = asObject(input.data);
  const allowedStatuses: ContributionStatus[] = [
    "DRAFT", "SUBMITTED", "UNDER_REVIEW", "REVISION_REQUIRED",
    "APPROVED", "PUBLISHED", "REJECTED", "ARCHIVED",
  ];
  const rawStatus = typeof source["status"] === "string"
    ? source["status"]
    : input.status;
  const status = allowedStatuses.includes(rawStatus as ContributionStatus)
    ? rawStatus as ContributionStatus
    : "DRAFT";
  const title = typeof source["title"] === "string"
    ? source["title"]
    : `Contribution migrée ${input.id}`;
  const slug = typeof source["slug"] === "string" ? source["slug"] : input.id;
  const language = typeof source["language"] === "string" ? source["language"] : "fr";
  const actor: ContentActor = {
    userId: input.ownerUserId || "legacy-admin-import",
    email: "legacy-import@heritia.local",
    name: typeof source["contributorName"] === "string"
      ? source["contributorName"]
      : "Migration HERITIA",
    roles: ["ADMIN"],
    workspaceId: typeof source["workspaceId"] === "string"
      ? source["workspaceId"]
      : "heritia-platform",
    workspaceName: typeof source["workspaceName"] === "string"
      ? source["workspaceName"]
      : "Administration HERITIA",
    workspaceType: "HERITIA",
  };

  await withDocsTransaction(async (client) => {
    const actorId = await ensureIdentity(client, actor);
    const itemResult = await client.query<{ id: string }>(`
      INSERT INTO "EditorialItem"
        (id, "externalId", "contentType", "targetExternalId", title, locale,
         "latestVersion", "createdAt", "updatedAt")
      VALUES ($1, $2, 'KNOWLEDGE_NODE', $3, $4, $5, $6, $7, $8)
      ON CONFLICT ("externalId") DO UPDATE SET
        "targetExternalId" = EXCLUDED."targetExternalId",
        title = EXCLUDED.title,
        locale = EXCLUDED.locale,
        "latestVersion" = GREATEST("EditorialItem"."latestVersion", EXCLUDED."latestVersion"),
        "updatedAt" = GREATEST("EditorialItem"."updatedAt", EXCLUDED."updatedAt")
      RETURNING id
    `, [
      crypto.randomUUID(), input.id, slug, title, language, input.version,
      input.createdAt, input.updatedAt,
    ]);
    const itemId = itemResult.rows[0]!.id;
    const payload: JsonObject = {
      ...source,
      resourceKind: "CONTRIBUTION",
      status,
      createdAt: source["createdAt"] ?? input.createdAt.toISOString(),
    };
    const revisionExternalId = `${input.id}:legacy-v${input.version}`;
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM "ContentRevision" WHERE "externalId" = $1`,
      [revisionExternalId],
    );
    let revisionId = existing.rows[0]?.id;
    if (!revisionId) {
      revisionId = await insertRevision(client, {
        itemId,
        externalId: revisionExternalId,
        version: input.version,
        status,
        payload,
        actorId,
        submittedAt: typeof source["submittedAt"] === "string" ? source["submittedAt"] : undefined,
        approvedAt: typeof asObject(source["centralValidation"])["validatedAt"] === "string"
          ? String(asObject(source["centralValidation"])["validatedAt"])
          : undefined,
        sourceRevision: "legacy-admin-record",
      });
    }
    if (status === "PUBLISHED") {
      const row = await loadContribution(client, input.id);
      await upsertWebPublication(client, row, revisionId, actorId);
    }
  });
}
