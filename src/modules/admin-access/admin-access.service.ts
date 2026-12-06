import bcrypt from "bcryptjs";
import crypto from "crypto";
import {
  Prisma,
  type AdminAccessType,
} from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import {
  ADMIN_ACCESS_CATALOG,
  ADMIN_ACCESS_PERMISSIONS,
  expectedKind,
  roleNameFor,
} from "./admin-access.catalog.js";
import type {
  ApplicationDecisionInput,
  DocumentDecisionInput,
  DocumentManifest,
  InstitutionApplicationInput,
  ProfessionalApplicationInput,
} from "./admin-access.schema.js";
import {
  cleanupApplicationDocuments,
  createDocumentDownloadToken,
  removeStoredDocument,
  storeApplicationDocuments,
  storeReplacementDocument,
  type StoredDocumentInput,
} from "./document-storage.js";
import {
  DOCUMENT_REQUIREMENTS,
  type DocumentRequirement,
} from "./document-requirements.js";
import {
  createNotificationRecord,
  type NotificationCategory,
} from "../admin/notification-record.js";

const applicationInclude = {
  account: true,
  applicantUser: { include: { profile: true } },
  institution: true,
  professionalProfile: { include: { affiliation: true } },
  documents: { orderBy: { createdAt: "asc" as const } },
  decisions: { orderBy: { decidedAt: "asc" as const } },
} satisfies Prisma.AdminAccessApplicationInclude;

type ApplicationRecord = Prisma.AdminAccessApplicationGetPayload<{
  include: typeof applicationInclude;
}>;

type TransactionClient = Prisma.TransactionClient;

export interface AccessApplicationDocumentView {
  id: string;
  requirementId: string;
  name: string;
  description?: string;
  required: boolean;
  fileName?: string;
  mimeType?: string;
  size?: number;
  status: string;
  downloadUrl?: string;
  reviewNote?: string;
}

export interface AccessApplicationView {
  id: string;
  kind: "INSTITUTION" | "PROFESSIONAL";
  accessType: AdminAccessType;
  applicantName: string;
  organizationName?: string;
  administrativeIdentifier: string;
  status: string;
  submittedAt: string;
  updatedAt: string;
  approvals: {
    reviewerId: string;
    reviewerName: string;
    decidedAt: string;
  }[];
  requiredApprovals: number;
  documentCount: number;
  documents?: AccessApplicationDocumentView[];
  reviewNote?: string;
  applicantEmail?: string;
  phone?: string;
  city?: string;
  country?: string;
  address?: string;
  specialization?: string;
  currentRole?: string;
  decisionHistory: {
    type: string;
    note?: string;
    reviewerName: string;
    decidedAt: string;
  }[];
}

interface Reviewer {
  id: string;
  name: string;
}

