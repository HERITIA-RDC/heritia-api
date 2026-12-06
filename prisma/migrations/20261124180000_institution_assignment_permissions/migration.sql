-- Les interfaces institutionnelles chargent les affectations avec la messagerie.
-- Ces permissions permettent ce chargement tout en conservant le périmètre
-- de lecture limité à l'institution dans les routes d'administration.
INSERT INTO "permissions" ("id", "name", "description")
VALUES
  ('institution_assignments_read', 'assignments.read', 'Consulter les affectations'),
  ('institution_assignments_update', 'assignments.update', 'Mettre à jour les affectations')
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "roles" AS role
CROSS JOIN "permissions" AS permission
WHERE role."name" IN (
  'SCHOOL_ADMIN',
  'UNIVERSITY_ADMIN',
  'MUSEUM_ADMIN',
  'NATIONAL_PARK_ADMIN',
  'COMMUNITY_ADMIN'
)
AND permission."name" IN ('assignments.read', 'assignments.update')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
