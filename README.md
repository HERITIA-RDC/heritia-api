# HERITIA API

Documentation détaillée :
[images et conteneurs Docker](docs/DOCKER_IMAGES_ET_CONTENEURS.md).

Contrats de l'espace personnel :
[profil, Gardien, favoris, parcours et sessions](docs/PERSONAL_SPACE_API.md).
Le [numéro officiel du Passeport culturel](docs/CULTURAL_PASSPORT_API.md) décrit
l'attribution, la recherche administrateur et la reprise des joueurs existants.
Le dossier `heritia-docs/17-technique/reliability` rassemble la carte des
dépendances, les incidents et les procédures d'exploitation.

API REST modulaire pour la plateforme Heritia — heritage, culture et communauté.

## Présentation

HERITIA API est le service backend central de l'écosystème HERITIA, une initiative numérique consacrée à la préservation, à la transmission et à la valorisation du patrimoine historique, culturel et éducatif de la République démocratique du Congo.

L'API assure la communication entre les différentes applications de l'écosystème, centralise les données et fournit les services nécessaires au fonctionnement de la plateforme.

Elle repose sur une architecture modulaire conçue pour faciliter la maintenance, la sécurité, l'évolution des fonctionnalités et l'intégration de nouveaux services.

Site officiel : [heritia.org](https://heritia.org)

Organisation GitHub : [HERITIA-RDC](https://github.com/HERITIA-RDC)

## Table des matières

- [Écosystème HERITIA](#écosystème-heritia)
- [Première version](#première-version)
- [Architecture technique](#architecture-technique)
- [Technologies utilisées](#technologies-utilisées)
- [Domaines fonctionnels](#domaines-fonctionnels)
- [Structure du projet](#structure-du-projet)
- [Démarrage rapide](#démarrage-rapide)
- [Variables d'environnement](#variables-denvironnement)
- [Base de données](#base-de-données)
- [Commandes disponibles](#commandes-disponibles)
- [Routes de l'API](#routes-de-lapi)
- [Authentification et autorisation](#authentification-et-autorisation)
- [Docker](#docker)
- [Tests et Postman](#tests-et-postman)
- [Infrastructure et DevOps](#infrastructure-et-devops)
- [Gestion des branches](#gestion-des-branches)
- [Sécurité](#sécurité)
- [Offline-first et faible connectivité](#offline-first-et-faible-connectivité)
- [Sauvegardes et continuité des services](#sauvegardes-et-continuité-des-services)
- [Conventions de développement](#conventions-de-développement)
- [Contributions](#contributions)
- [Licence](#licence)
- [Contact](#contact)

## Écosystème HERITIA

HERITIA est organisé autour de plusieurs applications indépendantes qui communiquent à travers une infrastructure commune.

| Projet | Responsabilité | Dépôt |
| :--- | :--- | :--- |
| HERITIA Web | Plateforme publique, joueurs, élèves et étudiants | [heritia-web](https://github.com/HERITIA-RDC/heritia-web) |
| HERITIA Admin | Administration, institutions et professionnels | [heritia-admin](https://github.com/HERITIA-RDC/heritia-admin) |
| HERITIA API | Services backend, authentification et données | [heritia-api](https://github.com/HERITIA-RDC/heritia-api) |
| HERITIA Docs | Documentation technique et fonctionnelle | [heritia-docs](https://github.com/HERITIA-RDC/heritia-docs) |
| HERITIA Standards | Standards techniques et organisation du développement | [heritia-standards](https://github.com/HERITIA-RDC/heritia-standards) |
| HERITIA Infrastructure | Gestion de l'infrastructure et des déploiements | Dépôt prévu |

HERITIA API constitue le point central de communication entre les différentes applications. PostgreSQL représente la source principale de vérité pour les données métier.

## Première version

La version initiale de HERITIA API pose les fondations techniques nécessaires au développement et à la mise en production progressive de l'écosystème.

**Version de référence : 1.0.0**

Les éléments documentés dans cette première base technique comprennent :

- Une architecture REST modulaire.
- Une application Express développée en TypeScript.
- L'intégration de PostgreSQL avec Prisma ORM v7.
- La gestion des migrations et des données initiales.
- Les routes d'inscription et de connexion.
- La gestion des jetons d'accès et de renouvellement.
- Les mécanismes de vérification des adresses email.
- La récupération et la réinitialisation des mots de passe.
- La validation des données avec Zod.
- La gestion centralisée des erreurs.
- La conteneurisation avec Docker et Docker Compose.
- Les collections Postman pour les tests de l'API.
- Un endpoint de vérification de l'état du serveur.

Les services métier, les intégrations institutionnelles et les mécanismes de communication entre applications évoluent progressivement.

La disponibilité effective de chaque fonctionnalité dépend de la version déployée et des résultats des tests d'intégration.

## Architecture technique

HERITIA API adopte une architecture modulaire permettant de séparer les responsabilités techniques et fonctionnelles.

```mermaid
flowchart TD
    U[Utilisateurs et joueurs]
    I[Institutions et professionnels]
    W[HERITIA Web]
    A[HERITIA Admin]
    D[HERITIA Docs]
    API[HERITIA API]
    PA[Player Auth]
    AA[Admin Auth]
    S[Services métier]
    DB[(PostgreSQL)]

    U --> W
    I --> A
    W --> API
    A --> API
    D -. Documentation .-> API

    API --> PA
    API --> AA
    API --> S

    PA --> DB
    AA --> DB
    S --> DB
```

Chaque domaine fonctionnel doit disposer de ses propres routes, contrôleurs, services et mécanismes de validation.

Cette organisation permet de faire évoluer les fonctionnalités sans introduire de dépendances inutiles entre les différents modules.

### Communication entre les applications

Les applications frontend communiquent avec HERITIA API à travers des requêtes HTTP sécurisées.

Les responsabilités sont réparties de la manière suivante :

- Les interfaces frontend assurent la présentation et les interactions avec les utilisateurs.
- HERITIA API assure la validation, les autorisations et l'exécution de la logique métier.
- PostgreSQL assure la persistance et l'intégrité des données.
- Prisma assure les interactions entre l'application backend et la base de données.

Les applications frontend ne doivent jamais accéder directement à la base de données.

## Technologies utilisées

| Technologie | Utilisation |
| :--- | :--- |
| Node.js | Environnement d'exécution du backend |
| TypeScript | Langage principal de développement |
| Express | Framework HTTP et API REST |
| Prisma ORM v7 | Gestion et accès aux données |
| PostgreSQL | Base de données relationnelle |
| Zod | Validation des données et configurations |
| JWT | Gestion des jetons d'authentification |
| Docker | Conteneurisation de l'application |
| Docker Compose | Gestion des services conteneurisés |
| GitHub | Gestion du code source |
| GitHub Actions | Automatisation des tests et déploiements |
| Postman | Tests et exploration des endpoints |

## Domaines fonctionnels

L'architecture fonctionnelle de HERITIA API couvre les domaines suivants.

Cette section présente le périmètre de développement de l'API et ne constitue pas une garantie que tous les services sont disponibles dans la version actuelle.

### Authentification des joueurs

L'authentification des joueurs concerne les utilisateurs de HERITIA Web.

Elle couvre notamment :

- L'inscription des utilisateurs.
- La connexion et la déconnexion.
- La vérification des adresses email.
- La gestion des sessions.
- La récupération des mots de passe.
- La gestion des profils.
- Le renouvellement des jetons d'authentification.

### Authentification administrative

L'authentification administrative concerne les utilisateurs de HERITIA Admin.

Elle doit rester distincte de l'authentification des joueurs.

Elle couvre notamment :

- Les comptes administratifs.
- Les administrateurs HERITIA.
- Les administrateurs des établissements.
- Les professionnels autorisés.
- La gestion des rôles et permissions.
- Le contrôle des accès aux services administratifs.

### Institutions

Le domaine institutionnel concerne la gestion des organisations partenaires.

Les institutions prises en compte comprennent notamment :

- Les écoles.
- Les universités.
- Les musées.
- Les organismes culturels.
- Les établissements de recherche.

Le périmètre comprend l'inscription des institutions, la gestion de leurs informations, la vérification des documents et le suivi de leurs utilisateurs affiliés.

### Affiliation des joueurs

Le système d'affiliation permet d'établir une relation entre les utilisateurs et leurs institutions.

Le scénario fonctionnel de référence est le suivant :

1. Un utilisateur crée un compte sur HERITIA Web.
2. Il renseigne son profil et son établissement.
3. Une demande d'affiliation est enregistrée.
4. L'administrateur de l'établissement reçoit la demande.
5. L'administrateur habilité traite la demande.
6. L'utilisateur est officiellement rattaché à son institution après validation.

Les utilisateurs indépendants peuvent utiliser HERITIA sans être obligatoirement affiliés à une institution.

Le système doit également permettre de renseigner un établissement qui n'est pas encore enregistré dans la plateforme.

### Messagerie

Le domaine de messagerie couvre les communications internes et institutionnelles.

Le périmètre fonctionnel comprend :

- Les conversations entre administrateurs autorisés.
- Les échanges entre les institutions et HERITIA.
- Les fils de conversation.
- La gestion des expéditeurs et destinataires.
- Le suivi des messages lus et non lus.
- L'historique des échanges.
- Le contrôle des permissions de communication.

### Notifications

Les notifications permettent d'informer les utilisateurs et administrateurs des événements importants.

Elles concernent notamment :

- Les inscriptions.
- Les demandes d'affiliation.
- La vérification des institutions.
- Les messages reçus.
- Les changements de statut.
- Les alertes de sécurité.
- Les activités et publications.

### Contenus culturels et pédagogiques

Le périmètre éditorial comprend la gestion progressive des ressources suivantes :

- Articles historiques.
- Histoires et récits.
- Royaumes et peuples.
- Langues et traditions.
- Ressources pédagogiques.
- Collections et contenus muséaux.
- Chronologies.
- Expéditions culturelles.
- Ressources multimédias.

### Activités et progression

Les services liés aux activités des joueurs comprennent progressivement :

- Les quiz.
- Les badges.
- Les scores.
- La progression pédagogique.
- Les activités interactives.
- Le passeport culturel.
- Les statistiques individuelles et institutionnelles.

## Structure du projet

L'organisation ci-dessous présente la structure technique de référence de la base initiale du projet.

Elle peut évoluer à mesure que de nouveaux modules sont intégrés.

```text
heritia-api/
│
├── src/
│   ├── config/
│   │   └── env.ts
│   │
│   ├── database/
│   │   └── seed.ts
│   │
│   ├── generated/
│   │   └── prisma/
│   │
│   ├── lib/
│   │   ├── prisma.ts
│   │   └── jwt.ts
│   │
│   ├── middlewares/
│   │   ├── authenticate.ts
│   │   └── errorHandler.ts
│   │
│   ├── modules/
│   │   └── auth/
│   │       ├── auth.schema.ts
│   │       ├── auth.service.ts
│   │       ├── auth.controller.ts
│   │       └── auth.routes.ts
│   │
│   ├── utils/
│   │   ├── errors.ts
│   │   └── response.ts
│   │
│   ├── app.ts
│   └── server.ts
│
├── postman/
│   ├── Heritia-API.postman_collection.json
│   └── Heritia.postman_environment.json
│
├── prisma/
├── docker-compose.yml
├── docker-compose.dev.yml
├── .env.example
├── package.json
├── LICENSE.md
└── README.md
```

### Responsabilités des composants

| Répertoire | Responsabilité |
| :--- | :--- |
| `config/` | Configuration et validation des variables d'environnement |
| `database/` | Initialisation et gestion des données |
| `generated/` | Client Prisma généré automatiquement |
| `lib/` | Services techniques et composants partagés |
| `middlewares/` | Authentification, validation et gestion des requêtes |
| `modules/` | Organisation des fonctionnalités métier |
| `utils/` | Fonctions utilitaires et réponses HTTP |
| `prisma/` | Schéma de données et migrations |
| `postman/` | Collections et environnements de test |

### Organisation d'un module

Chaque nouveau module doit respecter une séparation claire des responsabilités.

```text
module/
├── module.schema.ts
├── module.service.ts
├── module.controller.ts
└── module.routes.ts
```

Le schéma définit les règles de validation.

Le service contient la logique métier.

Le contrôleur assure le traitement des requêtes et des réponses HTTP.

Les routes définissent les points d'accès du module.

## Démarrage rapide

L'installation et l'exécution du projet sont réservées aux collaborateurs autorisés, conformément à la licence HERITIA.

### Prérequis

- Une version de Node.js compatible avec Prisma ORM v7 et le projet.
- npm.
- Git.
- Docker Desktop ou Docker Engine.
- Docker Compose.
- Un accès autorisé aux configurations de développement.

Une version LTS récente de Node.js est recommandée. Pour Node.js 20, utiliser une version compatible avec les exigences de Prisma v7.

### 1. Installation du projet

```bash
git clone https://github.com/HERITIA-RDC/heritia-api.git

cd heritia-api

npm install
```

Lorsque le fichier `package-lock.json` est disponible et à jour, utiliser de préférence :

```bash
npm ci
```

### 2. Configuration de l'environnement

Sous Linux ou macOS :

```bash
cp .env.example .env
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
docker compose \
  -f docker-compose.yml \
  -f docker-compose.dev.yml \
  up -d postgres
```

Sous Windows PowerShell, la même commande peut être exécutée sur une seule ligne :

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres
```

Vérifier l'état des services :

```bash
docker compose ps
```

### 4. Migrations & client Prisma

```bash
npm run db:generate
```

Le client Prisma est généré dans le répertoire :

```text
src/generated/prisma/
```

### 5. Application des migrations

```bash
npm run db:migrate
```

Cette commande permet de gérer les migrations dans l'environnement de développement.

### 6. Initialisation des données

```bash
npm run db:seed
```

### 5. Lancer l'API

```bash
npm run dev
```

L'API est disponible à l'adresse suivante :

```text
http://localhost:3001
```

L'API est disponible sur `http://localhost:3001`. PostgreSQL est exposé sur
`localhost:5433` par défaut afin d'éviter les conflits avec une installation locale.
`/health` vérifie que le processus HTTP répond ; `/ready` vérifie aussi la base API.
Le contrôle Docker utilise `/ready`.

```text
localhost:5433
```

Cette configuration permet d'éviter les conflits avec une éventuelle installation locale de PostgreSQL.

### 8. Vérification du serveur

```bash
curl http://localhost:3001/health
```

Sous Windows PowerShell :

```powershell
Invoke-RestMethod http://localhost:3001/health
```

## Variables d'environnement

Les variables d'environnement permettent de séparer la configuration de l'application de son code source.

Le fichier `.env.example` constitue la référence pour les noms et les paramètres effectivement utilisés dans la version du projet.

Les principales catégories de configuration sont les suivantes :

| Catégorie | Responsabilité |
| :--- | :--- |
| Application | Port, environnement et paramètres serveur |
| PostgreSQL | Connexion à la base de données |
| Authentification | Secrets et durée de validité des jetons |
| CORS | Origines autorisées |
| Messagerie | Configuration des services email |
| Stockage | Accès aux ressources de stockage |
| Services externes | Clés et paramètres des intégrations |

### Règles de gestion

- Ne jamais publier le fichier `.env`.
- Ne jamais inscrire de véritables secrets dans `.env.example`.
- Utiliser des configurations distinctes pour chaque environnement.
- Valider les variables avant le démarrage du serveur.
- Renouveler les secrets en cas d'exposition.
- Utiliser les mécanismes de gestion des secrets de l'infrastructure de production.

## Base de données

HERITIA utilise PostgreSQL comme système principal de gestion des données relationnelles.

Prisma ORM assure l'accès aux données, la gestion du schéma et le suivi des migrations.

### Gestion des migrations

En développement :

```bash
npm run db:migrate
```

En production :

```bash
npm run db:migrate:prod
```

Ou, dans un environnement conteneurisé compatible :

```bash
docker compose exec api npx prisma migrate deploy
```

Les migrations doivent être testées avant leur application en production.

Toute migration présentant un risque de perte ou de modification importante des données doit faire l'objet d'une sauvegarde préalable.

### Exploration de la base

```bash
npm run db:studio
```

Prisma Studio doit être utilisé uniquement dans un environnement autorisé et ne doit pas être exposé publiquement.

### Intégrité des données

Les opérations impliquant plusieurs modifications dépendantes doivent utiliser des transactions lorsque cela est nécessaire.

Les relations, contraintes, index et règles d'unicité doivent être définis en fonction des besoins métier.

PostgreSQL reste la source de vérité pour les données persistantes de HERITIA.

## Commandes disponibles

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

Les scripts supplémentaires éventuellement disponibles sont définis dans le fichier `package.json`.

## Routes de l'API

HERITIA API utilise une architecture REST avec versionnement des routes.

Préfixe de référence :

```text
/api/v1
```

### Routes d'authentification

| Méthode | Route | Authentification | Description |
| :--- | :--- | :--- | :--- |
| POST | `/api/v1/auth/register` | Publique | Inscription |
| POST | `/api/v1/auth/login` | Publique | Connexion |
| POST | `/api/v1/auth/refresh` | Jeton de renouvellement | Renouvellement des jetons |
| POST | `/api/v1/auth/logout` | Selon le mécanisme de session | Déconnexion |
| POST | `/api/v1/auth/verify-email` | Jeton de vérification | Vérification de l'adresse email |
| POST | `/api/v1/auth/forgot-password` | Publique | Demande de réinitialisation |
| POST | `/api/v1/auth/reset-password` | Jeton de réinitialisation | Modification du mot de passe |
| GET | `/api/v1/auth/me` | Bearer | Profil connecté |
| GET | `/health` | Publique | Vérification de l'état du serveur |

Les modalités exactes de transmission des jetons et les paramètres des requêtes doivent être vérifiés dans les schémas et contrôleurs correspondants.

Les autres routes doivent être documentées au fur et à mesure de leur intégration dans HERITIA API.

### Codes de réponse HTTP

| Code | Signification |
| :--- | :--- |
| 200 | Requête exécutée avec succès |
| 201 | Ressource créée |
| 204 | Requête exécutée sans contenu retourné |
| 400 | Requête invalide |
| 401 | Authentification nécessaire ou invalide |
| 403 | Accès interdit |
| 404 | Ressource introuvable |
| 409 | Conflit avec une ressource existante |
| 422 | Données non conformes aux règles de validation |
| 429 | Nombre de requêtes autorisées dépassé |
| 500 | Erreur interne du serveur |
| 503 | Service temporairement indisponible |

## Authentification et autorisation

La sécurité de HERITIA repose sur une séparation des responsabilités entre l'authentification et l'autorisation.

L'authentification permet de vérifier l'identité d'un utilisateur.

L'autorisation permet de déterminer les opérations que cet utilisateur est habilité à effectuer.

### Séparation des authentifications

L'architecture cible distingue deux espaces :

- Player Auth pour les utilisateurs de HERITIA Web.
- Admin Auth pour les utilisateurs de HERITIA Admin.

Les accès administratifs ne doivent jamais être accordés uniquement sur la base d'informations fournies par le frontend.

Les permissions doivent être vérifiées par HERITIA API avant chaque opération sensible.

### Jetons d'accès

Les routes protégées utilisent notamment le mécanisme Bearer.

```http
Authorization: Bearer <access_token>
```

Les jetons doivent être validés côté serveur.

Les mécanismes de renouvellement et de révocation des sessions doivent respecter les politiques de sécurité définies pour l'application.

### Gestion des rôles et permissions

HERITIA adopte une approche fondée sur les rôles et les permissions.

Les autorisations doivent également prendre en compte le périmètre institutionnel de chaque utilisateur.

Un administrateur d'établissement ne doit pas pouvoir consulter ou modifier les informations d'une autre institution sans autorisation spécifique.

## Docker

Docker permet de standardiser les environnements d'exécution et de faciliter le déploiement de HERITIA API.

### Développement

Démarrer uniquement PostgreSQL :

```bash
docker compose \
  -f docker-compose.yml \
  -f docker-compose.dev.yml \
  up -d postgres
```

Lancer ensuite l'application :

```bash
npm run dev
```

### Exécution complète avec Docker

```bash
docker compose up -d --build
```

Cette commande utilise les services définis dans la configuration Docker Compose du dépôt.

Elle permet notamment de démarrer un environnement autonome comprenant l'API et PostgreSQL lorsque ces services sont configurés.

### Vérification des conteneurs

```bash
docker compose ps
```

### Journaux de l'application

```bash
docker compose logs -f api
```

### Reconstruction de l'API

```bash
docker compose up -d --build api
```

### Application des migrations

```bash
docker compose exec api npx prisma migrate deploy
```

### Arrêt des services

```bash
docker compose down
```

Les volumes de données doivent être conservés lorsque les services sont arrêtés.

La suppression des volumes doit être réservée aux environnements de développement lorsque la perte des données est volontaire.

### Images Docker

L'architecture DevOps prévoit la publication des images versionnées dans GitHub Container Registry.

Convention de nommage proposée :

```text
ghcr.io/heritia-rdc/heritia-api:<version>
```

Les images de production doivent être identifiées par une version précise ou un digest immuable.

Le tag `latest` ne doit pas constituer l'unique référence pour les déploiements de production.

## Tests et Postman

Les collections Postman permettent de tester les endpoints de l'API dans un environnement local.

### Importation

Importer les fichiers suivants depuis le répertoire `postman/` :

```text
Heritia-API.postman_collection.json
Heritia.postman_environment.json
```

Sélectionner l'environnement :

```text
Heritia Local
```

Les jetons peuvent être enregistrés automatiquement après les opérations de connexion ou d'inscription selon les scripts de la collection.

### Vérifications techniques

Avant de proposer une modification :

```bash
npm run typecheck

npm run build
```

### Stratégie de tests

Les validations du projet couvrent progressivement :

- Les tests unitaires.
- Les tests d'intégration.
- Les tests des endpoints REST.
- Les tests d'authentification.
- Les tests des permissions.
- Les tests des affiliations institutionnelles.
- Les tests de communication entre applications.
- Les tests de non-régression.
- Les tests de charge.
- Les tests de restauration des données.

Les tests fonctionnels doivent également être réalisés depuis les interfaces HERITIA Web et HERITIA Admin.

Une réponse HTTP valide ne suffit pas à garantir le fonctionnement complet d'un scénario utilisateur.

## Infrastructure et DevOps

L'infrastructure de production de HERITIA repose sur une stratégie hybride permettant de séparer les interfaces frontend, le backend, la base de données et les services complémentaires.

Les composants présentés ci-dessous correspondent à l'architecture cible retenue pour le déploiement de l'écosystème.

Leur présence dans cette documentation ne signifie pas que tous les services sont déjà provisionnés.

### Infrastructure cible

| Service | Fournisseur ou technologie |
| :--- | :--- |
| HERITIA Web | Render |
| HERITIA Admin | Render |
| HERITIA Docs | Render, selon le mode de publication retenu |
| HERITIA API | DigitalOcean |
| Système serveur | Ubuntu LTS |
| Base de données | DigitalOcean Managed PostgreSQL |
| Cache et files d'attente | DigitalOcean Managed Valkey |
| Répartition de charge | DigitalOcean Load Balancer |
| Stockage des fichiers | Cloudflare R2 |
| DNS et CDN | Cloudflare |
| Certificats HTTPS | TLS géré ou Let's Encrypt |
| Messagerie professionnelle | Zoho Mail |
| Emails transactionnels | Resend |
| Registre des images | GitHub Container Registry |
| Automatisation | GitHub Actions |
| Conteneurisation | Docker et Docker Compose |

### Architecture de production

```mermaid
flowchart TD
    U[Utilisateurs]
    CF[Cloudflare]
    W[HERITIA Web - Render]
    A[HERITIA Admin - Render]
    D[HERITIA Docs]
    LB[DigitalOcean Load Balancer]
    API[HERITIA API - Docker]
    DB[(Managed PostgreSQL)]
    V[(Managed Valkey)]
    R2[Cloudflare R2]
    R[Resend]
    GH[GitHub Actions]
    CR[GitHub Container Registry]

    U --> CF
    CF --> W
    CF --> A
    CF --> D

    W --> LB
    A --> LB
    LB --> API

    API --> DB
    API --> V
    API --> R2
    API --> R

    GH --> CR
    CR -. Deploiement .-> API
```

### Configuration serveur retenue

| Ressource | Configuration cible |
| :--- | :--- |
| Fournisseur | DigitalOcean |
| CPU | 4 vCPU |
| Mémoire | 8 Go RAM |
| Stockage | 80 Go minimum |
| Système | Ubuntu LTS |
| Conteneurisation | Docker |
| PostgreSQL | Service géré indépendant, 2 Go RAM |

Le dimensionnement définitif doit être validé à partir des tests de charge et de la consommation réelle des services.

Le Load Balancer prépare l'infrastructure à une future répartition des requêtes entre plusieurs instances.

Une seule instance API derrière un Load Balancer ne constitue pas une infrastructure à haute disponibilité.

### Noms de domaine

| Service | Adresse cible |
| :--- | :--- |
| HERITIA Web | `https://heritia.org` |
| HERITIA Admin | `https://admin.heritia.org` |
| HERITIA API | `https://api.heritia.org` |
| HERITIA Docs | `https://docs.heritia.org` |
| Ressources publiques | `https://assets.heritia.org` |

Ces adresses correspondent à la configuration prévue pour la production, sous réserve de l'activation du domaine et de ses services.

### Stockage des ressources

Cloudflare R2 est retenu comme solution de stockage des fichiers et ressources multimédias.

La capacité de stockage initialement budgétisée est de 500 Go.

Les fichiers concernés comprennent notamment :

- Les illustrations.
- Les avatars.
- Les photographies.
- Les modèles 3D.
- Les contenus audio et vidéo.
- Les documents pédagogiques.
- Les documents institutionnels.

Les ressources publiques et confidentielles doivent être séparées.

Les documents privés ne doivent être accessibles qu'après vérification des permissions par HERITIA API.

### Cache et services asynchrones

Valkey est retenu pour accompagner l'évolution des services nécessitant des traitements temporaires ou asynchrones.

Les usages envisagés comprennent :

- La mise en cache.
- Les files d'attente.
- Les notifications.
- L'envoi différé des emails.
- Les mécanismes de limitation des requêtes.
- Certaines fonctionnalités en temps réel.

Valkey ne remplace pas PostgreSQL comme source de vérité des données métier.

### Emails transactionnels

Resend est retenu pour les communications automatiques de HERITIA API.

| Adresse prévue | Utilisation |
| :--- | :--- |
| `welcome@heritia.org` | Bienvenue aux nouveaux utilisateurs |
| `verification@heritia.org` | Vérification des comptes |
| `security@heritia.org` | Alertes de sécurité |
| `notifications@heritia.org` | Notifications |
| `noreply@heritia.org` | Communications automatiques |

Les adresses d'envoi doivent être configurées après validation du domaine auprès du fournisseur.

### Environnements

HERITIA distingue trois environnements de travail.

| Environnement | Responsabilité |
| :--- | :--- |
| Development | Développement local |
| Staging | Intégration et validation |
| Production | Exploitation officielle |

Chaque environnement doit disposer de configurations et de secrets distincts.

Les données personnelles de production ne doivent pas être utilisées directement pour les tests.

### Intégration et déploiement continus

GitHub Actions constitue la solution retenue pour automatiser progressivement les opérations suivantes :

1. Vérification du code source.
2. Installation des dépendances.
3. Vérification des types.
4. Compilation TypeScript.
5. Exécution des tests disponibles.
6. Analyse des vulnérabilités.
7. Construction de l'image Docker.
8. Publication dans GitHub Container Registry.
9. Validation du déploiement.
10. Vérification de l'état des services.

Les déploiements de production doivent être associés à une version identifiable du code source.

Les migrations de données doivent être gérées séparément lorsque leur exécution nécessite une coordination particulière.

## Gestion des branches

HERITIA adopte une organisation permettant de séparer le développement quotidien des versions officielles.

| Branche | Responsabilité |
| :--- | :--- |
| `main` | Version stable et production |
| `develop` | Développement et intégration |
| `feature/*` | Nouvelles fonctionnalités |
| `fix/*` | Corrections |
| `hotfix/*` | Corrections urgentes |
| `release/*` | Préparation des versions |
| `docs/*` | Documentation |

La branche `main` constitue la branche par défaut recommandée du dépôt.

### Workflow de développement

```mermaid
flowchart LR
    F[Feature ou Fix]
    PR[Pull Request]
    D[Develop]
    T[Tests et validation]
    M[Main]
    P[Production]

    F --> PR
    PR --> D
    D --> T
    T --> M
    M --> P
```

Les fonctionnalités doivent être développées dans des branches dédiées.

Les modifications sont intégrées après revue et validation.

Les déploiements de production doivent être réalisés à partir de la branche `main` ou d'une version officiellement validée.

### Versionnement

HERITIA adopte le principe du versionnement sémantique :

```text
MAJOR.MINOR.PATCH
```

- MAJOR : changement majeur pouvant introduire une incompatibilité.
- MINOR : ajout de fonctionnalités compatibles.
- PATCH : correction ou amélioration compatible.

Exemple :

```text
1.0.0
1.1.0
1.1.1
2.0.0
```

Les versions officielles doivent être accompagnées de notes de publication décrivant les principales modifications.

## Sécurité

La sécurité constitue une responsabilité permanente dans le développement de HERITIA API.

Les mesures suivantes constituent le référentiel de sécurité à respecter et à vérifier.

### Protection de l'application

- Validation systématique des données côté serveur.
- Contrôle des rôles et permissions.
- Séparation des accès joueurs et administrateurs.
- Vérification de la propriété des ressources.
- Protection contre les injections.
- Gestion sécurisée des sessions.
- Limitation des requêtes sensibles.
- Configuration restrictive de CORS.
- Utilisation obligatoire de HTTPS en production.
- Gestion centralisée des erreurs.

### Protection des mots de passe

Les mots de passe ne doivent jamais être stockés en clair.

La politique cible prévoit notamment :

- Une longueur minimale de huit caractères.
- La prise en charge des phrases de passe.
- Le rejet des mots de passe compromis lorsque le mécanisme de vérification est disponible.
- Le hachage sécurisé avec Argon2id.
- La validation côté serveur.
- La limitation des tentatives de connexion.

### Protection des données

HERITIA est destiné à accueillir des utilisateurs individuels, des élèves, des étudiants et des institutions.

Une attention particulière doit être accordée aux données personnelles et aux informations concernant les mineurs.

Les données confidentielles ne doivent jamais être exposées dans :

- Les réponses HTTP non autorisées.
- Les journaux de l'application.
- Les dépôts GitHub.
- Les collections Postman publiques.
- Les images Docker publiques.
- Les fichiers de configuration versionnés.

### Gestion des secrets

Les secrets sont conservés dans les mécanismes de configuration appropriés à chaque environnement.

Aucun identifiant administratif permanent ne doit être intégré directement au code source.

### Signalement des vulnérabilités

Les vulnérabilités doivent être communiquées de manière responsable.

Contact de sécurité :

[security@heritia.org](mailto:security@heritia.org)

Les informations relatives à une vulnérabilité non corrigée ne doivent pas être publiées dans une issue publique contenant des détails sensibles.

## Offline-first et faible connectivité

HERITIA est conçu pour évoluer dans des environnements où l'accès à Internet peut être limité, instable ou coûteux.

Cette réalité constitue un élément important de son architecture technique.

L'approche Offline-first prévoit une coopération entre les applications frontend et HERITIA API.

### Responsabilités du frontend

- Stockage local des contenus autorisés.
- Conservation temporaire des activités.
- Gestion des opérations en attente.
- Détection de la disponibilité du réseau.
- Synchronisation lors du rétablissement de la connexion.

### Responsabilités de l'API

- Gestion des opérations de synchronisation.
- Validation des données reçues.
- Identification des opérations déjà traitées.
- Prévention des duplications.
- Gestion des conflits.
- Conservation de l'intégrité des données.
- Réduction du volume des réponses lorsque cela est possible.

Ces mécanismes font partie des axes d'évolution de l'écosystème et doivent être validés par des tests adaptés aux conditions réelles de connectivité.

## Sauvegardes et continuité des services

HERITIA prévoit une politique de sauvegarde permettant de protéger les données et de faciliter la récupération des services après un incident.

### Périmètre des sauvegardes

- Base de données PostgreSQL.
- Configuration de l'infrastructure.
- Ressources et documents stockés.
- Versions des images Docker.
- Informations nécessaires à la restauration des services.

### Principes de continuité

Les sauvegardes doivent être automatisées, protégées et régulièrement vérifiées.

Les copies de sauvegarde doivent être isolées autant que possible de l'infrastructure principale.

Une sauvegarde ne peut être considérée comme fiable qu'après validation de sa capacité de restauration.

Les objectifs de perte maximale de données et de délai de rétablissement doivent être définis avant le lancement institutionnel.

## Conventions de développement

Le développement de HERITIA API repose sur des pratiques communes permettant de maintenir la qualité et la lisibilité du code.

### Qualité du code

- Utiliser TypeScript avec des types explicites lorsque cela est nécessaire.
- Respecter l'architecture modulaire.
- Séparer les responsabilités techniques et métier.
- Éviter les duplications inutiles.
- Privilégier les fonctions et composants maintenables.
- Vérifier les erreurs et les cas limites.
- Éviter les dépendances non nécessaires.

### Formatage

Le code doit être organisé verticalement, avec des lignes courtes et lisibles.

Les expressions complexes doivent être structurées de manière à faciliter leur compréhension.

### Commentaires

Les commentaires doivent être rédigés en français, dans un langage naturel et professionnel.

Ils doivent expliquer les comportements importants, les responsabilités ou les décisions techniques qui nécessitent une clarification.

Les commentaires inutiles, les décorations textuelles et les emojis doivent être évités.

### Messages de commit

Les commits suivent une convention permettant d'identifier la nature des modifications.

```text
feat: add institution affiliation service
fix: correct authentication token validation
refactor: improve notification service
docs: update API documentation
test: add authentication integration tests
chore: update project dependencies
security: improve administrative access control
```

Chaque commit doit correspondre à une modification cohérente et compréhensible.

## Contributions

HERITIA adopte un modèle de collaboration contrôlée.

La visibilité publique du dépôt permet de consulter le code source et de comprendre l'architecture du projet.

Elle ne constitue pas une invitation générale à participer au développement officiel.

Les contributions sont réservées aux collaborateurs expressément invités ou autorisés par les responsables habilités de HERITIA.

Les collaborateurs doivent respecter les standards techniques, les conventions de développement et les accords juridiques applicables.

Toute proposition d'intégration est soumise à une validation technique.

### Partenariats

HERITIA reste ouvert aux collaborations scientifiques, académiques, institutionnelles et technologiques.

Des autorisations particulières peuvent être accordées dans le cadre de conventions spécifiques.

Les demandes de collaboration peuvent être adressées à :

[contact@heritia.org](mailto:contact@heritia.org)

## Licence

HERITIA API est protégé par la **HERITIA Proprietary Software License (HPSL 1.0)**.

Le code source est accessible publiquement à des fins de consultation, de transparence et de compréhension technique.

HERITIA demeure un logiciel propriétaire et ne constitue pas un projet Open Source.

Toute réutilisation, redistribution ou exploitation du code propriétaire en dehors des permissions expressément accordées nécessite une autorisation écrite du titulaire des droits.

Les permissions accordées par les conditions d'utilisation de GitHub demeurent applicables.

Les bibliothèques, dépendances et ressources provenant de tiers restent soumises à leurs licences respectives.

La consultation du code ne confère aucun droit général d'exploitation des logiciels, de la marque, des personnages ou des créations originales de HERITIA.

Pour consulter les conditions complètes :

[HERITIA Proprietary Software License 1.0](./LICENSE.md)

## Contact

| Information | Coordonnées |
| :--- | :--- |
| Organisation | HERITIA |
| Fondateur | Akonkwa Hubert |
| Site officiel | [heritia.org](https://heritia.org) |
| Organisation GitHub | [HERITIA-RDC](https://github.com/HERITIA-RDC) |
| Contact général | [contact@heritia.org](mailto:contact@heritia.org) |
| Assistance | [support@heritia.org](mailto:support@heritia.org) |
| Sécurité | [security@heritia.org](mailto:security@heritia.org) |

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

**HERITIA**

Préserver, transmettre et valoriser le patrimoine congolais à travers la technologie.

**Copyright © 2026 HERITIA. Tous droits réservés.**

HERITIA Proprietary Software License, version 1.0.
