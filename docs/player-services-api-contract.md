# Contrat API de l'espace joueur

Préfixe : `/api/v1`. Les routes ci-dessous exigent `Authorization: Bearer <accessToken>` d'un joueur actif. Les réponses réussies utilisent `{ "success": true, "data": ... }` ; les erreurs utilisent `{ "success": false, "error": { "message", "code", "requestId"? } }`.

| Service | Méthode et route | Entrée | `data` retourné |
| --- | --- | --- | --- |
| Profil | `GET /players/me/profile` | — | `{firstName,lastName,displayName,bio,country,locale,profileAvatarId,activeProfileImage,guardianAvatarId,photoUrl,updatedAt}` |
| Profil | `PATCH /players/me/profile` | JSON avec au moins un de `firstName`, `lastName`, `displayName`, `bio`, `country`, `locale` | Profil actualisé |
| Photo | `POST /players/me/photo` | `multipart/form-data`, champ `photo` : JPEG, PNG ou WebP, 3 Mo maximum | Profil actualisé avec `photoUrl` sous `/media/player-photos/` |
| Photo | `DELETE /players/me/photo` | — | Profil actualisé avec `photoUrl: null` |
| Favoris | `GET /players/me/favorites` | — | `{items: [{id,playerUserId,resourceKind,resourceId,createdAt,available,resource}]}` |
| Favoris | `GET /players/me/favorites/check` | Query `resourceKind`, `resourceId` canonique | `{favorited: boolean, favoriteId: string \| null}` |
| Favoris | `POST /players/me/favorites` | `{resourceKind,resourceId}` | Favori avec `available:true` et `resource` ; HTTP 201. Répéter l'ajout retourne le même favori. |
| Favoris | `DELETE /players/me/favorites/:id` | Identifiant du favori | `{removed: 1}` |
| Fragments | `GET /players/me/fragments` | — | `{items: [{fragmentId,expeditionId,title,status,started,completedSteps,totalSteps,prerequisiteId,foundAt}]}` |
| Conversations | `GET /players/me/messages` | Query `folder` facultative : `inbox`, `sent`, `unread`, `important`, `archived` | `{items: [conversation], counts: {inbox,sent,unread,important,archived}}` |
| Conversations | `PATCH /players/me/messages/threads/:threadId` | `{important?: boolean, archived?: boolean}` ; au moins une valeur | `{threadId,important,archived}` |
| Messages | `POST /players/me/messages` | `{threadId?,parentMessageId?,subject,body,institutionId?}` | Message enregistré ; HTTP 201 |
| Messages | `POST /players/me/messages/:id/read` | — | Message avec `readAtBy` actualisé |
| Notifications | `GET /players/me/notifications` | — | `{items: [notification], unreadCount: number}` |
| Notifications | `PATCH /players/me/notifications/:id` | `{read: boolean}` | Notification actualisée |
| Notifications | `POST /players/me/notifications/mark-all` | — | `{updated: number}` |

`resourceKind` accepte `contribution`, `expedition`, `articles`, `museum`, `parks`, `explorer`, `chronology`. Les favoris d'un contenu devenu inaccessible restent listés avec `available:false` et `resource:null`. Le couple joueur, catégorie et contenu est unique en base.

Les statuts de fragment sont `AVAILABLE`, `FOUND`, `LOCKED`, `UNAVAILABLE`. Un fragment est `FOUND` uniquement quand toutes les étapes de l'expédition sont enregistrées. Une expédition sans récompense `passportStamp`, sans étape, ou retirée du catalogue publié donne `UNAVAILABLE` avec `fragmentId:null`. La progression et le passeport ne sont pas modifiés par cette lecture.

Sans `folder`, la liste des conversations reste complète pour les clients existants. `counts` compte les conversations dans chaque dossier. `important` et `archived` sont propres au joueur ; archiver masque la conversation de la réception, des envoyés, des non lus et des importants, sans supprimer les messages ni changer l'état des autres participants. Les réponses utilisent le `threadId` existant.

La photo et son URL sont conservées dans le stockage média et dans le profil PostgreSQL. Après un envoi ou une suppression, utiliser `photoUrl` retourné pour actualiser l'identité affichée ; `GET /player-auth/me` fournit aussi `avatarUrl`. HERITIA Web utilise déjà cette valeur pour la Navbar et le passeport. Les fichiers existants JPG, PNG et WebP restent lisibles.

Erreurs pertinentes : `401` pour une session absente ou expirée ; `403 PLAYER_REQUIRED`, `AFFILIATION_REQUIRED` ou `EXPEDITION_LOCKED` selon l'opération ; `400 VALIDATION_ERROR`, `PHOTO_REQUIRED`, `PHOTO_INVALID`, `MESSAGE_FOLDER_INVALID` ou `MESSAGE_THREAD_INVALID` ; `404` pour un favori, une conversation ou un contenu introuvable ; `409 PHOTO_CHANGED` ou `FAVORITES_LIMIT_REACHED` ; `413 PHOTO_SIZE_INVALID` (ou `MEDIA_TOO_LARGE` si la limite multipart est atteinte avant la validation photo).
