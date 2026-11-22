-- Types métier du module Admin Access.
CREATE TYPE "AdminAccessKind" AS ENUM ('INSTITUTION', 'PROFESSIONAL');
CREATE TYPE "AdminAccessType" AS ENUM (
  'HERITIA_ADMIN',
  'SCHOOL_ADMIN',
  'UNIVERSITY_ADMIN',
  'MUSEUM_ADMIN',
  'NATIONAL_PARK_ADMIN',
  'COMMUNITY_ADMIN',
  'TEACHER',
  'RESEARCHER',
  'HISTORIAN',
  'ARCHAEOLOGIST',
  'HERITAGE_PROFESSIONAL',
  'READING_PROFESSIONAL',
  'HISTORY_CULTURE_PROFESSIONAL'
);
CREATE TYPE "AdminAccessApplicationStatus" AS ENUM (
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'REVISION_REQUIRED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
  'ACTIVE'
);
CREATE TYPE "AdminAccessAccountStatus" AS ENUM (
  'PENDING_APPROVAL',
  'ACTIVE',
  'SUSPENDED',
  'REJECTED'
);
CREATE TYPE "AdminInstitutionStatus" AS ENUM ('PENDING', 'VERIFIED', 'SUSPENDED');
CREATE TYPE "AdminDocumentStatus" AS ENUM (
  'MISSING',
  'UPLOADED',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'REPLACEMENT_REQUIRED'
);
CREATE TYPE "AdminAccessDecisionType" AS ENUM (
  'APPROVE',
  'REQUEST_REVISION',
  'REJECT',
  'SUSPEND'
);
CREATE TYPE "AdminDocumentDecisionType" AS ENUM (
  'APPROVE',
  'REQUEST_REPLACEMENT',
  'REJECT'
);
CREATE TYPE "AdminAffiliationMode" AS ENUM ('REGISTERED', 'EXTERNAL', 'INDEPENDENT');
CREATE TYPE "AdminAffiliationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'NOT_APPLICABLE');

