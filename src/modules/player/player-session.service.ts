import { prisma } from "../../lib/prisma.js";
import { NotFoundError } from "../../utils/errors.js";
import { requirePlayer } from "./player.service.js";

export async function listPlayerSessions(userId: string, currentSessionId?: string) {
  await requirePlayer(userId);
  const sessions = await prisma.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: {
      id: true,
      userAgent: true,
      ipAddress: true,
      createdAt: true,
      expiresAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  return {
    items: sessions.map((session) => ({
      ...session,
      isCurrent: session.id === currentSessionId,
    })),
  };
}

export async function revokePlayerSession(userId: string, sessionId: string) {
  await requirePlayer(userId);
  const result = await prisma.session.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (!result.count) throw new NotFoundError("Session");
  return { revoked: result.count };
}

export async function revokeAllPlayerSessions(userId: string) {
  await requirePlayer(userId);
  const result = await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return { revoked: result.count };
}
