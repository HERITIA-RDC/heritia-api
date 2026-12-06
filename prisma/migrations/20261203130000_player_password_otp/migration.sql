ALTER TABLE "password_resets"
  ADD COLUMN "otpHash" TEXT,
  ADD COLUMN "attemptsRemaining" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "resendAvailableAt" TIMESTAMP(3),
  ADD COLUMN "resetGrantHash" TEXT,
  ADD COLUMN "grantExpiresAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "password_resets_resetGrantHash_key"
  ON "password_resets"("resetGrantHash");
