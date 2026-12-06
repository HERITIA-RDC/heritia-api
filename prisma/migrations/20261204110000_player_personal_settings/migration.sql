ALTER TABLE "profiles"
  ADD COLUMN "heritiaAvatarId" TEXT;

ALTER TABLE "player_profiles"
  ADD COLUMN "guardianAvatarId" TEXT,
  ADD COLUMN "notificationSoundEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "notificationEmailEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "notificationMessageEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "notificationInstitutionEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "reduceMotion" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "player_favorites" (
  "id" TEXT NOT NULL,
  "playerUserId" TEXT NOT NULL,
  "resourceKind" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "player_favorites_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "player_favorites_playerUserId_resourceKind_resourceId_key"
  ON "player_favorites"("playerUserId", "resourceKind", "resourceId");
CREATE INDEX "player_favorites_playerUserId_createdAt_idx"
  ON "player_favorites"("playerUserId", "createdAt");
ALTER TABLE "player_favorites" ADD CONSTRAINT "player_favorites_playerUserId_fkey"
  FOREIGN KEY ("playerUserId") REFERENCES "player_profiles"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "player_journey_events" (
  "id" TEXT NOT NULL,
  "playerUserId" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "expeditionId" TEXT NOT NULL,
  "stepId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "player_journey_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "player_journey_events_playerUserId_eventKey_key"
  ON "player_journey_events"("playerUserId", "eventKey");
CREATE INDEX "player_journey_events_playerUserId_createdAt_idx"
  ON "player_journey_events"("playerUserId", "createdAt");
CREATE INDEX "player_journey_events_expeditionId_idx"
  ON "player_journey_events"("expeditionId");
ALTER TABLE "player_journey_events" ADD CONSTRAINT "player_journey_events_playerUserId_fkey"
  FOREIGN KEY ("playerUserId") REFERENCES "player_profiles"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
