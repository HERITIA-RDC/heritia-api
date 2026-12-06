# Comptes Web, joueurs et affiliation

## Modèle de données

`User` reste l'identité et le statut de compte (`ACTIVE`, `SUSPENDED`, `DELETED`).
`emailVerified` représente uniquement la preuve de contrôle de l'adresse.
`PlayerProfile` représente le profil Web (`INDEPENDENT`, `PUPIL`, `STUDENT`),
le mode (`EXPLORER`, `PLAYER`) et les points d'expérience. Un indépendant
commence explorateur ; un élève ou étudiant commence joueur.

`PlayerAffiliation` relie un joueur à `AdminInstitution.id` lorsque
l'établissement existe. L'état `DECLARED` est visible par l'établissement
avant la vérification. `VERIFIED` exige l'examen des pièces ; `REVOKED`
retire le rattachement sans supprimer le compte. Le nom déclaré est conservé
quand aucun établissement vérifié n'existe encore. Un index SQL empêche
plusieurs affiliations non révoquées pour un même joueur.

`PlayerDocument` stocke les métadonnées et la clé d'un fichier privé.
`PlayerDocumentRevision` conserve les anciennes versions lors d'une correction.
`PlayerAffiliationDecision` conserve les décisions. Aucun document n'est
approuvé à l'inscription. Les justificatifs ne sont téléchargeables que par
une route authentifiée qui vérifie le périmètre institutionnel.

## Parcours

`POST /api/v1/player-auth/registrations` reçoit le multipart du Web.
Il valide l'établissement PostgreSQL sélectionné, les informations et
les fichiers, puis stocke un dossier provisoire avec mot de passe haché
et OTP haché. Aucun compte n'est créé avant l'OTP. Le code expire après
10 minutes, avec cinq tentatives et un délai de 60 secondes avant renvoi.
`POST /registrations/:id/verify` crée dans une transaction le compte actif,
le profil, le rôle `LEARNER`, les justificatifs et l'affiliation déclarée.
Un administrateur actif de l'établissement reçoit une notification.
L'ancien `POST /auth/register` renvoie `410 PLAYER_REGISTRATION_REQUIRED`
pour empêcher une création de compte qui contourne l'OTP.

L'envoi du code exige `PLAYER_EMAIL_WEBHOOK_URL`. Le webhook reçoit un JSON
`{to, subject, text}` avec un éventuel jeton Bearer fourni par
`PLAYER_EMAIL_WEBHOOK_TOKEN`. Si le service est absent ou échoue,
l'inscription renvoie `EMAIL_DELIVERY_UNAVAILABLE` et supprime le dossier
provisoire ; elle ne crée pas de compte. En production, le transport e-mail
doit être configuré et testé avant d'ouvrir les inscriptions.

`POST /api/v1/players/me/player-mode` active le mode joueur d'un indépendant
sur son compte actuel. `POST /players/me/affiliations` permet un rattachement
ultérieur sans perdre le compte ni ses points. Une institution absente peut
être déclarée sans créer une institution approuvée. Le joueur peut ensuite
appeler `POST /players/me/affiliations/reconcile` avec un identifiant réel
pour soumettre son rattachement à l'établissement arrivé dans HERITIA.
`POST /players/me/affiliations/leave` révoque le rattachement sans toucher au
compte ni à sa progression. Une pièce en état `REVISION_REQUIRED` ou
`REJECTED` peut être remplacée par `/players/me/documents/:kind/replace` ;
la nouvelle version revient en attente d'examen.

`POST /api/v1/auth/password/forgot`, `/verify` et `/reset` fournissent au
Web une récupération par OTP. Le code est haché, limité à cinq tentatives
et expire après dix minutes. La vérification donne un jeton de récupération
temporaire ; le changement du mot de passe révoque les sessions existantes.
Le même contrat est disponible sous `/api/v1/player-auth/password`.

## Consultation et décisions

`GET /api/v1/players/me` sépare l'état du compte, de l'e-mail, du mode,
de l'affiliation et des documents. Les statistiques sans événement existant
sont à zéro. `GET /players/me/institution` expose l'identité de l'institution
et ses articles et expéditions publiés sur le Web. Les activités privées,
annonces, événements et quiz institutionnels restent à raccorder avec leurs
règles de diffusion propres.

