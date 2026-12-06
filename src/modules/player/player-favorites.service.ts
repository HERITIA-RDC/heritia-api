import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";
import { getPublishedContribution } from "../content/docs-content.repository.js";
import {
  getPublishedExpedition,
  listPublishedExpeditions,
} from "../content/docs-expedition.repository.js";
import {
  listResourcesPublic,
  publishedResourceDomains,
  type PublishedResourceDomain,
} from "../content/docs-resource.repository.js";
import { requirePlayer } from "./player.service.js";

export const playerFavoriteInputSchema = z.object({
  resourceKind: z.enum(["contribution", "expedition", ...publishedResourceDomains]),
  resourceId: z.string().trim().min(1).max(200),
}).strict();

type FavoriteInput = z.infer<typeof playerFavoriteInputSchema>;
type PublicResource = Record<string, unknown>;
type Catalog = Map<string, Promise<PublicResource[]>>;

async function catalogItems(
  kind: Exclude<FavoriteInput["resourceKind"], "contribution">,
  catalog: Catalog,
): Promise<PublicResource[]> {
  let pending = catalog.get(kind);
  if (!pending) {
    pending = kind === "expedition"
      ? listPublishedExpeditions()
      : listResourcesPublic(kind as PublishedResourceDomain);
    catalog.set(kind, pending);
  }
  return pending;
}

async function publishedResource(input: FavoriteInput, catalog?: Catalog): Promise<PublicResource> {
  if (input.resourceKind === "contribution") {
    return getPublishedContribution(input.resourceId);
  }
  if (input.resourceKind === "expedition" && !catalog) {
    return getPublishedExpedition(input.resourceId);
  }
  const resources = await catalogItems(input.resourceKind, catalog ?? new Map());
  const item = resources.find((resource) => (
    resource["id"] === input.resourceId || resource["slug"] === input.resourceId
  ));
  if (!item) throw new NotFoundError("Ressource publiée");
  return item;
}

export async function listPlayerFavorites(userId: string) {
  await requirePlayer(userId);
  const favorites = await prisma.playerFavorite.findMany({
    where: { playerUserId: userId },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const catalog: Catalog = new Map();
  const items = await Promise.all(favorites.map(async (favorite) => {
    let resource: PublicResource | null = null;
    try {
      resource = await publishedResource({
        resourceKind: favorite.resourceKind as FavoriteInput["resourceKind"],
        resourceId: favorite.resourceId,
      }, catalog);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
    return { ...favorite, available: resource !== null, resource };
  }));
  return { items };
}

export async function checkPlayerFavorite(userId: string, input: FavoriteInput) {
  await requirePlayer(userId);
  const favorite = await prisma.playerFavorite.findUnique({
    where: { playerUserId_resourceKind_resourceId: {
      playerUserId: userId,
      resourceKind: input.resourceKind,
      resourceId: input.resourceId,
    } },
    select: { id: true },
  });
  return { favorited: Boolean(favorite), favoriteId: favorite?.id ?? null };
}

export async function addPlayerFavorite(userId: string, input: FavoriteInput) {
  await requirePlayer(userId);
  const resource = await publishedResource(input);
  const resourceId = String(resource["id"] ?? input.resourceId);
  const key = {
    playerUserId: userId,
    resourceKind: input.resourceKind,
    resourceId,
  };
  const existing = await prisma.playerFavorite.findUnique({
    where: { playerUserId_resourceKind_resourceId: key },
  });
  if (!existing && await prisma.playerFavorite.count({ where: { playerUserId: userId } }) >= 200) {
    throw new ConflictError("Limite de 200 favoris atteinte.", "FAVORITES_LIMIT_REACHED");
  }
  const favorite = await prisma.playerFavorite.upsert({
    where: {
      playerUserId_resourceKind_resourceId: key,
    },
    create: { playerUserId: userId, resourceKind: input.resourceKind, resourceId },
    update: {},
  });
  return { ...favorite, available: true, resource };
}

export async function removePlayerFavorite(userId: string, favoriteId: string) {
  await requirePlayer(userId);
  const result = await prisma.playerFavorite.deleteMany({
    where: { id: favoriteId, playerUserId: userId },
  });
  if (!result.count) throw new NotFoundError("Favori");
  return { removed: result.count };
}
