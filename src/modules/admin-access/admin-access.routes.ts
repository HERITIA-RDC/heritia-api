import type { Request, RequestHandler } from "express";
import { Router } from "express";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/requirePermission.js";
import { rateLimit } from "../../middlewares/rateLimit.js";
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";
import {
  applicationDecisionSchema,
  applicationListQuerySchema,
  adminAccessTypeSchema,
  documentDecisionSchema,
  parseDocumentManifest,
  parseInstitutionApplication,
  parseProfessionalApplication,
} from "./admin-access.schema.js";
import { AdminAccessService } from "./admin-access.service.js";
import {
  getStoredDocumentPath,
  verifyDocumentDownloadToken,
} from "./document-storage.js";
import { parseMultipartRequest } from "./multipart.js";
import {
  DOCUMENT_MAX_SIZE_BYTES,
  DOCUMENT_REQUIREMENTS,
} from "./document-requirements.js";

const router = Router();
const registrationRateLimit = rateLimit({
  limit: 10,
  windowMs: 60 * 60 * 1_000,
  scope: "admin-access-registration",
});
const institutionSearchRateLimit = rateLimit({
  limit: 60,
  windowMs: 60 * 1_000,
  scope: "admin-access-institution-search",
});

const asyncRoute = (
  handler: (
    req: Request,
    res: Parameters<RequestHandler>[1],
  ) => Promise<void>,
): RequestHandler => (req, res, next) => {
  void handler(req, res).catch(next);
};

function currentUserId(req: Request): string {
  if (!req.user) throw new UnauthorizedError();
  return req.user.sub;
}

function isCentralAdministrator(req: Request): boolean {
  return Boolean(req.user?.roles.some((role) =>
    role === "ADMIN" || role === "HERITIA_ADMIN"
  ));
}

function apiOrigin(req: Request): string {
  if (env.PUBLIC_API_URL) {
    return `${env.PUBLIC_API_URL.replace(/\/$/, "")}${env.API_PREFIX}`;
  }
  const forwardedProtocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProtocol || req.protocol;
  return `${protocol}://${req.get("host")}${env.API_PREFIX}`;
}

function firstUploadedFile(form: FormData): File {
  const named = form.get("file");
  if (named instanceof File) return named;
  for (const value of form.values()) {
    if (value instanceof File) return value;
  }
  throw new BadRequestError("Le fichier de remplacement est requis.", "REPLACEMENT_FILE_REQUIRED");
}

// Routes publiques strictement nécessaires à l'inscription et aux liens temporaires.
router.get("/institutions", institutionSearchRateLimit, asyncRoute(async (req, res) => {
  const query = typeof req.query["query"] === "string" ? req.query["query"] : "";
  sendSuccess(res, await AdminAccessService.searchInstitutions(query));
}));

router.get("/document-requirements/:accessType", asyncRoute(async (req, res) => {
  const accessType = adminAccessTypeSchema.parse(req.params["accessType"]);
  sendSuccess(res, {
    accessType,
    acceptedMimeTypes: ["application/pdf", "image/jpeg", "image/png"],
    maximumSizeBytes: DOCUMENT_MAX_SIZE_BYTES,
    documents: DOCUMENT_REQUIREMENTS[accessType],
  });
}));

router.post("/registrations/institution", registrationRateLimit, asyncRoute(async (req, res) => {
  const form = await parseMultipartRequest(req);
  const result = await AdminAccessService.submitInstitution({
    values: parseInstitutionApplication(form),
    manifest: parseDocumentManifest(form),
    form,
  });
  sendSuccess(res, result, "Demande institutionnelle enregistrée.", 201);
}));

router.post("/registrations/professional", registrationRateLimit, asyncRoute(async (req, res) => {
  const form = await parseMultipartRequest(req);
  const result = await AdminAccessService.submitProfessional({
    values: parseProfessionalApplication(form),
    manifest: parseDocumentManifest(form),
    form,
  });
  sendSuccess(res, result, "Demande professionnelle enregistrée.", 201);
}));

