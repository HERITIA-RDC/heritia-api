ALTER TABLE "cultural_passports"
  ADD CONSTRAINT "cultural_passports_initials_fkey"
  FOREIGN KEY ("initials") REFERENCES "cultural_passport_sequences"("initials")
  ON DELETE RESTRICT ON UPDATE CASCADE;