function jsonInput(value: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function identifierBase(identifier: string): string {
  return identifier.slice(0, -".heritia.org".length);
}

function isUniqueConstraintError(error: unknown): boolean {
  return Boolean(
    error
    && typeof error === "object"
    && "code" in error
    && error.code === "P2002",
  );
}

function assertPublicRegistration(
  accessType: AdminAccessType,
  kind: "INSTITUTION" | "PROFESSIONAL",
): void {
  const definition = ADMIN_ACCESS_CATALOG[accessType];
  if (!definition.publicRegistration || expectedKind(accessType) !== kind) {
    throw new BadRequestError(
      "Cette catégorie ne peut pas être demandée par ce formulaire.",
      "ACCESS_TYPE_NOT_ALLOWED",
    );
  }
}

async function assertRegistrationUniqueness(
  email: string,
  administrativeIdentifier: string,
): Promise<void> {
  const username = identifierBase(administrativeIdentifier);
  const [user, account, profile] = await Promise.all([
    prisma.user.findUnique({ where: { email }, select: { id: true } }),
    prisma.adminAccessAccount.findUnique({
      where: { administrativeIdentifier },
      select: { id: true },
    }),
    prisma.profile.findUnique({ where: { username }, select: { id: true } }),
  ]);

  if (user) throw new ConflictError("Cette adresse e-mail est déjà utilisée.", "EMAIL_CONFLICT");
  if (account || profile) {
    throw new ConflictError(
      "Cet identifiant administratif est déjà utilisé.",
      "ADMINISTRATIVE_IDENTIFIER_CONFLICT",
    );
  }
}

function documentCreateData(documents: StoredDocumentInput[]) {
  return documents.map((document) => ({
    id: document.id,
    requirementId: document.requirementId,
    name: document.name,
    description: document.description,
    required: document.required,
    fileName: document.fileName,
    mimeType: document.mimeType,
    size: document.size,
    sha256: document.sha256,
    storageKey: document.storageKey,
    status: document.status,
    uploadedAt: document.uploadedAt,
  }));
}

async function createNotification(
  tx: TransactionClient,
  input: {
    applicationId: string;
    ownerUserId?: string;
    title: string;
    message: string;
    type: string;
    category?: NotificationCategory;
    resource?: string;
    resourcePath?: string;
  },
): Promise<void> {
  const account = input.ownerUserId
    ? await tx.adminAccessAccount.findUnique({
        where: { userId: input.ownerUserId },
        select: { institutionId: true },
      })
    : null;
  await createNotificationRecord(tx, {
    targetUserId: input.ownerUserId ?? "*",
    actor: "Équipe HERITIA",
    action: input.title,
    resource: input.resource ?? "Dossier d'accès administratif",
    resourceId: input.applicationId,
    resourcePath: input.resourcePath ?? "/access-status",
    workspaceId: input.ownerUserId
      ? account?.institutionId ?? `expert-${input.ownerUserId}`
      : "heritia-platform",
    workspaceName: input.ownerUserId ? "Votre espace HERITIA" : "Administration HERITIA",
    category: input.category ?? "VERIFICATION",
    detail: input.message,
  });
}

async function getApplicationRecord(applicationId: string): Promise<ApplicationRecord> {
  const application = await prisma.adminAccessApplication.findUnique({
    where: { id: applicationId },
    include: applicationInclude,
  });
  if (!application) throw new NotFoundError("Demande d'accès", "APPLICATION_NOT_FOUND");
  return application;
}

function toDocumentView(
  document: ApplicationRecord["documents"][number],
  apiOrigin?: string,
): AccessApplicationDocumentView {
  const downloadUrl = document.storageKey && apiOrigin
    ? `${apiOrigin}/admin-access/documents/${document.id}/download?token=${encodeURIComponent(createDocumentDownloadToken(document.id))}`
    : undefined;
  return {
    id: document.id,
    requirementId: document.requirementId,
    name: document.name,
    ...(document.description ? { description: document.description } : {}),
    required: document.required,
    ...(document.fileName ? { fileName: document.fileName } : {}),
    ...(document.mimeType ? { mimeType: document.mimeType } : {}),
    ...(document.size !== null ? { size: document.size } : {}),
    status: document.status,
    ...(downloadUrl ? { downloadUrl } : {}),
    ...(document.reviewNote ? { reviewNote: document.reviewNote } : {}),
  };
}

function toApplicationView(
  application: ApplicationRecord,
  options: { includeDocuments?: boolean; apiOrigin?: string } = {},
): AccessApplicationView {
  const applicantName = application.professionalProfile
    ? `${application.professionalProfile.firstName} ${application.professionalProfile.lastName}`
    : application.applicantUser.profile?.displayName
      ?? application.applicantUser.email;
  const approvals = application.decisions
    .filter((decision) => (
      decision.type === "APPROVE"
      && decision.approvalRound === application.approvalRound
    ))
    .map((decision) => ({
      reviewerId: decision.reviewerId,
      reviewerName: decision.reviewerName,
      decidedAt: decision.decidedAt.toISOString(),
    }));

  return {
    id: application.id,
    kind: application.kind,
    accessType: application.accessType,
    applicantName,
    ...(application.institution ? { organizationName: application.institution.name } : {}),
    administrativeIdentifier: application.account?.administrativeIdentifier ?? "",
    status: application.status,
    submittedAt: application.submittedAt.toISOString(),
    updatedAt: application.updatedAt.toISOString(),
    approvals,
    requiredApprovals: application.requiredApprovals,
    documentCount: application.documents.filter((document) => document.storageKey).length,
    ...(options.includeDocuments
      ? {
          documents: application.documents.map((document) => (
            toDocumentView(document, options.apiOrigin)
          )),
        }
      : {}),
    ...(application.reviewNote ? { reviewNote: application.reviewNote } : {}),
    applicantEmail: application.applicantUser.email,
    phone: application.institution?.phone ?? application.professionalProfile?.phone ?? undefined,
    city: application.institution?.city ?? undefined,
    country: application.institution?.country ?? undefined,
    address: application.institution?.address ?? undefined,
    specialization: application.professionalProfile?.specialization ?? undefined,
    currentRole: application.professionalProfile?.currentRole ?? undefined,
    decisionHistory: application.decisions.map((decision) => ({
      type: decision.type,
      ...(decision.note ? { note: decision.note } : {}),
      reviewerName: decision.reviewerName,
      decidedAt: decision.decidedAt.toISOString(),
    })),
  };
}

async function reviewerFrom(userId: string): Promise<Reviewer> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true },
  });
  if (!user || user.deletedAt || user.status !== "ACTIVE") {
    throw new ForbiddenError("Le compte examinateur n'est pas actif.", "REVIEWER_INACTIVE");
  }
  return {
    id: user.id,
    name: user.profile?.displayName ?? user.email,
  };
}

