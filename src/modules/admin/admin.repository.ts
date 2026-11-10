import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { NotFoundError } from "../../utils/errors.js";

export type JsonObject = Record<string, unknown>;

function jsonInput(value: JsonObject): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : {};
}

function publicRecord(record: {
  id: string;
  data: unknown;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}): JsonObject {
  const data = asObject(record.data);
  return {
    ...data,
    id: record.id,
    version: record.version,
    createdAt: data["createdAt"] ?? record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function listRecords(
  domain: string,
  filters: { workspaceId?: string; ownerUserId?: string } = {},
): Promise<JsonObject[]> {
  const records = await prisma.adminRecord.findMany({
    where: {
      domain,
      ...(filters.workspaceId ? { workspaceId: filters.workspaceId } : {}),
      ...(filters.ownerUserId ? { ownerUserId: filters.ownerUserId } : {}),
    },
    orderBy: { updatedAt: "desc" },
  });
  return records.map(publicRecord);
}

export async function getRecord(
  domain: string,
  id: string,
): Promise<JsonObject> {
  const record = await prisma.adminRecord.findFirst({
    where: { id, domain },
  });
  if (!record) throw new NotFoundError(domain);
  return publicRecord(record);
}

export async function createRecord(input: {
  domain: string;
  workspaceId?: string;
  ownerUserId?: string;
  status?: string;
  data: JsonObject;
}): Promise<JsonObject> {
  const record = await prisma.adminRecord.create({
    data: {
      domain: input.domain,
      workspaceId: input.workspaceId,
      ownerUserId: input.ownerUserId,
      status: input.status,
      data: jsonInput(input.data),
    },
  });
  return publicRecord(record);
}

export async function updateRecord(
  domain: string,
  id: string,
  update: (current: JsonObject) => JsonObject,
  status?: string,
): Promise<JsonObject> {
  const current = await prisma.adminRecord.findFirst({
    where: { id, domain },
  });
  if (!current) throw new NotFoundError(domain);
  const nextData = update(publicRecord(current));
  delete nextData["id"];
  delete nextData["version"];
  delete nextData["updatedAt"];
  const record = await prisma.adminRecord.update({
    where: { id },
    data: {
      data: jsonInput(nextData),
      status: status ?? current.status,
      version: { increment: 1 },
    },
  });
  return publicRecord(record);
}

export async function saveWorkspaceSettings(input: {
  userId: string;
  workspaceId: string;
  data: JsonObject;
}): Promise<JsonObject> {
  const settings = await prisma.workspaceSetting.upsert({
    where: {
      userId_workspaceId: {
        userId: input.userId,
        workspaceId: input.workspaceId,
      },
    },
    update: { data: jsonInput(input.data) },
    create: {
      userId: input.userId,
      workspaceId: input.workspaceId,
      data: jsonInput(input.data),
    },
  });
  return asObject(settings.data);
}

export async function getWorkspaceSettings(
  userId: string,
  workspaceId: string,
): Promise<JsonObject | null> {
  const settings = await prisma.workspaceSetting.findUnique({
    where: { userId_workspaceId: { userId, workspaceId } },
  });
  return settings ? asObject(settings.data) : null;
}
