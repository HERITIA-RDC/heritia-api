# Module Admin Access

Ce module complète le backend central `heritia-api`. Il réutilise les utilisateurs,
credentials, sessions, rôles et permissions existants. Il ne crée pas de système
d'authentification parallèle.

## Endpoints

| Méthode | Route | Accès | Rôle |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin-access/institutions?query=` | Public, limité | Recherche des institutions vérifiées |
| `GET` | `/api/v1/admin-access/document-requirements/:accessType` | Public | Référentiel documentaire serveur |
| `POST` | `/api/v1/admin-access/registrations/institution` | Public, limité | Inscription d'une institution |
| `POST` | `/api/v1/admin-access/registrations/professional` | Public, limité | Inscription d'un professionnel |
| `GET` | `/api/v1/admin-access/me/application` | Authentifié | Suivi du dossier courant |
| `POST` | `/api/v1/admin-access/me/application/documents/:documentId/replacement` | Propriétaire | Remplacement demandé d'une pièce |
| `GET` | `/api/v1/admin-access/applications` | `verification.read` | Liste filtrée des dossiers |
| `GET` | `/api/v1/admin-access/applications/:applicationId` | `verification.read` | Détail d'un dossier |
| `POST` | `/api/v1/admin-access/applications/:applicationId/documents/:documentId/decisions` | `verification.review` | Décision sur une pièce |
| `POST` | `/api/v1/admin-access/applications/:applicationId/decisions` | `verification.review` | Décision sur un dossier |
| `GET` | `/api/v1/admin-access/documents/:documentId/download?token=` | Lien signé, 5 minutes | Consultation privée d'une pièce |

`ADMIN` conserve le contournement d'autorisation déjà prévu par
`requirePermission`. Tous les autres comptes sont vérifiés en base.

## Contrat d'inscription

Les deux routes d'inscription attendent un `multipart/form-data` conforme au
service de `heritia-admin` :

- les champs textuels du formulaire ;
- `administrativeIdentifier` au format `nom-autorise.heritia.org` ;
- `documentManifest`, un tableau JSON ;
- les fichiers sous `documents.<requirementId>`.

Formats autorisés : PDF, JPG et PNG. La limite est de 10 Mo par fichier. Le type
réel est vérifié avec la signature binaire, puis une empreinte SHA-256 est
conservée. Les fichiers sont enregistrés dans un stockage privé persistant et
ne sont jamais servis par `express.static`.

## Workflow

1. Une soumission crée, dans une transaction, l'utilisateur, son credential
   haché, le profil, le compte administratif en attente, le dossier et ses pièces.
2. Les pièces obligatoires doivent être approuvées avant le dossier.
3. Deux administrateurs distincts doivent approuver le cycle courant.
4. L'approbation finale active atomiquement le compte, l'institution ou
   l'affiliation, puis attribue le rôle et ses permissions.
5. Une demande de correction ouvre un nouveau cycle et invalide les anciennes
   approbations pour le calcul courant, tout en conservant l'historique.

Les transitions sont verrouillées avec `SELECT ... FOR UPDATE` afin d'empêcher
deux approbations concurrentes d'activer prématurément un compte.

## Matrice des catégories

| Type | Famille | Espace |
| --- | --- | --- |
| `HERITIA_ADMIN` | Central, non public | `HERITIA` |
| `SCHOOL_ADMIN` | Institution | `SCHOOL` |
| `UNIVERSITY_ADMIN` | Institution | `UNIVERSITY` |
| `MUSEUM_ADMIN` | Institution | `MUSEUM` |
| `NATIONAL_PARK_ADMIN` | Institution | `NATIONAL_PARK` |
| `COMMUNITY_ADMIN` | Institution | `COMMUNITY` |
| `TEACHER` | Professionnel | `EXPERT` |
| `RESEARCHER` | Professionnel | `EXPERT` |
| `HISTORIAN` | Professionnel | `EXPERT` |
| `ARCHAEOLOGIST` | Professionnel | `EXPERT` |
| `HERITAGE_PROFESSIONAL` | Professionnel | `EXPERT` |
| `READING_PROFESSIONAL` | Professionnel | `EXPERT` |
| `HISTORY_CULTURE_PROFESSIONAL` | Professionnel | `EXPERT` |

Le catalogue et la matrice de permissions sont centralisés dans
`admin-access.catalog.ts`. Le référentiel des pièces est centralisé dans
`document-requirements.ts`.

## Migration et déploiement

La migration versionnée est
`prisma/migrations/20261121152000_admin_access/migration.sql`.

```powershell
npm run db:migrate:prod
```

Cette commande doit être exécutée dans un environnement contrôlé avec une
base accessible. Le module ne nécessite ni `prisma db push` ni
`prisma migrate reset`.

Variables supplémentaires :

```text
ADMIN_ACCESS_DOCUMENT_STORAGE_DIR=storage/admin-access
PUBLIC_API_URL=https://api.example.org
```

Le volume Docker `heritia_admin_access_documents` conserve les justificatifs
entre les redéploiements.