async function activateApplication(
  tx: TransactionClient,
  application: ApplicationRecord,
  reviewer: Reviewer,
): Promise<void> {
  if (!application.account) {
    throw new ConflictError("Le compte administratif associé est introuvable.", "ADMIN_ACCOUNT_MISSING");
  }

  const roleName = roleNameFor(application.accessType);
  const role = await tx.role.upsert({
    where: { name: roleName },
    update: { description: ADMIN_ACCESS_CATALOG[application.accessType].label },
    create: {
      name: roleName,
      description: ADMIN_ACCESS_CATALOG[application.accessType].label,
    },
  });

  for (const permissionName of ADMIN_ACCESS_PERMISSIONS[application.accessType]) {
    const permission = await tx.permission.upsert({
      where: { name: permissionName },
      update: {},
      create: { name: permissionName },
    });
    await tx.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: role.id,
          permissionId: permission.id,
        },
      },
      update: {},
      create: {
        roleId: role.id,
        permissionId: permission.id,
      },
    });
  }

  await tx.userRole.upsert({
    where: {
      userId_roleId: {
        userId: application.applicantUserId,
        roleId: role.id,
      },
    },
    update: { grantedBy: reviewer.id },
    create: {
      userId: application.applicantUserId,
      roleId: role.id,
      grantedBy: reviewer.id,
    },
  });

  await tx.adminAccessAccount.update({
    where: { id: application.account.id },
    data: {
      status: "ACTIVE",
      activatedAt: new Date(),
      suspendedAt: null,
    },
  });
  if (application.institutionId) {
    await tx.adminInstitution.update({
      where: { id: application.institutionId },
      data: { status: "VERIFIED" },
    });
  }
  if (application.professionalProfile?.affiliation) {
    await tx.adminAffiliation.update({
      where: { id: application.professionalProfile.affiliation.id },
      data: {
        status: application.professionalProfile.affiliation.mode === "REGISTERED"
          ? "APPROVED"
          : "NOT_APPLICABLE",
      },
    });
  }
}

async function createInstitutionApplication(
  input: InstitutionApplicationInput,
  documents: StoredDocumentInput[],
  applicationId: string,
): Promise<ApplicationRecord> {
  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const username = identifierBase(input.administrativeIdentifier);

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: input.officialEmail,
        profile: {
          create: {
            username,
            displayName: `${input.representativeFirstName} ${input.representativeLastName}`,
            country: input.country,
          },
        },
        credentials: {
          create: { type: "PASSWORD", passwordHash },
        },
      },
    });
    const institution = await tx.adminInstitution.create({
      data: {
        accessType: input.accessType,
        name: input.organizationName,
        description: input.description,
        country: input.country,
        city: input.city,
        address: input.address,
        officialEmail: input.officialEmail,
        phone: input.phone,
        website: input.website || null,
        representativeUserId: user.id,
      },
    });
    await tx.adminAccessApplication.create({
      data: {
        id: applicationId,
        kind: "INSTITUTION",
        accessType: input.accessType,
        applicantUserId: user.id,
        institutionId: institution.id,
        documents: { create: documentCreateData(documents) },
      },
    });
    await tx.adminAccessAccount.create({
      data: {
        userId: user.id,
        applicationId,
        administrativeIdentifier: input.administrativeIdentifier,
        accessType: input.accessType,
        institutionId: institution.id,
      },
    });
    await tx.adminAccessAudit.create({
      data: {
        applicationId,
        actorUserId: user.id,
        action: "APPLICATION_SUBMITTED",
        metadata: jsonInput({ kind: "INSTITUTION", accessType: input.accessType }),
      },
    });
    await createNotification(tx, {
      applicationId,
      title: "Nouvelle demande institutionnelle",
      message: `${input.organizationName} a soumis une demande ${ADMIN_ACCESS_CATALOG[input.accessType].label} en attente de vérification.`,
      type: "ADMIN_ACCESS_APPLICATION_SUBMITTED",
      resource: input.organizationName,
      resourcePath: `/admin/verification?applicationId=${applicationId}`,
    });
    await createNotification(tx, {
      applicationId,
      ownerUserId: user.id,
      title: "Demande reçue",
      message: "Votre dossier a été transmis à HERITIA et attend une vérification.",
      type: "ADMIN_ACCESS_APPLICATION_RECEIVED",
      resource: input.organizationName,
    });

    return tx.adminAccessApplication.findUniqueOrThrow({
      where: { id: applicationId },
      include: applicationInclude,
    });
  });
}

