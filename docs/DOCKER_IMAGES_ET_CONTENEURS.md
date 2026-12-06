# Images et conteneurs Docker de HERITIA API

Ce document décrit les images, les conteneurs, les volumes et l'ordre de
démarrage utilisés par `heritia-api`.

## 1. Différence entre une image et un conteneur

- Une **image** est un modèle immuable construit à partir d'un Dockerfile.
- Un **conteneur** est une instance d'une image en cours d'exécution ou arrêtée.
- Un **volume** conserve les données indépendamment du cycle de vie d'un
  conteneur.
- Un **réseau** permet aux services Docker de communiquer par leur nom.

La suppression et la reconstruction d'un conteneur ne suppriment donc pas les
données placées dans un volume.

## 2. Images du projet

| Image | Source | Fonction |
|---|---|---|
| `postgres:16-alpine` | Image officielle PostgreSQL | Héberge la base relationnelle de HERITIA API. |
| `heritia-api-api` | `Dockerfile` | Contient le backend Node.js compilé, Prisma Client et les dépendances de production. |
| `heritia-api-migrate` | `Dockerfile.migrate` | Applique les migrations Prisma et initialise les rôles, permissions et comptes centraux configurés. |

### `heritia-api-api`

Cette image est construite en deux étapes :

1. `builder` installe les dépendances, génère Prisma Client et compile
   TypeScript ;
2. `runner` conserve uniquement les fichiers nécessaires à l'exécution.

Elle démarre avec :

```text
node dist/server.js
```

Elle expose l'API, notamment :

- l'authentification et les sessions ;
- les inscriptions institutionnelles et professionnelles ;
- la gestion des justificatifs ;
- les validations administratives ;
- les contenus et services métier de HERITIA.

### `heritia-api-migrate`

Cette image exécute successivement :

```text
prisma migrate deploy
tsx src/database/seed.ts
```

Elle réalise donc deux opérations :

1. appliquer toutes les migrations manquantes ;
2. créer ou mettre à jour les rôles, permissions et comptes centraux déclarés
   dans l'environnement.

Cette image produit un conteneur ponctuel. Un état `Exited (0)` signifie que le
travail s'est terminé correctement. Ce conteneur ne doit pas rester actif.

## 3. Conteneurs

| Conteneur | Image | Durée de vie | Fonction |
|---|---|---|---|
| `heritia-postgres` | `postgres:16-alpine` | Permanente | Stockage PostgreSQL. |
| `heritia-migrate` | `heritia-api-migrate` | Ponctuelle | Migrations et initialisation sécurisée. |
| `heritia-api` | `heritia-api-api` | Permanente | Serveur HTTP du backend. |

L'ordre de démarrage est garanti par Docker Compose :

```text
heritia-postgres healthy
        ↓
heritia-migrate completed successfully
        ↓
heritia-api running
```

Si la migration ou l'initialisation échoue, l'API ne démarre pas. Cela empêche
le serveur d'utiliser un schéma de base de données incomplet.

## 4. Volumes persistants

| Volume | Contenu |
|---|---|
| `heritia_postgres_data` | Tables PostgreSQL, utilisateurs, institutions, demandes et sessions. |
| `heritia_media_data` | Médias utilisés par l'API. |
| `heritia_admin_access_documents` | Fichiers justificatifs privés des demandes administratives. |

La commande suivante arrête les conteneurs sans supprimer les données :

```powershell
docker compose down
```

La commande `docker compose down -v` supprime aussi les volumes et doit être
utilisée uniquement lorsqu'une réinitialisation complète est réellement
souhaitée.

## 5. Réseaux

- Le réseau Docker Compose par défaut relie PostgreSQL, la migration et l'API.
- Le réseau externe `heritia-content` relie l'API à la base documentaire
  centrale de HERITIA.

## 6. Comptes centraux Admin et Super Admin

Les comptes centraux ne sont pas des comptes de démonstration du frontend. En
mode `VITE_HERITIA_AUTH_MODE=api`, ils doivent exister dans PostgreSQL.

Pour le développement local, leurs valeurs sont placées dans le fichier privé
`.env.bootstrap`, ignoré par Git. Le modèle versionné est
`.env.bootstrap.example`.

Variables utilisées :

```text
HERITIA_BOOTSTRAP_SYNC_PASSWORDS

HERITIA_SUPER_ADMIN_EMAIL
HERITIA_SUPER_ADMIN_IDENTIFIER
HERITIA_SUPER_ADMIN_PASSWORD
HERITIA_SUPER_ADMIN_DISPLAY_NAME

HERITIA_ADMIN_EMAIL
HERITIA_ADMIN_IDENTIFIER
HERITIA_ADMIN_PASSWORD
HERITIA_ADMIN_DISPLAY_NAME
```

Le conteneur `heritia-migrate` lit ces variables et crée les comptes de façon
idempotente. Les mots de passe sont immédiatement transformés en hash bcrypt
avant leur stockage dans PostgreSQL. Par défaut, une nouvelle exécution ne
remplace pas le mot de passe d'un compte déjà créé.

`HERITIA_BOOTSTRAP_SYNC_PASSWORDS=true` permet une création initiale ou une
rotation contrôlée à partir du fichier sécurisé. La valeur doit ensuite revenir
à `false` afin qu'un changement de mot de passe réalisé dans l'application ne
soit pas annulé lors du prochain déploiement.

En production :

- ne pas envoyer `.env.bootstrap` dans le dépôt ou dans l'image Docker ;
- injecter les variables depuis le gestionnaire de secrets de l'hébergeur ;
- utiliser des mots de passe différents de l'environnement local ;
- séparer les mots de passe des comptes, les secrets JWT et le mot de passe de
  PostgreSQL ;
- faire une rotation contrôlée des secrets et révoquer les anciennes sessions.

Les comptes d'école, d'université, de musée, de parc, de communauté et les
comptes professionnels restent créés par le formulaire d'inscription. Ils ne
doivent pas être placés dans un fichier d'environnement.

## 7. Commandes utiles

```powershell
# Construire les images et démarrer les services
docker compose up -d --build

# Afficher l'état des conteneurs
docker compose ps

# Vérifier la migration et l'initialisation
docker compose logs migrate

# Suivre les journaux de l'API
docker compose logs -f api

# Arrêter sans perdre les volumes
docker compose down
```

## 8. Diagnostic rapide

### `heritia-migrate` est arrêté

C'est normal si son code de sortie est `0`. Vérifier avec :

```powershell
docker compose logs migrate
```

### L'API ne démarre pas

Vérifier d'abord PostgreSQL puis la migration :

```powershell
docker compose ps
docker compose logs postgres
docker compose logs migrate
```

### Un compte central ne peut pas se connecter

Vérifier :

1. que `.env.bootstrap` existe localement ou que les secrets sont injectés en
   production ;
2. que les quatre variables du compte concerné sont présentes ;
3. que `docker compose logs migrate` confirme la création du compte ;
4. que l'identifiant se termine par `.heritia.org` ;
5. que le frontend utilise l'URL correcte de l'API.

Ne jamais écrire le mot de passe dans les logs ou dans un fichier versionné.
