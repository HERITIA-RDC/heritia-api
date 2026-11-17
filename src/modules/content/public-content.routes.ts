import { Router, type Request, type RequestHandler } from "express";
import { BadRequestError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import {
  getPublishedContribution,
  listPublishedContributions,
} from "./docs-content.repository.js";
import {
  getPublishedExpedition,
  listPublishedExpeditions,
} from "./docs-expedition.repository.js";
import {
  listResourcesPublic,
  publishedResourceDomains,
  type PublishedResourceDomain,
} from "./docs-resource.repository.js";
import { weeklyTreasurePublicRouter } from "./weekly-treasure.routes.js";
import { getPublicHeritiaStats } from "./public-stats.service.js";

const router = Router();
router.use("/weekly-treasures", weeklyTreasurePublicRouter);

const asyncRoute = (
  handler: (req: Request, res: Parameters<RequestHandler>[1]) => Promise<void>,
): RequestHandler => (req, res, next) => {
  void handler(req, res).catch(next);
};

function positiveInteger(value: unknown, fallback: number, maximum: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new BadRequestError(`Valeur de pagination invalide : ${String(value)}`);
  }
  return parsed;
}

router.get("/stats", asyncRoute(async (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  sendSuccess(res, await getPublicHeritiaStats());
}));

router.get("/contributions", asyncRoute(async (req, res) => {
  const result = await listPublishedContributions({
    search: typeof req.query["search"] === "string" ? req.query["search"] : undefined,
    type: typeof req.query["type"] === "string" ? req.query["type"] : undefined,
    page: positiveInteger(req.query["page"], 1, 10_000),
    pageSize: positiveInteger(req.query["pageSize"], 20, 100),
  });
  res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  sendSuccess(res, result);
}));

router.get("/contributions/:idOrSlug", asyncRoute(async (req, res) => {
  const idOrSlug = String(req.params["idOrSlug"] ?? "");
  res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  sendSuccess(res, await getPublishedContribution(idOrSlug));
}));

router.get("/expeditions", asyncRoute(async (_req, res) => {
  const items = await listPublishedExpeditions();
  res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  sendSuccess(res, { items, pagination: { page: 1, pageSize: items.length, total: items.length, totalPages: items.length ? 1 : 0 } });
}));

router.get("/expeditions/:id", asyncRoute(async (req, res) => {
  res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  sendSuccess(res, await getPublishedExpedition(String(req.params["id"] ?? "")));
}));

router.get("/resources/:domain", asyncRoute(async (req, res) => {
  const domain = String(req.params["domain"] ?? "");
  if (!publishedResourceDomains.includes(domain as PublishedResourceDomain)) {
    throw new BadRequestError("Domaine public inconnu.", "UNKNOWN_PUBLIC_DOMAIN");
  }
  const items = await listResourcesPublic(domain as PublishedResourceDomain);
  res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
  sendSuccess(res, { items, pagination: { page: 1, pageSize: items.length, total: items.length, totalPages: items.length ? 1 : 0 } });
}));

export { router as publicContentRouter };