async function createProfessionalApplication(
  input: ProfessionalApplicationInput,
  documents: StoredDocumentInput[],
  applicationId: string,
): Promise<ApplicationRecord> {
  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const username = identifierBase(input.administrativeIdentifier);
  const mode = input.affiliationMode.toUpperCase() as "REGISTERED" | "EXTERNAL" | "INDEPENDENT";

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: input.email,
        profile: {
          create: {
            username,
            displayName: `${input.firstName} ${input.lastName}`,
          },
        },
        credentials: {
          create: { type: "PASSWORD", passwordHash },
        },
      },
    });
    const profile = await tx.adminProfessionalProfile.create({
      data: {
        userId: user.id,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        specialization: input.specialization,
        currentRole: input.currentRole,
        experienceYears: input.experienceYears,
        qualifications: input.qualifications,
      },
    });
    await tx.adminAffiliation.create({
      data: {
        professionalProfileId: profile.id,
        institutionId: mode === "REGISTERED" ? input.institutionId : null,
        mode,
        externalInstitutionName: mode === "EXTERNAL" ? input.institutionName : null,
        status: mode === "REGISTERED" ? "PENDING" : "NOT_APPLICABLE",
      },
    });
    await tx.adminAccessApplication.create({
      data: {
        id: applicationId,
        kind: "PROFESSIONAL",
        accessType: input.accessType,
        applicantUserId: user.id,
        professionalProfileId: profile.id,
        documents: { create: documentCreateData(documents) },
      },
    });
    await tx.adminAccessAccount.create({
      data: {
        userId: user.id,
        applicationId,
        administrativeIdentifier: input.administrativeIdentifier,
        accessType: input.accessType,
        professionalProfileId: profile.id,
      },
    });
    await tx.adminAccessAudit.create({
      data: {
        applicationId,
        actorUserId: user.id,
        action: "APPLICATION_SUBMITTED",
        metadata: jsonInput({ kind: "PROFESSIONAL", accessType: input.accessType }),
      },
    });
    await createNotification(tx, {
      applicationId,
      title: "Nouvelle demande professionnelle",
      message: `${input.firstName} ${input.lastName} a soumis une demande ${ADMIN_ACCESS_CATALOG[input.accessType].label} en attente de vérification.`,
      type: "ADMIN_ACCESS_APPLICATION_SUBMITTED",
      resource: `${input.firstName} ${input.lastName}`,
      resourcePath: `/admin/verification?applicationId=${applicationId}`,
    });
    await createNotification(tx, {
      applicationId,
      ownerUserId: user.id,
      title: "Demande reçue",
      message: "Votre dossier a été transmis à HERITIA et attend une vérification.",
      type: "ADMIN_ACCESS_APPLICATION_RECEIVED",
      resource: `${input.firstName} ${input.lastName}`,
    });

    return tx.adminAccessApplication.findUniqueOrThrow({
      where: { id: applicationId },
      include: applicationInclude,
    });
  });
}

