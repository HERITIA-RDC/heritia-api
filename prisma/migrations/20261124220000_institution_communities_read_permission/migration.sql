-- Le fournisseur de données des tableaux de bord charge le contexte
-- communautaire de l'espace actif. La lecture reste filtrée par institution.
INSERT INTO "permissions" ("id", "name", "description")
VALUES (
  'institution_communities_read',
  'communities.read',
  'Consulter le contexte communautaire de son espace'
)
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
AND permission."name" = 'communities.read'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
