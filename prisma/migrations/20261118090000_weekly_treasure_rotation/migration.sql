-- Une archive ne doit plus bloquer la création d'un nouveau trésor pendant la même semaine.
DROP INDEX IF EXISTS "weekly_treasures_authorId_weekStart_key";

-- Un auteur conserve toutefois un seul trésor actif (brouillon ou publié) par semaine.
CREATE UNIQUE INDEX "weekly_treasures_authorId_weekStart_active_key"
ON "weekly_treasures" ("authorId", "weekStart")
WHERE "status" IN ('DRAFT', 'PUBLISHED');