export const AdminAccessService = {
  async submitInstitution(input: {
    values: InstitutionApplicationInput;
    manifest: DocumentManifest;
    form: FormData;
  }): Promise<AccessApplicationView> {
    assertPublicRegistration(input.values.accessType, "INSTITUTION");
    await assertRegistrationUniqueness(
      input.values.officialEmail,
      input.values.administrativeIdentifier,
    );
    const applicationId = crypto.randomUUID();
    const documents = await storeApplicationDocuments({
      applicationId,
      form: input.form,
      manifest: input.manifest,
      requirements: DOCUMENT_REQUIREMENTS[input.values.accessType],
    });

    try {
      const application = await createInstitutionApplication(
        input.values,
        documents,
        applicationId,
      );
      return toApplicationView(application);
    } catch (error) {
      await cleanupApplicationDocuments(applicationId);
      if (isUniqueConstraintError(error)) {
        throw new ConflictError(
          "L'adresse e-mail ou l'identifiant administratif est déjà utilisé.",
          "ADMIN_ACCESS_CONFLICT",
        );
      }
      throw error;
    }
  },

  async submitProfessional(input: {
    values: ProfessionalApplicationInput;
    manifest: DocumentManifest;
    form: FormData;
  }): Promise<AccessApplicationView> {
    assertPublicRegistration(input.values.accessType, "PROFESSIONAL");
    await assertRegistrationUniqueness(
      input.values.email,
      input.values.administrativeIdentifier,
    );
    if (input.values.affiliationMode === "registered") {
      const institution = await prisma.adminInstitution.findFirst({
        where: { id: input.values.institutionId, status: "VERIFIED" },
        select: { id: true },
      });
      if (!institution) {
        throw new BadRequestError(
          "L'institution de rattachement n'existe pas ou n'est pas vérifiée.",
          "AFFILIATION_INSTITUTION_INVALID",
        );
      }
    }

    const applicationId = crypto.randomUUID();
    const documents = await storeApplicationDocuments({
      applicationId,
      form: input.form,
      manifest: input.manifest,
      requirements: DOCUMENT_REQUIREMENTS[input.values.accessType],
    });
    try {
      const application = await createProfessionalApplication(
        input.values,
        documents,
        applicationId,
      );
      return toApplicationView(application);
    } catch (error) {
      await cleanupApplicationDocuments(applicationId);
      if (isUniqueConstraintError(error)) {
        throw new ConflictError(
          "L'adresse e-mail ou l'identifiant administratif est déjà utilisé.",
          "ADMIN_ACCESS_CONFLICT",
        );
      }
      throw error;
    }
  },

  async searchInstitutions(query: string): Promise<{
    id: string;
    name: string;
    type: string;
    city: string;
    country: string;
    status: "VERIFIED";
  }[]> {
    const normalized = query.trim();
    if (normalized.length < 2) return [];
    const institutions = await prisma.adminInstitution.findMany({
      where: {
        status: "VERIFIED",
        OR: [
          { name: { contains: normalized, mode: "insensitive" } },
          { city: { contains: normalized, mode: "insensitive" } },
          { country: { contains: normalized, mode: "insensitive" } },
        ],
      },
      orderBy: { name: "asc" },
      take: 20,
    });
    return institutions.map((institution) => ({
      id: institution.id,
      name: institution.name,
      type: institution.accessType,
      city: institution.city,
      country: institution.country,
      status: "VERIFIED",
    }));
  },

  async getCurrentApplication(userId: string, apiOrigin: string): Promise<AccessApplicationView> {
    const application = await prisma.adminAccessApplication.findFirst({
      where: { applicantUserId: userId },
      include: applicationInclude,
      orderBy: { updatedAt: "desc" },
    });
    if (!application) throw new NotFoundError("Demande d'accès", "APPLICATION_NOT_FOUND");
    return toApplicationView(application, { includeDocuments: true, apiOrigin });
  },

  async listApplications(input: {
    query?: string;
    kind?: "INSTITUTION" | "PROFESSIONAL";
    status?: ApplicationRecord["status"];
    limit: number;
    offset: number;
    sort: "asc" | "desc";
  }): Promise<AccessApplicationView[]> {
    const where: Prisma.AdminAccessApplicationWhereInput = {
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.query
        ? {
            OR: [
              { account: { is: { administrativeIdentifier: { contains: input.query, mode: "insensitive" } } } },
              { institution: { is: { name: { contains: input.query, mode: "insensitive" } } } },
              { professionalProfile: { is: { firstName: { contains: input.query, mode: "insensitive" } } } },
              { professionalProfile: { is: { lastName: { contains: input.query, mode: "insensitive" } } } },
            ],
          }
        : {}),
    };
    const applications = await prisma.adminAccessApplication.findMany({
      where,
      include: applicationInclude,
      orderBy: { submittedAt: input.sort },
      take: input.limit,
      skip: input.offset,
    });
    return applications.map((application) => toApplicationView(application));
  },

  async getApplication(applicationId: string, apiOrigin: string): Promise<AccessApplicationView> {
    const application = await getApplicationRecord(applicationId);
    return toApplicationView(application, { includeDocuments: true, apiOrigin });
  },

  async reviewDocument(input: {
    applicationId: string;
    documentId: string;
    reviewerId: string;
    decision: DocumentDecisionInput;
    apiOrigin: string;
  }): Promise<AccessApplicationDocumentView> {
    const reviewer = await reviewerFrom(input.reviewerId);
    const document = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "admin_access_documents"
        WHERE "id" = ${input.documentId}
        FOR UPDATE
      `;
      const current = await tx.adminAccessDocument.findFirst({
        where: { id: input.documentId, applicationId: input.applicationId },
        include: { application: true },
      });
      if (!current) throw new NotFoundError("Justificatif", "DOCUMENT_NOT_FOUND");
      if (["ACTIVE", "REJECTED"].includes(current.application.status)) {
        throw new ConflictError("Cette demande ne peut plus être modifiée.", "APPLICATION_FINALIZED");
      }
      if (!current.storageKey) {
        throw new ConflictError("Aucun fichier n'a été transmis pour cette pièce.", "DOCUMENT_MISSING");
      }

      const nextStatus = input.decision.decision === "APPROVE"
        ? "APPROVED"
        : input.decision.decision === "REQUEST_REPLACEMENT"
          ? "REPLACEMENT_REQUIRED"
          : "REJECTED";
      await tx.adminDocumentDecision.create({
        data: {
          documentId: current.id,
          reviewerId: reviewer.id,
          reviewerName: reviewer.name,
          type: input.decision.decision,
          note: input.decision.note,
          reviewRound: current.reviewRound,
        },
      });
      const updated = await tx.adminAccessDocument.update({
        where: { id: current.id },
        data: {
          status: nextStatus,
          reviewNote: input.decision.note,
          ...(nextStatus === "REPLACEMENT_REQUIRED" ? { reviewRound: { increment: 1 } } : {}),
        },
      });
      if (nextStatus !== "APPROVED") {
        await tx.adminAccessApplication.update({
          where: { id: input.applicationId },
          data: {
            status: "REVISION_REQUIRED",
            reviewNote: input.decision.note,
            approvalRound: { increment: 1 },
          },
        });
        await createNotification(tx, {
          applicationId: input.applicationId,
          ownerUserId: current.application.applicantUserId,
          title: nextStatus === "REPLACEMENT_REQUIRED"
            ? "Document à remplacer"
            : "Document rejeté",
          message: input.decision.note
            ?? `Le document « ${current.name} » doit être remplacé avant la reprise de l'examen.`,
          type: `ADMIN_DOCUMENT_${nextStatus}`,
          category: "REVISION_REQUIRED",
          resourcePath: "/access-status",
        });
      }
      await tx.adminAccessAudit.create({
        data: {
          applicationId: input.applicationId,
          actorUserId: reviewer.id,
          action: `DOCUMENT_${input.decision.decision}`,
          metadata: jsonInput({ documentId: current.id, note: input.decision.note }),
        },
      });
      return updated;
    });

    return toDocumentView(document, input.apiOrigin);
  },

  async reviewApplication(input: {
    applicationId: string;
    reviewerId: string;
    decision: ApplicationDecisionInput;
  }): Promise<AccessApplicationView> {
    const reviewer = await reviewerFrom(input.reviewerId);
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "admin_access_applications"
        WHERE "id" = ${input.applicationId}
        FOR UPDATE
      `;
      const application = await tx.adminAccessApplication.findUnique({
        where: { id: input.applicationId },
        include: applicationInclude,
      });
      if (!application) throw new NotFoundError("Demande d'accès", "APPLICATION_NOT_FOUND");
      if (["ACTIVE", "REJECTED"].includes(application.status)) {
        throw new ConflictError("Cette demande a déjà reçu une décision finale.", "APPLICATION_FINALIZED");
      }

      if (input.decision.decision === "APPROVE") {
        const invalidRequiredDocument = application.documents.some((document) => (
          document.required && document.status !== "APPROVED"
        ));
        if (invalidRequiredDocument) {
          throw new ConflictError(
            "Toutes les pièces obligatoires doivent être approuvées avant la demande.",
            "REQUIRED_DOCUMENTS_NOT_APPROVED",
          );
        }
      }

      const duplicateDecision = application.decisions.some((decision) => (
        decision.reviewerId === reviewer.id
        && decision.type === input.decision.decision
        && decision.approvalRound === application.approvalRound
      ));
      if (duplicateDecision) {
        throw new ConflictError(
          "Cet administrateur a déjà enregistré cette décision pour le cycle actuel.",
          "DUPLICATE_REVIEW_DECISION",
        );
      }

      await tx.adminAccessDecision.create({
        data: {
          applicationId: application.id,
          reviewerId: reviewer.id,
          reviewerName: reviewer.name,
          type: input.decision.decision,
          note: input.decision.note,
          approvalRound: application.approvalRound,
        },
      });

      if (input.decision.decision === "APPROVE") {
        const currentApprovals = application.decisions.filter((decision) => (
          decision.type === "APPROVE"
          && decision.approvalRound === application.approvalRound
        )).length + 1;
        const isFullyApproved = currentApprovals >= application.requiredApprovals;
        await tx.adminAccessApplication.update({
          where: { id: application.id },
          data: {
            status: isFullyApproved ? "ACTIVE" : "UNDER_REVIEW",
            reviewNote: input.decision.note,
            reviewedAt: new Date(),
          },
        });
        if (isFullyApproved) {
          await activateApplication(tx, application, reviewer);
          await createNotification(tx, {
            applicationId: application.id,
            ownerUserId: application.applicantUserId,
            title: "Compte HERITIA activé",
            message: "Votre demande a reçu les validations requises. Votre espace administratif est actif.",
            type: "ADMIN_ACCESS_ACTIVATED",
          });
        }
      } else {
        const status = input.decision.decision === "REQUEST_REVISION"
          ? "REVISION_REQUIRED"
          : input.decision.decision === "REJECT"
            ? "REJECTED"
            : "SUSPENDED";
        await tx.adminAccessApplication.update({
          where: { id: application.id },
          data: {
            status,
            reviewNote: input.decision.note,
            reviewedAt: new Date(),
            ...(status === "REVISION_REQUIRED" ? { approvalRound: { increment: 1 } } : {}),
          },
        });
        if (application.account && status !== "REVISION_REQUIRED") {
          await tx.adminAccessAccount.update({
            where: { id: application.account.id },
            data: {
              status: status === "REJECTED" ? "REJECTED" : "SUSPENDED",
              suspendedAt: status === "SUSPENDED" ? new Date() : null,
            },
          });
        }
        await createNotification(tx, {
          applicationId: application.id,
          ownerUserId: application.applicantUserId,
          title: status === "REVISION_REQUIRED" ? "Corrections requises" : "Décision sur votre demande",
          message: input.decision.note ?? "Une décision a été enregistrée sur votre demande.",
          type: `ADMIN_ACCESS_${status}`,
        });
      }

      await tx.adminAccessAudit.create({
        data: {
          applicationId: application.id,
          actorUserId: reviewer.id,
          action: `APPLICATION_${input.decision.decision}`,
          metadata: jsonInput({
            approvalRound: application.approvalRound,
            note: input.decision.note,
          }),
        },
      });
    });

    return toApplicationView(await getApplicationRecord(input.applicationId));
  },

  async replaceDocument(input: {
    userId: string;
    documentId: string;
    file: File;
    apiOrigin: string;
  }): Promise<AccessApplicationDocumentView> {
    const document = await prisma.adminAccessDocument.findFirst({
      where: {
        id: input.documentId,
        application: { applicantUserId: input.userId },
      },
      include: { application: true },
    });
    if (!document) throw new NotFoundError("Justificatif", "DOCUMENT_NOT_FOUND");
    if (!["REPLACEMENT_REQUIRED", "REJECTED"].includes(document.status)) {
      throw new ConflictError(
        "Cette pièce ne fait pas l'objet d'une demande de remplacement.",
        "DOCUMENT_REPLACEMENT_NOT_ALLOWED",
      );
    }
    const requirement = DOCUMENT_REQUIREMENTS[document.application.accessType]
      .find((item) => item.id === document.requirementId);
    if (!requirement) {
      throw new ConflictError("La règle documentaire est introuvable.", "DOCUMENT_REQUIREMENT_MISSING");
    }
    const stored = await storeReplacementDocument({
      applicationId: document.applicationId,
      documentId: document.id,
      reviewRound: document.reviewRound,
      requirement,
      file: input.file,
    });
    const previousStorageKey = document.storageKey;
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.adminAccessDocument.update({
          where: { id: document.id },
          data: {
            ...stored,
            reviewNote: null,
          },
        });
        const remaining = await tx.adminAccessDocument.count({
          where: {
            applicationId: document.applicationId,
            id: { not: document.id },
            status: { in: ["REPLACEMENT_REQUIRED", "REJECTED"] },
          },
        });
        if (remaining === 0) {
          await tx.adminAccessApplication.update({
            where: { id: document.applicationId },
            data: { status: "SUBMITTED", reviewNote: null },
          });
        }
        await tx.adminAccessAudit.create({
          data: {
            applicationId: document.applicationId,
            actorUserId: input.userId,
            action: "DOCUMENT_REPLACED",
            metadata: jsonInput({ documentId: document.id }),
          },
        });
        await createNotificationRecord(tx, {
          targetUserId: "*",
          actor: "Candidat HERITIA",
          action: "a remplacé un document",
          resource: requirement.name,
          resourceId: document.applicationId,
          resourcePath: `/admin/verification?applicationId=${document.applicationId}`,
          workspaceId: "heritia-platform",
          workspaceName: "Administration HERITIA",
          category: "VERIFICATION",
          detail: "Le document corrigé est disponible pour une nouvelle vérification.",
        });
        await createNotification(tx, {
          applicationId: document.applicationId,
          ownerUserId: input.userId,
          title: "Document reçu",
          message: `Le document « ${requirement.name} » a été transmis pour une nouvelle vérification.`,
          type: "ADMIN_DOCUMENT_REPLACED",
          resource: requirement.name,
        });
        return next;
      });
      if (previousStorageKey) await removeStoredDocument(previousStorageKey);
      return toDocumentView(updated, input.apiOrigin);
    } catch (error) {
      if (stored.storageKey) await removeStoredDocument(stored.storageKey);
      throw error;
    }
  },

  async getDocumentForDownload(documentId: string) {
    const document = await prisma.adminAccessDocument.findUnique({
      where: { id: documentId },
      select: {
        storageKey: true,
        fileName: true,
        mimeType: true,
      },
    });
    const storageKey = document?.storageKey;
    const fileName = document?.fileName;
    const mimeType = document?.mimeType;
    if (!storageKey || !fileName || !mimeType) {
      throw new NotFoundError("Justificatif", "DOCUMENT_NOT_FOUND");
    }
    return { storageKey, fileName, mimeType };
  },

  async getAuthenticationContext(userId: string) {
    const account = await prisma.adminAccessAccount.findUnique({
      where: { userId },
      include: {
        institution: true,
        professionalProfile: true,
        application: true,
      },
    });
    if (!account) return null;
    const definition = ADMIN_ACCESS_CATALOG[account.accessType];
    const isActive = account.status === "ACTIVE";
    const permissions = isActive ? ADMIN_ACCESS_PERMISSIONS[account.accessType] : [];
    const workspaceId = account.institution?.id ?? `expert-${userId}`;
    const workspaceName = account.institution?.name
      ?? (account.professionalProfile
        ? `${account.professionalProfile.firstName} ${account.professionalProfile.lastName}`
        : "Espace HERITIA");
    return {
      administrativeIdentifier: account.administrativeIdentifier,
      accountStatus: account.status === "PENDING_APPROVAL"
        ? account.application.status
        : account.status,
      memberships: [{
        workspace: {
          id: workspaceId,
          type: definition.workspaceType,
          name: workspaceName,
          scope: account.institution ? `institution:${account.institution.id}` : `expert:${userId}`,
        },
        roles: [{
          id: `api-${account.accessType.toLocaleLowerCase("en")}`,
          name: definition.label,
          permissions,
        }],
        permissions,
      }],
    };
  },
};

export function requirementFor(
  accessType: AdminAccessType,
  requirementId: string,
): DocumentRequirement | undefined {
  return DOCUMENT_REQUIREMENTS[accessType].find((item) => item.id === requirementId);
}
