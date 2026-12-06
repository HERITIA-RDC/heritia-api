ALTER TABLE "profiles" ADD COLUMN "profileImageKind" TEXT;

UPDATE "profiles"
SET "profileImageKind" = 'PHOTO'
WHERE "avatarUrl" IS NOT NULL;