`GET /api/v1/admin/players` lit les profils PostgreSQL, y compris les
rattachements déclarés. Un compte institutionnel ne voit que ses propres
joueurs ; l'administration centrale voit tous les profils. Les routes de
détail, de téléchargement, de vérification des documents et de décision
d'affiliation revérifient ce périmètre côté serveur. Le droit `players.review`
est attribué aux administrateurs HERITIA, scolaires et universitaires.
`GET /admin/player-verifications` expose le responsable du dossier.
`GET /admin/player-statistics` calcule les effectifs depuis les relations.

Dans les statistiques globales, `totalUsers` compte les lignes `User` non
supprimées, y compris les administrateurs et les indépendants. `totalPlayers`
compte les profils en mode `PLAYER` ; un indépendant en mode `EXPLORER` reste
dans `totalUsers` mais pas dans `totalPlayers`. `activePlayers` ajoute la
condition de compte `ACTIVE`. `newPlayers` compte les profils joueurs créés
depuis 30 jours. Les effectifs institutionnels utilisent uniquement les
affiliations non révoquées de l'établissement ; `DECLARED` est compté dans les
joueurs rattachés et en attente, `VERIFIED` parmi les joueurs vérifiés.
Les indicateurs d'activités sans événement disponible restent à zéro.

La messagerie utilise les `AdminRecord` existants, avec `threadId` stable,
lecture et notifications. Un établissement ne peut adresser un message
qu'à ses joueurs affiliés ou à ses propres administrateurs. Les messages
du joueur sont limités à son établissement actif.
`POST /admin/player-notifications` permet à une institution de notifier
ses joueurs actifs par classe (`CLASS`), niveau (`LEVEL`) ou établissement
entier (`ALL`). Le destinataire est calculé depuis l'affiliation active ;
chaque notification possède sa propre ligne persistante. Les notifications
individuelles restent disponibles sous `/admin/players/:id/notifications`.

## Données anciennes et limites observées

La base locale comptait trois comptes `LEARNER` antérieurs à cette migration,
tous sans e-mail vérifié ni profil scolaire exploitable. Ils n'ont pas été
rattachés par supposition. Pour les corriger, récupérer d'abord une preuve
du profil et de l'établissement, puis créer le `PlayerProfile` et, le cas
échéant, une affiliation `DECLARED` après contrôle de l'identifiant réel.
Conserver les identifiants, activités et justificatifs d'origine. Ne jamais
transformer un justificatif ancien en `VERIFIED` sans examen.
Après `npm run build`, `node dist/scripts/audit-player-data.js` produit un
inventaire en lecture seule des anomalies par identifiant. Il permet de
préparer un rapprochement contrôlé et de vérifier qu'une correction ne crée
pas de nouvelle incohérence.

La vérification visuelle complète d'une inscription et d'une récupération
exige un service e-mail de test et une boîte autorisée. OAuth, activités,
progression détaillée, diffusion de contenus et toutes les interfaces Admin
nécessitent encore des tests croisés avant de déclarer le parcours complet
opérationnel.

Un test d'intégration local reproductible est disponible avec
`RUN_PLAYER_API_SMOKE=1 node scripts/player-api-smoke.mjs` après le build et
les migrations locales. Il emploie un webhook e-mail local temporaire,
exerce l'OTP, l'affiliation, les décisions, les messages, la récupération de
mot de passe, les notifications de classe et l'isolation, puis supprime ses
comptes et fichiers de test. Ce webhook prouve le contrat technique d'envoi ;
il ne prouve pas la livraison d'un e-mail par un prestataire réel.
Un essai visuel du formulaire Web a confirmé la sélection du profil élève et
l'affichage du formulaire lié à l'école vérifiée. La fenêtre Edge était
simultanément utilisée par une autre session ; l'interface changeait pendant
la saisie. L'essai visuel complet n'a donc pas été conclu et doit être repris
dans un navigateur isolé. Aucun compte n'a été créé par cet essai visuel.
