import type { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma.js";
import { ForbiddenError, UnauthorizedError } from "../utils/errors.js";

export async function assertPermission(req: Request, permission: string): Promise<void> {
  if (!req.user) throw new UnauthorizedError();
  if (req.user.roles.includes("ADMIN")) return;

  const granted = await prisma.userRole.findFirst({
    where: {
      userId: req.user.sub,
      role: {
        permissions: {
          some: { permission: { name: permission } },
        },
      },
    },
    select: { userId: true },
  });

  if (!granted) {
    throw new ForbiddenError(
      `Permission requise : ${permission}`,
      "INSUFFICIENT_PERMISSION",
    );
  }
}

export function requirePermission(permission: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    void assertPermission(req, permission).then(() => next()).catch(next);
  };
}
