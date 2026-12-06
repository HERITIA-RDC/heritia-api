# Numéro officiel du Passeport culturel

## Attribution

`heritia-api` attribue le numéro lors de la vérification OTP d'une inscription élève ou étudiant, lors de l'activation du mode joueur indépendant, ou lors de la conversion d'un compte indépendant vers un profil institutionnel. L'attribution et le changement de mode sont dans la même transaction PostgreSQL. Un profil en mode explorateur ne reçoit aucun numéro.

Le service lit `player_profiles.firstName` et `lastName`. Il enlève les espaces en bordure, normalise les accents et les ligatures courantes, puis prend la première lettre latine de chaque champ. Si l'identité ne permet pas deux lettres de A à Z, l'opération échoue avec `PASSPORT_IDENTITY_INVALID` et doit être corrigée avant réessai. Les changements ultérieurs de nom ne modifient pas un numéro déjà délivré.

Format : `XX0001-H` à `XX9999-H`. Les deux lettres sont les initiales du prénom et du nom, les quatre chiffres sont le rang dans cette série, le tiret est obligatoire et le dernier `H` signifie HERITIA. `XX0000-H` est interdit. Les 676 séries possibles ont chacune 9 999 places, soit 6 759 324 numéros au maximum. Tout changement futur de format requiert une décision distincte.

Le compteur utilise un `INSERT ... ON CONFLICT ... DO UPDATE ... RETURNING` atomique dans PostgreSQL ; l'appel verrouille aussi le profil joueur, ce qui rend les appels répétés pour le même compte idempotents. Les contraintes de base imposent l'unicité du propriétaire, du numéro et du couple initiales/numéro, ainsi que le format et les bornes. `CulturalPassport` est lié à `User` et `CulturalPassportSequence` ; le passeport reste distinct du profil, de la progression et des affiliations. Le compteur ne redescend pas après une désactivation ou une suppression logique de compte. La relation restrictive du passeport empêche la suppression physique de son propriétaire sans traitement explicite de conservation.

L'attribution de `9999` renseigne `cultural_passport_sequences.exhaustedAt` et crée, dans la même transaction, une seule notification `SYSTEM` dans l'espace central `heritia-platform`, destinée aux administrateurs HERITIA habilités. La demande suivante renvoie `409 PASSPORT_SEQUENCE_EXHAUSTED` sans réutiliser de numéro.

## Contrat API

- `GET /api/v1/players/me` retourne `culturalPassport: { passportNumber, issuedAt } | null`.
- `GET /api/v1/admin/players` retourne pour chaque joueur `culturalPassport.passportNumber` et `culturalPassport.issuedAt`.
- `GET /api/v1/admin/players/passport/:number` effectue une recherche exacte, insensible à la casse, et renvoie un joueur uniquement si le compte possède `players.read` et si le joueur appartient à son périmètre institutionnel. Les résultats absents et hors périmètre renvoient le même `404 PASSPORT_NOT_FOUND`. La route limite les demandes à 20 par minute et par IP.

Le frontend doit afficher exclusivement la valeur renvoyée par l'API, sans reconstruire les initiales ou la séquence.

## Mise en service et reprise

1. Déployer les migrations Prisma avec `npm run db:migrate:prod` : `20261204150000_cultural_passport_number` crée les tables et contraintes ; `20261204160000_cultural_passport_exhaustion_alert` ajoute le marqueur d'épuisement ; `20261204170000_cultural_passport_sequence_fk` empêche la suppression d'un compteur encore référencé.
2. Auditer les joueurs existants avec `npm run passport:backfill` (simulation, aucune écriture).
3. Corriger les noms invalides signalés, puis lancer `npm run passport:backfill:apply`.
4. Relancer la simulation : `eligible` doit être `0`. Le script est idempotent et traite les profils actifs, vérifiés, en mode `PLAYER`.

La base locale inspectée le 4 décembre 2026 ne contenait aucun joueur préexistant à reprendre. Aucune correspondance avec un ancien numéro officiel n'était nécessaire dans cette base. Sur un autre environnement, vérifier les données et le résultat de la simulation avant l'application.

## Vérification

`npm test` couvre la normalisation, le format et les bornes numériques. `npm run passport:smoke` vérifie sur PostgreSQL les émissions concurrentes avec mêmes initiales, l'idempotence pour un même compte, l'indépendance des séquences, les permissions et le périmètre institutionnel, la non-réutilisation après suppression logique, la limite `9999` et la notification unique. Le script nécessite une base locale où ses séries de test sont libres ; il retire ses comptes et compteurs après vérification.
