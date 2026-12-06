ALTER TABLE "player_affiliation_decisions"
  ADD CONSTRAINT "player_affiliation_decisions_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
