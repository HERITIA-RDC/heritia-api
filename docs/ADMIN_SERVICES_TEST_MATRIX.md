# HERITIA — Matrice de validation des services administratifs

Dernière mise à jour : 24 novembre 2026

## Objectif

Ce document conserve une trace vérifiable des services testés entre
`heritia-api`, `heritia-admin` et les routes publiques consommées par
`heritia-web`. Un service n'est marqué comme validé que lorsqu'un test réel a
été exécuté avec un compte autorisé et, lorsque nécessaire, un compte non
autorisé.

## Comptes de validation disponibles

| Compte | Rôle | Usage des tests |
|---|---|---|
| Super administrateur HERITIA | `ADMIN` | Contrôle total et vérification des restrictions |
| Administrateur HERITIA | `HERITIA_ADMIN` | Validation, révision, approbation et publication |
| École Gardien de la Mémoire Congolaise | `SCHOOL_ADMIN` | Services limités à une institution |

Les mots de passe ne sont jamais inscrits dans ce document. Les comptes
centraux sont initialisés depuis les variables de bootstrap ignorées par Git.

## Résultats exécutés

| Service | Super Admin | Admin HERITIA | Admin École | Résultat |
|---|---:|---:|---:|---|
| Connexion par identifiant `.heritia.org` | Testé | Testé | Testé | Validé |
| Liste des institutions | Toutes | Toutes | Institution propre | Validé |
| Liste des utilisateurs | Toutes | Toutes | Utilisateurs de l'institution | Validé |
| Lecture et écriture des paramètres | Testé | Testé | Testé dans son espace | Validé |
| Refus d'un espace étranger | N/A | N/A | Testé | Validé, réponse `403` |
| Envoi d'un message | Testé | Testé | Réception testée | Validé |
| Confidentialité de la messagerie | Testé | Testé | Testé | Validé |
| Notification d'un nouveau message | N/A | Envoi testé | Réception testée | Validé |
| Marquage lu/non lu | N/A | N/A | Testé | Validé |
| Demande de remplacement d'un document | Décision testée | Couvert par la même permission | Notification reçue | Validé côté API |
| Création enrichie d'un article | Lecture testée | Lecture et validation | Création testée | Validé |
| Soumission d'un article | N/A | Réception testée | Soumission testée | Validé |
| Publication vers l'API publique | N/A | Publication testée | Publication refusée | Validé |
| Archivage et retrait du contenu public | N/A | Testé | N/A | Validé |
| Contribution complète vers HERITIA Web | Contrôle disponible | Révision et publication | Création et soumission | Validé |
| Trésor hebdomadaire | Publication et nettoyage | Publication et archivage | Création testée | Validé |
| Corbeille | Suppression définitive | Archivage | Consultation et restauration limitée à l'école | Validé |

Les contenus créés pour vérifier le flux public ont été archivés après le
test. Ils ne sont donc plus retournés par les routes publiques.

## Workflow documentaire validé

Lorsqu'un examinateur demande le remplacement d'une pièce :

1. le document passe à `REPLACEMENT_REQUIRED` ;
2. la demande passe à `REVISION_REQUIRED` ;
3. une notification `REVISION_REQUIRED` cible uniquement le demandeur ;
4. la notification pointe vers `/access-status` ;
5. la route de remplacement n'accepte que le document concerné ;
6. le dossier revient à l'examen après le remplacement des pièces demandées.

Route de remplacement disponible :

```text
POST /api/v1/admin-access/me/application/documents/:documentId/replacement
```

## Création enrichie d'un article

Le contrat de création prend maintenant en charge : titre, sous-titre, slug,
catégorie, résumé, contenu complet, auteur, langue, mots-clés, lieu, période,
date du contenu, image de couverture, galerie, audio, vidéo, sources,
références, métadonnées SEO, mise en avant et durée de lecture.

Le workflow vérifié est :

```text
École : brouillon → soumission
HERITIA : examen → approbation → publication → archivage
```

Une institution ne peut consulter ou modifier que ses propres contenus. Les
administrateurs centraux peuvent traiter l'ensemble des contenus soumis.

## Les quatorze interfaces à couvrir

| Interface | Compte réel disponible | État actuel |
|---|---:|---|
| Super Admin | Oui | 23/23 sections de sidebar validées |
| Admin HERITIA | Oui | 23/23 sections de sidebar validées |
| Admin École | Oui | 14/14 sections de sidebar validées |
| Admin Université | Non | Contrat et permissions communs, test réel restant |
| Admin Musée | Non | Contrat et permissions communs, test réel restant |
| Admin Parc national | Non | Contrat et permissions communs, test réel restant |
| Admin Communauté | Non | Contrat et permissions communs, test réel restant |
| Enseignant | Non | Contrat et permissions communs, test réel restant |
| Chercheur | Non | Contrat et permissions communs, test réel restant |
| Historien | Non | Contrat et permissions communs, test réel restant |
| Archéologue | Non | Contrat et permissions communs, test réel restant |
| Professionnel du patrimoine | Non | Contrat et permissions communs, test réel restant |
| Professionnel de la lecture | Non | Contrat et permissions communs, test réel restant |
| Professionnel histoire et culture | Non | Contrat et permissions communs, test réel restant |

Il est incorrect d'annoncer une couverture fonctionnelle à 100 % des quatorze
interfaces tant que les onze comptes manquants n'ont pas été créés et que les
tests visuels n'ont pas été exécutés sur chaque interface.

## Travail frontend restant

Les points suivants nécessitent une modification de `heritia-admin` et un test
dans un navigateur :

- ajouter le formulaire de remplacement ciblé dans `/access-status` ;
- vérifier la messagerie aux largeurs mobile, tablette et ordinateur ;
- intégrer la bibliothèque de sons pour notifications et actions ;
- ajouter les interrupteurs permettant de désactiver séparément ces sons ;
- relier les paramètres de profil, institution, notifications, langue,
  fuseau horaire et densité à leurs effets visuels réels ;
- exposer tous les champs enrichis du formulaire d'article ;
- tester les quatorze tableaux de bord avec leurs comptes respectifs.

## Commandes de contrôle backend

```powershell
npm run build
npm test
npm run lint
```

État de la dernière exécution : compilation réussie, 18 tests automatisés
réussis et aucune erreur ESLint. Le détail des 60 sections est conservé dans
`docs/ADMIN_SIDEBAR_E2E_REPORT.md`.