CREATE TABLE "admin_institutions" (
  "id" TEXT NOT NULL,
  "accessType" "AdminAccessType" NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "country" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "officialEmail" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "website" TEXT,
  "status" "AdminInstitutionStatus" NOT NULL DEFAULT 'PENDING',
  "representativeUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "admin_institutions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_professional_profiles" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "specialization" TEXT NOT NULL,
  "currentRole" TEXT NOT NULL,
  "experienceYears" INTEGER NOT NULL,
  "qualifications" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "admin_professional_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_affiliations" (
  "id" TEXT NOT NULL,
  "professionalProfileId" TEXT NOT NULL,
  "institutionId" TEXT,
  "mode" "AdminAffiliationMode" NOT NULL,
  "externalInstitutionName" TEXT,
  "status" "AdminAffiliationStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "admin_affiliations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_access_applications" (
  "id" TEXT NOT NULL,
  "kind" "AdminAccessKind" NOT NULL,
  "accessType" "AdminAccessType" NOT NULL,
  "applicantUserId" TEXT NOT NULL,
  "institutionId" TEXT,
  "professionalProfileId" TEXT,
  "status" "AdminAccessApplicationStatus" NOT NULL DEFAULT 'SUBMITTED',
  "requiredApprovals" INTEGER NOT NULL DEFAULT 2,
  "approvalRound" INTEGER NOT NULL DEFAULT 1,
  "reviewNote" TEXT,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "admin_access_applications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_access_accounts" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "administrativeIdentifier" TEXT NOT NULL,
  "accessType" "AdminAccessType" NOT NULL,
  "status" "AdminAccessAccountStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "institutionId" TEXT,
  "professionalProfileId" TEXT,
  "activatedAt" TIMESTAMP(3),
  "suspendedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "admin_access_accounts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_access_documents" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "requirementId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "required" BOOLEAN NOT NULL DEFAULT true,
  "fileName" TEXT,
  "mimeType" TEXT,
  "size" INTEGER,
  "sha256" TEXT,
  "storageKey" TEXT,
  "status" "AdminDocumentStatus" NOT NULL DEFAULT 'MISSING',
  "reviewNote" TEXT,
  "reviewRound" INTEGER NOT NULL DEFAULT 1,
  "uploadedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "admin_access_documents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_access_decisions" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "reviewerName" TEXT NOT NULL,
  "type" "AdminAccessDecisionType" NOT NULL,
  "note" TEXT,
  "approvalRound" INTEGER NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "admin_access_decisions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_document_decisions" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "reviewerName" TEXT NOT NULL,
  "type" "AdminDocumentDecisionType" NOT NULL,
  "note" TEXT,
  "reviewRound" INTEGER NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "admin_document_decisions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_access_audits" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT,
  "actorUserId" TEXT,
  "action" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "admin_access_audits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "admin_institutions_status_name_idx" ON "admin_institutions"("status", "name");
CREATE INDEX "admin_institutions_accessType_status_idx" ON "admin_institutions"("accessType", "status");
CREATE UNIQUE INDEX "admin_professional_profiles_userId_key" ON "admin_professional_profiles"("userId");
CREATE UNIQUE INDEX "admin_affiliations_professionalProfileId_key" ON "admin_affiliations"("professionalProfileId");
CREATE INDEX "admin_affiliations_institutionId_status_idx" ON "admin_affiliations"("institutionId", "status");
CREATE INDEX "admin_access_applications_status_submittedAt_idx" ON "admin_access_applications"("status", "submittedAt");
CREATE INDEX "admin_access_applications_kind_accessType_status_idx" ON "admin_access_applications"("kind", "accessType", "status");
CREATE INDEX "admin_access_applications_applicantUserId_updatedAt_idx" ON "admin_access_applications"("applicantUserId", "updatedAt");
CREATE UNIQUE INDEX "admin_access_accounts_userId_key" ON "admin_access_accounts"("userId");
CREATE UNIQUE INDEX "admin_access_accounts_applicationId_key" ON "admin_access_accounts"("applicationId");
CREATE UNIQUE INDEX "admin_access_accounts_administrativeIdentifier_key" ON "admin_access_accounts"("administrativeIdentifier");
CREATE UNIQUE INDEX "admin_access_accounts_professionalProfileId_key" ON "admin_access_accounts"("professionalProfileId");
CREATE INDEX "admin_access_accounts_status_accessType_idx" ON "admin_access_accounts"("status", "accessType");
CREATE UNIQUE INDEX "admin_access_documents_applicationId_requirementId_key" ON "admin_access_documents"("applicationId", "requirementId");
CREATE INDEX "admin_access_documents_applicationId_status_idx" ON "admin_access_documents"("applicationId", "status");
CREATE UNIQUE INDEX "admin_access_decisions_applicationId_reviewerId_type_approvalRound_key" ON "admin_access_decisions"("applicationId", "reviewerId", "type", "approvalRound");
CREATE INDEX "admin_access_decisions_applicationId_approvalRound_type_idx" ON "admin_access_decisions"("applicationId", "approvalRound", "type");
CREATE UNIQUE INDEX "admin_document_decisions_documentId_reviewerId_type_reviewRound_key" ON "admin_document_decisions"("documentId", "reviewerId", "type", "reviewRound");
CREATE INDEX "admin_document_decisions_documentId_reviewRound_idx" ON "admin_document_decisions"("documentId", "reviewRound");
CREATE INDEX "admin_access_audits_applicationId_createdAt_idx" ON "admin_access_audits"("applicationId", "createdAt");
CREATE INDEX "admin_access_audits_actorUserId_createdAt_idx" ON "admin_access_audits"("actorUserId", "createdAt");

ALTER TABLE "admin_institutions"
  ADD CONSTRAINT "admin_institutions_representativeUserId_fkey"
  FOREIGN KEY ("representativeUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_professional_profiles"
  ADD CONSTRAINT "admin_professional_profiles_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_affiliations"
  ADD CONSTRAINT "admin_affiliations_professionalProfileId_fkey"
  FOREIGN KEY ("professionalProfileId") REFERENCES "admin_professional_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_affiliations"
  ADD CONSTRAINT "admin_affiliations_institutionId_fkey"
  FOREIGN KEY ("institutionId") REFERENCES "admin_institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_access_applications"
  ADD CONSTRAINT "admin_access_applications_applicantUserId_fkey"
  FOREIGN KEY ("applicantUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_access_applications"
  ADD CONSTRAINT "admin_access_applications_institutionId_fkey"
  FOREIGN KEY ("institutionId") REFERENCES "admin_institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_access_applications"
  ADD CONSTRAINT "admin_access_applications_professionalProfileId_fkey"
  FOREIGN KEY ("professionalProfileId") REFERENCES "admin_professional_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_access_accounts"
  ADD CONSTRAINT "admin_access_accounts_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_access_accounts"
  ADD CONSTRAINT "admin_access_accounts_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "admin_access_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_access_accounts"
  ADD CONSTRAINT "admin_access_accounts_institutionId_fkey"
  FOREIGN KEY ("institutionId") REFERENCES "admin_institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_access_accounts"
  ADD CONSTRAINT "admin_access_accounts_professionalProfileId_fkey"
  FOREIGN KEY ("professionalProfileId") REFERENCES "admin_professional_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_access_documents"
  ADD CONSTRAINT "admin_access_documents_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "admin_access_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_access_decisions"
  ADD CONSTRAINT "admin_access_decisions_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "admin_access_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_access_decisions"
  ADD CONSTRAINT "admin_access_decisions_reviewerId_fkey"
  FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_document_decisions"
  ADD CONSTRAINT "admin_document_decisions_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "admin_access_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_document_decisions"
  ADD CONSTRAINT "admin_document_decisions_reviewerId_fkey"
  FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_access_audits"
  ADD CONSTRAINT "admin_access_audits_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "admin_access_applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "admin_access_audits"
  ADD CONSTRAINT "admin_access_audits_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
