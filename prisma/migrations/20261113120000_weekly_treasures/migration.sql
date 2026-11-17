CREATE TABLE "weekly_treasures" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "workspaceName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "story" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "sourceDate" TEXT NOT NULL,
    "sourcePlace" TEXT NOT NULL,
    "sourceReference" TEXT NOT NULL,
    "linkedArticleSlug" TEXT,
    "weekStart" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "weekly_treasures_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "weekly_treasures_authorId_weekStart_key" ON "weekly_treasures"("authorId", "weekStart");
CREATE INDEX "weekly_treasures_status_weekStart_idx" ON "weekly_treasures"("status", "weekStart");

ALTER TABLE "weekly_treasures" ADD CONSTRAINT "weekly_treasures_authorId_fkey"
  FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
