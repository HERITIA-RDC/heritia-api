CREATE TABLE "cultural_passport_sequences" (
    "initials" TEXT NOT NULL PRIMARY KEY,
    "lastNumber" INTEGER NOT NULL,
    CONSTRAINT "cultural_passport_sequences_initials_check" CHECK ("initials" ~ '^[A-Z]{2}$'),
    CONSTRAINT "cultural_passport_sequences_number_check" CHECK ("lastNumber" BETWEEN 1 AND 9999)
);

CREATE TABLE "cultural_passports" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "passportNumber" TEXT NOT NULL,
    "initials" TEXT NOT NULL,
    "sequenceNumber" INTEGER NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "cultural_passports_format_check" CHECK (
      "passportNumber" = "initials" || lpad("sequenceNumber"::TEXT, 4, '0') || '-H'
      AND "initials" ~ '^[A-Z]{2}$'
      AND "sequenceNumber" BETWEEN 1 AND 9999
    ),
    CONSTRAINT "cultural_passports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "cultural_passports_userId_key" ON "cultural_passports"("userId");
CREATE UNIQUE INDEX "cultural_passports_passportNumber_key" ON "cultural_passports"("passportNumber");
CREATE UNIQUE INDEX "cultural_passports_initials_sequenceNumber_key" ON "cultural_passports"("initials", "sequenceNumber");

CREATE FUNCTION prevent_cultural_passport_reassignment() RETURNS trigger AS $$
BEGIN
  IF OLD."userId" IS DISTINCT FROM NEW."userId"
    OR OLD."passportNumber" IS DISTINCT FROM NEW."passportNumber"
    OR OLD."initials" IS DISTINCT FROM NEW."initials"
    OR OLD."sequenceNumber" IS DISTINCT FROM NEW."sequenceNumber"
    OR OLD."issuedAt" IS DISTINCT FROM NEW."issuedAt" THEN
    RAISE EXCEPTION 'Un passeport culturel délivré est immuable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER cultural_passport_immutable
BEFORE UPDATE ON "cultural_passports"
FOR EACH ROW EXECUTE FUNCTION prevent_cultural_passport_reassignment();
