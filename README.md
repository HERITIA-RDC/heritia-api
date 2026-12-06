# Heritia API

Documentation détaillée :
[images et conteneurs Docker](docs/DOCKER_IMAGES_ET_CONTENEURS.md).

Contrats de l'espace personnel :
[profil, Gardien, favoris, parcours et sessions](docs/PERSONAL_SPACE_API.md).
Le [numéro officiel du Passeport culturel](docs/CULTURAL_PASSPORT_API.md) décrit
l'attribution, la recherche administrateur et la reprise des joueurs existants.
Le dossier `heritia-docs/17-technique/reliability` rassemble la carte des
dépendances, les incidents et les procédures d'exploitation.

API REST modulaire pour la plateforme Heritia — heritage, culture et communauté.

**Stack:** Node.js · TypeScript · Express · Prisma v7 · PostgreSQL · Docker

---

## Démarrage rapide

### Prérequis
- Node.js 20+
- Docker Desktop

### 1. Installation

```bash
npm install
cp .env.example .env
# Remplir les valeurs dans .env
```

### 2. Base documentaire centrale

La base définie dans `heritia-docs/17-technique/database` doit être démarrée en
premier. Elle crée le réseau privé Docker `heritia-content`.

```bash
cd ../heritia-docs/17-technique/database
docker compose up -d
```

### 3. Base API et services Docker

```bash
# Démarrer seulement PostgreSQL en dev
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres

# Vérifier que postgres est up
docker compose ps
```

### 4. Migrations & client Prisma

```bash
# Générer le client Prisma v7 (dans src/generated/prisma/)
npm run db:generate

# Créer et appliquer les migrations
npm run db:migrate

# Seed : rôles, permissions, admin dev
npm run db:seed
```

### 5. Lancer l'API

```bash
# Développement (hot-reload)
npm run dev

# Production
npm run build && npm start
```

L'API est disponible sur `http://localhost:3001`. PostgreSQL est exposé sur
`localhost:5433` par défaut afin d'éviter les conflits avec une installation locale.
`/health` vérifie que le processus HTTP répond ; `/ready` vérifie aussi la base API.
Le contrôle Docker utilise `/ready`.

---

## Commandes utiles

| Commande | Description |
|---|---|
| `npm run dev` | Dev avec hot-reload |
| `npm run build` | Compile TypeScript |
| `npm run typecheck` | Vérifie les types sans compiler |
| `npm run db:generate` | Génère le client Prisma v7 |
| `npm run db:migrate` | Crée + applique les migrations (dev) |
| `npm run db:migrate:prod` | Applique les migrations (prod) |
| `npm run db:studio` | Ouvre Prisma Studio |
| `npm run db:seed` | Insère les données de base |
| `npm run content:backfill` | Migre les anciennes contributions vers la base Docs |
| `npm test` | Vérifie les contrats et transitions éditoriales |

---

## Docker en production

```bash
# Build + démarrer tout (API + PostgreSQL)
docker compose up -d --build

# Logs
docker compose logs -f api

# Appliquer les migrations en prod
docker compose exec api npx prisma migrate deploy

# Arrêter
docker compose down
```

---

## Structure du projet

```
src/
├── config/
│   └── env.ts              # Validation des env vars avec Zod
├── database/
│   └── seed.ts             # Données initiales
├── generated/
│   └── prisma/             # Client Prisma v7 généré (gitignored)
├── lib/
│   ├── prisma.ts           # Singleton Prisma + Driver Adapter
│   └── jwt.ts              # Helpers access/refresh tokens
├── middlewares/
│   ├── authenticate.ts     # Vérification Bearer token
│   └── errorHandler.ts     # Gestion centralisée des erreurs
├── modules/
│   └── auth/
│       ├── auth.schema.ts      # Validation Zod (DTOs)
│       ├── auth.service.ts     # Logique métier
│       ├── auth.controller.ts  # Handlers Express
│       └── auth.routes.ts      # Routes Express
├── utils/
│   ├── errors.ts           # Classes d'erreurs HTTP
│   └── response.ts         # Format de réponse uniforme
├── app.ts                  # Configuration Express
└── server.ts               # Point d'entrée + graceful shutdown
```

---

## Routes d'authentification

| Méthode | Route | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | — | Inscription |
| `POST` | `/api/v1/auth/login` | — | Connexion |
| `POST` | `/api/v1/auth/refresh` | — | Renouveler les tokens |
| `POST` | `/api/v1/auth/logout` | — | Déconnexion |
| `POST` | `/api/v1/auth/verify-email` | — | Vérifier l'email |
| `POST` | `/api/v1/auth/forgot-password` | — | Demander un reset |
| `POST` | `/api/v1/auth/reset-password` | — | Nouveau mot de passe |
| `GET` | `/api/v1/auth/me` | Bearer | Profil connecté |
| `GET` | `/health` | — | Health check |

## Contenus centralisés

Les routes `/api/v1/admin/contributions` et `/api/v1/admin/expeditions`
écrivent directement dans la base documentaire. Les ressources publiques sont
exposées sans authentification :

| Méthode | Route | Contenu |
|---|---|---|
| `GET` | `/api/v1/content/contributions` | Contributions publiées sur `WEB` |
| `GET` | `/api/v1/content/contributions/{idOuSlug}` | Publication précise |
| `GET` | `/api/v1/content/expeditions` | Expéditions publiées |
| `GET` | `/api/v1/content/resources/{domain}` | Articles, musée, parcs, Explorer ou chronologie publiés |

Les brouillons, révisions, rejets, archives et notes internes ne sont jamais
retournés par ces routes publiques.

---

## Postman

Importer les deux fichiers depuis `postman/` :
1. `Heritia-API.postman_collection.json`
2. `Heritia.postman_environment.json`

Sélectionner l'environnement **Heritia Local**. Les tokens sont sauvegardés automatiquement après login/register.
