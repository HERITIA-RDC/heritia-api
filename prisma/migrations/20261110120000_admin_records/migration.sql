-- CreateTable
CREATE TABLE "admin_records" (
    "id" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "workspaceId" TEXT,
    "ownerUserId" TEXT,
    "status" TEXT,
    "data" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_settings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_records_domain_workspaceId_idx" ON "admin_records"("domain", "workspaceId");

-- CreateIndex
CREATE INDEX "admin_records_domain_ownerUserId_idx" ON "admin_records"("domain", "ownerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_settings_userId_workspaceId_key" ON "workspace_settings"("userId", "workspaceId");