router.get("/documents/:documentId/download", asyncRoute(async (req, res) => {
  const documentId = String(req.params["documentId"] ?? "");
  const token = typeof req.query["token"] === "string" ? req.query["token"] : "";
  verifyDocumentDownloadToken(token, documentId);
  const document = await AdminAccessService.getDocumentForDownload(documentId);
  res.setHeader("Content-Type", document.mimeType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename*=UTF-8''${encodeURIComponent(document.fileName)}`,
  );
  res.sendFile(getStoredDocumentPath(document.storageKey));
}));

router.use(authenticate);

router.get("/me/application", asyncRoute(async (req, res) => {
  sendSuccess(
    res,
    await AdminAccessService.getCurrentApplication(currentUserId(req), apiOrigin(req)),
  );
}));

router.get("/me/notifications", asyncRoute(async (req, res) => {
  const records = await prisma.adminRecord.findMany({
    where: { domain: "notifications", ownerUserId: currentUserId(req) },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  sendSuccess(res, records.map((record) => ({
    ...(record.data as Record<string, unknown>),
    id: record.id,
    read: Boolean((record.data as Record<string, unknown>)["read"]),
    createdAt: record.createdAt.toISOString(),
  })));
}));

router.patch("/me/notifications/:notificationId", asyncRoute(async (req, res) => {
  const record = await prisma.adminRecord.findFirst({
    where: {
      id: String(req.params["notificationId"] ?? ""),
      domain: "notifications",
      ownerUserId: currentUserId(req),
    },
  });
  if (!record) throw new ForbiddenError("Cette notification ne vous appartient pas.");
  const data = record.data as Record<string, unknown>;
  const updated = await prisma.adminRecord.update({
    where: { id: record.id },
    data: { data: { ...data, read: true }, status: "READ", version: { increment: 1 } },
  });
  sendSuccess(res, { ...data, id: record.id, read: true, createdAt: updated.createdAt.toISOString() });
}));

router.post("/me/application/documents/:documentId/replacement", asyncRoute(async (req, res) => {
  const form = await parseMultipartRequest(req);
  const documentId = String(req.params["documentId"] ?? "");
  sendSuccess(res, await AdminAccessService.replaceDocument({
    userId: currentUserId(req),
    documentId,
    file: firstUploadedFile(form),
    apiOrigin: apiOrigin(req),
  }));
}));

router.get(
  "/applications",
  requirePermission("verification.read"),
  asyncRoute(async (req, res) => {
    if (!isCentralAdministrator(req)) {
      sendSuccess(res, [
        await AdminAccessService.getCurrentApplication(
          currentUserId(req),
          apiOrigin(req),
        ),
      ]);
      return;
    }
    const query = applicationListQuerySchema.parse(req.query);
    sendSuccess(res, await AdminAccessService.listApplications(query));
  }),
);

router.get(
  "/applications/:applicationId",
  requirePermission("verification.read"),
  asyncRoute(async (req, res) => {
    const applicationId = String(req.params["applicationId"] ?? "");
    if (!isCentralAdministrator(req)) {
      const current = await AdminAccessService.getCurrentApplication(
        currentUserId(req),
        apiOrigin(req),
      );
      if (current.id !== applicationId) {
        throw new ForbiddenError(
          "Ce dossier de vérification ne vous appartient pas.",
          "APPLICATION_FORBIDDEN",
        );
      }
      sendSuccess(res, current);
      return;
    }
    sendSuccess(
      res,
      await AdminAccessService.getApplication(applicationId, apiOrigin(req)),
    );
  }),
);

router.post(
  "/applications/:applicationId/documents/:documentId/decisions",
  requirePermission("verification.review"),
  asyncRoute(async (req, res) => {
    const applicationId = String(req.params["applicationId"] ?? "");
    const documentId = String(req.params["documentId"] ?? "");
    sendSuccess(res, await AdminAccessService.reviewDocument({
      applicationId,
      documentId,
      reviewerId: currentUserId(req),
      decision: documentDecisionSchema.parse(req.body),
      apiOrigin: apiOrigin(req),
    }));
  }),
);

router.post(
  "/applications/:applicationId/decisions",
  requirePermission("verification.review"),
  asyncRoute(async (req, res) => {
    const applicationId = String(req.params["applicationId"] ?? "");
    sendSuccess(res, await AdminAccessService.reviewApplication({
      applicationId,
      reviewerId: currentUserId(req),
      decision: applicationDecisionSchema.parse(req.body),
    }));
  }),
);

export { router as adminAccessRouter };
