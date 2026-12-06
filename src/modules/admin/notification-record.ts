import { Prisma } from "../../generated/prisma/client.js";

type NotificationWriter = Pick<Prisma.TransactionClient, "adminRecord" | "playerProfile">;

export type NotificationCategory =
  | "CONTRIBUTION"
  | "REVIEW"
  | "REVISION_REQUIRED"
  | "APPROVAL"
  | "PUBLICATION"
  | "REJECTION"
  | "VERIFICATION"
  | "ASSIGNMENT"
  | "MESSAGE"
  | "INSTITUTION"
  | "PERMISSION"
  | "EXPEDITION"
  | "PLAYER"
  | "AFFILIATION"
  | "DOCUMENT"
  | "WORKSPACE"
  | "SECURITY"
  | "SYSTEM";

export interface NotificationRecordInput {
  targetUserId: string;
  actor: string;
  action: string;
  resource: string;
  resourceId?: string;
  resourcePath?: string;
  workspaceId: string;
  workspaceName: string;
  category: NotificationCategory;
  detail: string;
}

function jsonInput(value: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/**
 * Conserve un contrat unique entre les producteurs de notifications et le
 * frontend. Le propriétaire de la ligne duplique le destinataire pour rendre
 * les recherches et les contrôles d'accès fiables.
 */
export async function createNotificationRecord(
  writer: NotificationWriter,
  input: NotificationRecordInput,
): Promise<boolean> {
  if (
    input.targetUserId !== "*"
    && (input.category === "MESSAGE" || input.category === "INSTITUTION")
  ) {
    const preferences = await writer.playerProfile.findUnique({
      where: { userId: input.targetUserId },
      select: { notificationMessageEnabled: true, notificationInstitutionEnabled: true },
    });
    if (
      input.category === "MESSAGE" && preferences?.notificationMessageEnabled === false
      || input.category === "INSTITUTION" && preferences?.notificationInstitutionEnabled === false
    ) return false;
  }
  await writer.adminRecord.create({
    data: {
      domain: "notifications",
      workspaceId: input.workspaceId,
      ownerUserId: input.targetUserId === "*" ? null : input.targetUserId,
      status: "UNREAD",
      data: jsonInput({
        ...input,
        read: false,
        readBy: {},
        createdAt: new Date().toISOString(),
      }),
    },
  });
  return true;
}
