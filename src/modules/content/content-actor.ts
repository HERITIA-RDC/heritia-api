import type { Request } from "express";
import { prisma } from "../../lib/prisma.js";
import { ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { AdminAccessService } from "../admin-access/admin-access.service.js";
import type { ContentActor } from "./docs-content.repository.js";

export async function contentActorFrom(req: Request): Promise<ContentActor> {
  if (!req.user) throw new ForbiddenError();
  const user = await prisma.user.findUnique({
    where: { id: req.user.sub },
    include: { profile: true },
  });
  if (!user || user.deletedAt || user.status !== "ACTIVE") {
    throw new ForbiddenError("Compte administrateur inactif.", "INACTIVE_ACCOUNT");
  }

  const central = req.user.roles.some((role) =>
    ["ADMIN", "HERITIA_ADMIN"].includes(role)
  );
  const context = central
    ? null
    : await AdminAccessService.getAuthenticationContext(user.id);
  const membership = context?.memberships[0];
  if (!central && !membership) {
    throw new ForbiddenError(
      "Aucun espace administratif actif n'est associé à ce compte.",
      "ADMIN_WORKSPACE_MISSING",
    );
  }

  return {
    userId: user.id,
    email: user.email,
    name: user.profile?.displayName || user.email,
    roles: req.user.roles,
    workspaceId: membership?.workspace.id ?? "heritia-platform",
    workspaceName: membership?.workspace.name ?? "Administration HERITIA",
    workspaceType: membership?.workspace.type ?? "HERITIA",
  };
}

export function isCentralContentActor(actor: ContentActor): boolean {
  return actor.roles.some((role) => ["ADMIN", "HERITIA_ADMIN"].includes(role));
}

export function assertContentWorkspace(
  item: Record<string, unknown>,
  actor: ContentActor,
): void {
  if (isCentralContentActor(actor)) return;
  const provenance = item["provenance"] && typeof item["provenance"] === "object"
    ? item["provenance"] as Record<string, unknown>
    : {};
  const workspaceId = typeof item["workspaceId"] === "string"
    ? item["workspaceId"]
    : provenance["workspaceId"];
  if (workspaceId !== actor.workspaceId) throw new NotFoundError("Contenu");
}
