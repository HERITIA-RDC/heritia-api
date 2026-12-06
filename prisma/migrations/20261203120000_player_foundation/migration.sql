-- CreateEnum
CREATE TYPE "PlayerProfileType" AS ENUM ('INDEPENDENT', 'PUPIL', 'STUDENT');

-- CreateEnum
CREATE TYPE "PlayerMode" AS ENUM ('EXPLORER', 'PLAYER');

-- CreateEnum
CREATE TYPE "PlayerAffiliationStatus" AS ENUM ('DECLARED', 'VERIFIED', 'REVOKED');

-- CreateEnum
CREATE TYPE "PlayerDocumentStatus" AS ENUM ('PENDING_REVIEW', 'VERIFIED', 'REVISION_REQUIRED', 'REJECTED');

-- CreateTable
CREATE TABLE "player_profiles" (
    "userId" TEXT NOT NULL,
    "type" "PlayerProfileType" NOT NULL,
    "mode" "PlayerMode" NOT NULL DEFAULT 'EXPLORER',
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "birthDate" TIMESTAMP(3),
    "sex" TEXT,
    "country" TEXT,
    "experiencePoints" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "player_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "player_registrations" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "otpHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "resendAvailableAt" TIMESTAMP(3) NOT NULL,
    "attemptsRemaining" INTEGER NOT NULL DEFAULT 5,
    "verifiedAt" TIMESTAMP(3),
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_affiliations" (
    "id" TEXT NOT NULL,
    "playerUserId" TEXT NOT NULL,
    "institutionId" TEXT,
    "declaredInstitutionName" TEXT NOT NULL,
    "declaredInstitutionCity" TEXT,
    "status" "PlayerAffiliationStatus" NOT NULL DEFAULT 'DECLARED',
    "educationLevel" TEXT,
    "className" TEXT,
    "studyField" TEXT,
    "faculty" TEXT,
    "program" TEXT,
    "academicYear" TEXT,
    "studentNumber" TEXT,
    "reviewerId" TEXT,
    "reviewNote" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "player_affiliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_documents" (
    "id" TEXT NOT NULL,
    "affiliationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "status" "PlayerDocumentStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "player_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_affiliation_decisions" (
    "id" TEXT NOT NULL,
    "affiliationId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_affiliation_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "player_profiles_type_mode_idx" ON "player_profiles"("type", "mode");

-- CreateIndex
CREATE INDEX "player_registrations_email_expiresAt_idx" ON "player_registrations"("email", "expiresAt");

-- CreateIndex
CREATE INDEX "player_affiliations_institutionId_status_idx" ON "player_affiliations"("institutionId", "status");

-- CreateIndex
CREATE INDEX "player_affiliations_playerUserId_status_idx" ON "player_affiliations"("playerUserId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "player_documents_affiliationId_kind_key" ON "player_documents"("affiliationId", "kind");

-- CreateIndex
CREATE INDEX "player_affiliation_decisions_affiliationId_createdAt_idx" ON "player_affiliation_decisions"("affiliationId", "createdAt");

-- AddForeignKey
ALTER TABLE "player_profiles" ADD CONSTRAINT "player_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_registrations" ADD CONSTRAINT "player_registrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_affiliations" ADD CONSTRAINT "player_affiliations_playerUserId_fkey" FOREIGN KEY ("playerUserId") REFERENCES "player_profiles"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_affiliations" ADD CONSTRAINT "player_affiliations_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "admin_institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_affiliations" ADD CONSTRAINT "player_affiliations_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_documents" ADD CONSTRAINT "player_documents_affiliationId_fkey" FOREIGN KEY ("affiliationId") REFERENCES "player_affiliations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_affiliation_decisions" ADD CONSTRAINT "player_affiliation_decisions_affiliationId_fkey" FOREIGN KEY ("affiliationId") REFERENCES "player_affiliations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Un joueur ne peut avoir qu'un rattachement non révoqué à la fois.
CREATE UNIQUE INDEX "player_affiliations_one_active_per_player"
  ON "player_affiliations"("playerUserId") WHERE "status" <> 'REVOKED';

INSERT INTO "permissions" ("id", "name", "description")
SELECT 'player-review-permission', 'players.review', 'Examiner les affiliations des joueurs'
WHERE NOT EXISTS (SELECT 1 FROM "permissions" WHERE "name" = 'players.review');

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r CROSS JOIN "permissions" p
WHERE r."name" IN ('HERITIA_ADMIN', 'SCHOOL_ADMIN', 'UNIVERSITY_ADMIN')
  AND p."name" = 'players.review'
ON CONFLICT DO NOTHING;
