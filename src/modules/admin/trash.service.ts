import { Prisma, type AdminRecord, type WeeklyTreasure } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors.js";
import {
  destroyTrashedContribution,
  isContributionTrashed,
  restoreTrashedContribution,
  trashContribution,
  type ContentActor,
} from "../content/docs-content.repository.js";

export type TrashActor = { id: string; name: string };

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function jsonInput(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function publicTrash(record: AdminRecord): Record<string, unknown> {
  return { ...asObject(record.data), id: record.id, version: record.version };
}

export async function listTrash(workspaceId?: string): Promise<Record<string, unknown>[]> {
  const records = await prisma.adminRecord.findMany({
    where: { domain: "trash", ...(workspaceId ? { workspaceId } : {}) },
    orderBy: { createdAt: "desc" },
  });
  return records.map(publicTrash);
}

export async function moveWeeklyTreasureToTrash(item: WeeklyTreasure, actor: TrashActor): Promise<AdminRecord> {
  return prisma.$transaction(async (tx) => {
    const trash = await tx.adminRecord.create({
      data: {
        domain: "trash",
        workspaceId: item.workspaceId,
        ownerUserId: item.authorId,
        status: "ACTIVE",
        data: jsonInput({
          itemType: "weekly-treasure",
          sourceId: item.id,
          label: item.title,
          workspaceId: item.workspaceId,
          workspaceName: item.workspaceName,
          deletedById: actor.id,
          deletedByName: actor.name,
          deletedAt: new Date().toISOString(),
          snapshot: item,
        }),
      },
    });
    await tx.weeklyTreasure.delete({ where: { id: item.id } });
    return trash;
  });
}

export async function moveAdminRecordToTrash(domain: string, id: string, actor: TrashActor): Promise<AdminRecord> {
  if (!/^[a-z][a-z0-9-]{1,80}$/i.test(domain) || ["trash", "activity"].includes(domain)) {
    throw new BadRequestError("Domaine non pris en charge par la corbeille.", "INVALID_TRASH_DOMAIN");
  }
  const item = await prisma.adminRecord.findFirst({ where: { id, domain } });
  if (!item) throw new NotFoundError("Élément administratif");
  const data = asObject(item.data);
  return prisma.$transaction(async (tx) => {
    const trash = await tx.adminRecord.create({
      data: {
        domain: "trash",
        workspaceId: item.workspaceId,
        ownerUserId: item.ownerUserId,
        status: "ACTIVE",
        data: jsonInput({
          itemType: "admin-record",
          sourceId: item.id,
          originalDomain: item.domain,
          label: String(data["title"] ?? data["name"] ?? "Élément administratif"),
          workspaceId: item.workspaceId ?? "heritia-platform",
          workspaceName: String(data["workspaceName"] ?? "Administration HERITIA"),
          deletedById: actor.id,
          deletedByName: actor.name,
          deletedAt: new Date().toISOString(),
          snapshot: item,
        }),
      },
    });
    await tx.adminRecord.delete({ where: { id: item.id } });
    return trash;
  });
}

export async function moveContributionToTrash(
  item: Record<string, unknown>,
  actor: ContentActor,
  expectedVersion?: number,
): Promise<AdminRecord> {
  const sourceId = stringValue(item["id"]);
  if (!sourceId) throw new BadRequestError("Contribution invalide.", "INVALID_CONTRIBUTION");
  if (item["status"] !== "ARCHIVED") {
    throw new BadRequestError(
      "Archivez la contribution avant de l’envoyer à la corbeille.",
      "CONTRIBUTION_NOT_ARCHIVED",
    );
  }
  const trash = await prisma.adminRecord.create({
    data: {
      domain: "trash",
      workspaceId: stringValue(item["workspaceId"], actor.workspaceId),
      ownerUserId: stringValue(item["contributorId"]) || null,
      status: "ACTIVE",
      data: jsonInput({
        itemType: "contribution",
        sourceId,
        label: stringValue(item["title"], "Contribution sans titre"),
        workspaceId: stringValue(item["workspaceId"], actor.workspaceId),
        workspaceName: stringValue(item["workspaceName"], actor.workspaceName),
        deletedById: actor.userId,
        deletedByName: actor.name,
        deletedAt: new Date().toISOString(),
        snapshot: item,
      }),
    },
  });
  try {
    await trashContribution(sourceId, actor, expectedVersion);
    return trash;
  } catch (error) {
    await prisma.adminRecord.deleteMany({ where: { id: trash.id, domain: "trash" } });
    throw error;
  }
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function numberValue(value: unknown, fallback = 1): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

async function assertRestorable(records: AdminRecord[]): Promise<void> {
  for (const record of records) {
    const payload = asObject(record.data);
    const snapshot = asObject(payload["snapshot"]);
    const sourceId = stringValue(payload["sourceId"]);
    if (!sourceId || !Object.keys(snapshot).length) throw new ConflictError("Cette sauvegarde de corbeille est incomplète.", "INVALID_TRASH_SNAPSHOT");
    if (payload["itemType"] === "weekly-treasure") {
      const duplicate = await prisma.weeklyTreasure.findFirst({
        where: {
          OR: [
            { id: sourceId },
            { authorId: stringValue(snapshot["authorId"]), weekStart: new Date(stringValue(snapshot["weekStart"])) },
          ],
        },
      });
      if (duplicate) throw new ConflictError(`« ${stringValue(payload["label"], "Ce trésor")} » ne peut pas être restauré car sa place est déjà occupée.`, "TRASH_RESTORE_CONFLICT");
    } else if (payload["itemType"] === "admin-record") {
      const duplicate = await prisma.adminRecord.findUnique({ where: { id: sourceId } });
      if (duplicate) throw new ConflictError("Un élément portant le même identifiant existe déjà.", "TRASH_RESTORE_CONFLICT");
    } else if (payload["itemType"] === "contribution") {
      if (!await isContributionTrashed(sourceId)) {
        throw new ConflictError(
          `« ${stringValue(payload["label"], "Cette contribution")} » n’est plus disponible dans la corbeille.`,
          "TRASH_RESTORE_CONFLICT",
        );
      }
    } else {
      throw new BadRequestError("Type d’élément de corbeille inconnu.", "INVALID_TRASH_ITEM");
    }
  }
}

export async function restoreTrash(ids: string[], actor: ContentActor): Promise<number> {
  const records = await prisma.adminRecord.findMany({ where: { id: { in: ids }, domain: "trash" } });
  if (records.length !== ids.length) throw new NotFoundError("Élément de corbeille");
  await assertRestorable(records);
  for (const record of records) {
    const payload = asObject(record.data);
    if (payload["itemType"] === "contribution") {
      await restoreTrashedContribution(stringValue(payload["sourceId"]), actor);
    }
  }
  await prisma.$transaction(async (tx) => {
    for (const record of records) {
      const payload = asObject(record.data);
      const snapshot = asObject(payload["snapshot"]);
      if (payload["itemType"] === "weekly-treasure") {
        await tx.weeklyTreasure.create({ data: {
          id: stringValue(snapshot["id"]),
          authorId: stringValue(snapshot["authorId"]),
          authorName: stringValue(snapshot["authorName"]),
          workspaceId: stringValue(snapshot["workspaceId"]),
          workspaceName: stringValue(snapshot["workspaceName"]),
          title: stringValue(snapshot["title"]),
          description: stringValue(snapshot["description"]),
          story: stringValue(snapshot["story"]),
          imageUrl: stringValue(snapshot["imageUrl"]),
          sourceDate: stringValue(snapshot["sourceDate"]),
          sourcePlace: stringValue(snapshot["sourcePlace"]),
          sourceReference: stringValue(snapshot["sourceReference"]),
          linkedArticleSlug: stringValue(snapshot["linkedArticleSlug"]) || null,
          weekStart: new Date(stringValue(snapshot["weekStart"])),
          status: stringValue(snapshot["status"], "ARCHIVED"),
          publishedAt: snapshot["publishedAt"] ? new Date(stringValue(snapshot["publishedAt"])) : null,
          version: numberValue(snapshot["version"]),
          createdAt: new Date(stringValue(snapshot["createdAt"])),
          updatedAt: new Date(stringValue(snapshot["updatedAt"])),
        } });
      } else if (payload["itemType"] === "admin-record") {
        await tx.adminRecord.create({ data: {
          id: stringValue(snapshot["id"]),
          domain: stringValue(snapshot["domain"]),
          workspaceId: stringValue(snapshot["workspaceId"]) || null,
          ownerUserId: stringValue(snapshot["ownerUserId"]) || null,
          status: stringValue(snapshot["status"]) || null,
          data: jsonInput(snapshot["data"] ?? {}),
          version: numberValue(snapshot["version"]),
          createdAt: new Date(stringValue(snapshot["createdAt"])),
          updatedAt: new Date(stringValue(snapshot["updatedAt"])),
        } });
      }
      await tx.adminRecord.delete({ where: { id: record.id } });
    }
  });
  return records.length;
}

export async function destroyTrash(ids: string[]): Promise<number> {
  const records = await prisma.adminRecord.findMany({ where: { id: { in: ids }, domain: "trash" } });
  if (records.length !== ids.length) throw new NotFoundError("Élément de corbeille");
  for (const record of records) {
    const payload = asObject(record.data);
    if (payload["itemType"] === "contribution") {
      await destroyTrashedContribution(stringValue(payload["sourceId"]));
    }
  }
  const result = await prisma.adminRecord.deleteMany({ where: { id: { in: ids }, domain: "trash" } });
  if (result.count !== ids.length) throw new NotFoundError("Élément de corbeille");
  return result.count;
}

export async function emptyTrash(workspaceId?: string): Promise<number> {
  const records = await prisma.adminRecord.findMany({
    where: { domain: "trash", ...(workspaceId ? { workspaceId } : {}) },
    select: { id: true },
  });
  if (!records.length) return 0;
  return destroyTrash(records.map((record) => record.id));
}
