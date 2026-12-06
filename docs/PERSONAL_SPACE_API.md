# Contrats API de l'espace personnel

Les routes ci-dessous sont sous `/api/v1` et exigent un jeton Bearer de joueur.
Les réponses utilisent `{ "success": true, "data": ... }`. Les erreurs portent
un code HTTP et `{ "success": false, "error": { "message", "code" } }`.

## Identité et personnalisation

| Méthode et route | Usage |
| --- | --- |
| `GET /players/me/profile` | Nom, présentation, pays, langue, photo, avatar de profil et Gardien |
| `PATCH /players/me/profile` | Modifier `firstName`, `lastName`, `displayName`, `bio`, `country` ou `locale` (`fr` ou `en`) |
| `PATCH /players/me/appearance` | Modifier `profileAvatarId` et `guardianAvatarId` indépendamment |
| `POST /players/me/photo` | Envoyer une photo dans le champ multipart `photo` |
| `DELETE /players/me/photo` | Supprimer la photo personnelle |

Les quinze identifiants acceptés pour les deux choix de personnage sont
`avatar-02` à `avatar-16`, conformément au catalogue actuel de HERITIA Web.
Le Gardien ne peut être modifié que lorsque `playerMode` vaut `PLAYER`.
`profileAvatarId` et `guardianAvatarId` sont persistés dans PostgreSQL ; les
chemins d'images du build Vite ne le sont jamais. Les deux champs acceptent
`null` pour effacer un choix. `activeProfileImage` vaut `PHOTO`, `HERITIA` ou
`null` et indique quelle image afficher pour la personne. L'identité du Gardien
reste distincte. `/player-auth/me` et `/auth/me` exposent également ces champs.

La photo accepte JPG, PNG ou WebP jusqu'à 5 Mo. Le serveur vérifie la signature
du fichier et l'enregistre dans `/media/player-photos`. `photoUrl` est un chemin
relatif à l'origine de l'API ; le volume Docker `heritia_media_data` conserve
les fichiers. Le remplacement ou la suppression efface l'ancien fichier géré
par cette route. La photo est publique lorsqu'on connaît son URL, comme les
autres médias du site ; ne pas y placer de document privé.

## Préférences et notifications

`GET` et `PATCH /players/me/preferences` lisent et modifient les booléens
`notificationSoundEnabled`, `notificationEmailEnabled`,
`notificationMessageEnabled`, `notificationInstitutionEnabled` et
`reduceMotion`. Les notifications de messages et les notifications
institutionnelles facultatives respectent leurs deux préférences côté serveur.
Les messages et les décisions importantes d'affiliation ou de justificatif
restent accessibles. Le son et la réduction des animations doivent être
appliqués par HERITIA Web. Aucun envoi d'e-mail de notification ordinaire
n'existe encore ; `notificationEmailEnabled` est persisté, mais ne doit pas être
présenté comme un canal actif tant que ce transport n'est pas développé.

## Favoris

| Méthode et route | Usage |
| --- | --- |
| `GET /players/me/favorites` | Jusqu'à 200 favoris, avec ressource publiée actuelle ou `available: false` |
| `POST /players/me/favorites` | `{ "resourceKind": "articles", "resourceId": "..." }` |
| `DELETE /players/me/favorites/:id` | Retirer uniquement son propre favori |

Les types acceptés sont `contribution`, `expedition`, `articles`, `museum`,
`parks`, `explorer` et `chronology`. L'ajout vérifie la publication réelle dans
la base documentaire. Répéter l'ajout d'une même ressource retourne le favori
existant. Une ressource retirée de la publication reste repérable dans la liste
avec `available: false` ; l'interface peut proposer de retirer ce favori.

## Expéditions et statistiques

`GET /players/me/journey` renvoie `startedIds`, `completedStepIds` et `events`
avec `id`, `type`, `expeditionId`, `stepId` et `at`. Le contrat correspond à
`JourneyState` de HERITIA Web. `POST /players/me/journey/events` accepte :

```json
{ "type": "start", "expeditionId": "identifiant-publie" }
```

ou :

```json
{ "type": "step", "expeditionId": "identifiant-publie", "stepId": "etape-publiee" }
```

Le serveur vérifie le mode joueur, la publication, les prérequis et
l'appartenance de l'étape à l'expédition. Une action répétée ne crée pas de
doublon. `GET /players/me` calcule désormais les expéditions commencées et
terminées, les étapes réalisées et les badges liés aux expéditions terminées à
partir des événements persistés. La vue des joueurs dans HERITIA Admin utilise
les mêmes événements. Aucun XP n'est accordé par cette route : aucune règle
d'attribution validée n'existe encore. Les statistiques de quiz lisent les
tentatives `SUBMITTED` de la base documentaire via `externalUserId`, lorsqu'elles
existent ; aucun score n'est accepté du navigateur par cette route.

`GET /players/me/quiz-attempts?page=1&pageSize=20` renvoie l'historique paginé
des tentatives soumises, leur score, leur sujet et leur date, avec un résumé
`quizAttempts`, `quizAverage` et `quizPassed`. Les réponses correctes ne sont
jamais transmises. La vue Admin utilise les mêmes comptes et moyennes.

## Sessions

`GET /players/me/sessions` liste les sessions actives avec leur appareil,
adresse IP, création, expiration et indicateur `isCurrent`, sans exposer de
jeton. `DELETE /players/me/sessions/:id` révoque une session appartenant au
joueur ; `DELETE /players/me/sessions` les révoque toutes. Les nouveaux jetons d'accès portent
l'identifiant de session et le middleware vérifie sa validité à chaque requête.
Les anciens jetons d'accès sans identifiant expirent naturellement selon leur
durée normale. La rotation des jetons de rafraîchissement existante reste en
place.

## Mise en service et vérification

Deux migrations additives sont nécessaires :
`20261204110000_player_personal_settings` et
`20261204120000_profile_image_selection`. Elles ont été appliquées à la base
locale `heritia_db` le 4 décembre 2026. En déploiement, lancer
`npm run db:migrate:prod` avant de démarrer la nouvelle version de l'API.

Le test local est `RUN_PLAYER_PERSONAL_SMOKE=1 node scripts/player-personal-api-smoke.mjs`
après `npm run build` et migration. Il
crée un joueur temporaire, exerce les routes du profil, de la photo, des
préférences, des favoris, du parcours et des sessions, puis supprime le joueur.
Il nécessite les bases API et Docs locales. Il ne valide pas l'intégration
visuelle dans HERITIA Web ni la livraison d'e-mails par un prestataire.

## Contrats qui restent à développer

- Quiz : définir et publier sur `GAMEPLAY`, figer la version par tentative,
  corriger sur le serveur et attribuer les XP selon les règles éditoriales.
  L'historique en lecture seule existe déjà.
- Carte culturelle : géolocalisation et taxonomie de territoires et patrimoines
  avant de calculer des marqueurs ou un pourcentage de progression.
- Notifications e-mail ordinaires : transport, modèles et politique d'envoi.
- OAuth Google et Apple : HERITIA API ne possède actuellement aucune route
  `/player-auth/oauth/*` malgré les appels prévus dans HERITIA Web. Il faut
  intégrer les fournisseurs et leurs paramètres réels avant d'annoncer cette
  connexion comme fonctionnelle.

HERITIA Web doit continuer à afficher un état indisponible pour ces données,
sans score ou confirmation fictive.
