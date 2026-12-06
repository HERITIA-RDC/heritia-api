# HERITIA — Rapport de test E2E des interfaces administratives

Date d’exécution : 25 novembre 2026  
Exécution : navigateur réel, build de production `heritia-admin` et API locale issue de la branche courante

## Résultat global

| Contrôle | Résultat |
|---|---:|
| Vérifications E2E dans l’interface | **112/112 réussies** |
| Entrées de sidebar ouvertes | **60/60** |
| Erreurs JavaScript du navigateur | **0** |
| Requêtes réseau en erreur | **0** |
| Tests automatisés backend | **19/19 réussis** |

Les trois comptes réels disponibles ont été utilisés successivement : Admin
École, Admin HERITIA et Super Admin. Les actions ont été effectuées depuis les
pages du site, avec les boutons, formulaires, confirmations et changements de
statut visibles par l’utilisateur.

## Navigation des trois interfaces

| Interface | Sections testées | Résultat |
|---|---:|---:|
| Admin École | 14 | 14/14 |
| Admin HERITIA | 23 | 23/23 |
| Super Admin | 23 | 23/23 |
| **Total** | **60** | **60/60** |

Chaque entrée visible de la sidebar a été ouverte dans le navigateur. Aucun
écran n’a produit d’erreur JavaScript ou d’échec HTTP pendant le parcours.

## Messagerie et notifications

Une conversation complète a été exécutée entre les trois interfaces :

1. Admin École → Admin HERITIA ;
2. Admin HERITIA → Super Admin ;
3. Super Admin → Admin École.

Pour chaque étape, le destinataire a reçu la notification, ouvert le message et
envoyé sa réponse. Les actions « marquer comme lu » et « tout marquer comme lu »
ont également été vérifiées.

La messagerie a été testée avec trois largeurs réelles :

| Format | Largeur | Résultat |
|---|---:|---:|
| Mobile | 390 px | Validé, sans débordement horizontal |
| Tablette | 820 px | Validé, sans débordement horizontal |
| Ordinateur | 1 440 px | Validé, sans débordement horizontal |

## Création et validation de contenu

Le compte École a créé et soumis les contenus suivants depuis les formulaires
du site :

| Type | Titre utilisé | Statut final |
|---|---|---:|
| Article | `Article UI Mémoire 20261125122724` | Publié |
| Contribution | `Contribution UI Mémoire 20261125122724` | Publiée |
| Expédition | `Expédition UI Mémoire 20261125122724` | Publiée |

L’Admin HERITIA a ensuite ouvert chacun de ces éléments, effectué la revue,
l’approbation et la publication dans sa propre interface.

L’Admin HERITIA a aussi créé puis conduit jusqu’à la publication :

| Module | Titre utilisé | Statut final |
|---|---|---:|
| Musée | `Musée UI 20261125122724` | Publié |
| Parc | `Parc UI 20261125122724` | Publié |
| Explorer | `Explorer UI 20261125122724` | Publié |
| Chronologie | `Chronologie UI 20261125122724` | Publié |

Le trésor hebdomadaire `Trésor UI Mémoire 20261124212435`, créé lors du premier
passage réel du même scénario, était déjà actif et publié. Le dernier passage
n’en a donc pas créé un second pour la même semaine.

## Paramètres

- Admin École : les 8 catégories de paramètres ont été ouvertes ;
- Admin HERITIA : les 6 catégories ont été ouvertes ;
- Super Admin : les 6 catégories ont été ouvertes ;
- la préférence de notification a été modifiée, enregistrée, vérifiée puis
  restaurée sur les trois comptes.

## Visibilité publique vérifiée

Les routes publiques non authentifiées ont été interrogées après les
publications :

| Route | Statut | Résultat au moment du test |
|---|---:|---:|
| `/api/v1/content/weekly-treasures?currentWeek=true` | 200 | 1 trésor actif |
| `/api/v1/content/contributions` | 200 | 9 contributions |
| `/api/v1/content/expeditions` | 200 | 9 expéditions |

Cela confirme que les contenus publiés par les interfaces administratives sont
accessibles aux consommateurs publics de `heritia-web`.

## Corrections backend appliquées pendant le test

1. L’école peut désormais voir les administrateurs centraux HERITIA comme
   destinataires de messagerie, tout en conservant l’isolation de son espace.
2. Les rôles institutionnels disposent de `communities.read`, nécessaire au
   chargement du contexte utilisé par l’interface.
3. Une migration PostgreSQL applique cette permission aux rôles déjà présents.
4. Les contributions reçoivent automatiquement un slug à partir du titre quand
   le formulaire envoie un slug vide.
5. La publication et la republication d’un trésor personnel utilisent la
   permission exposée par l’interface École, avec maintien du contrôle de
   propriété côté serveur.
6. Les permissions d’affectation, la lecture des administrateurs internes et
   l’isolation des dossiers de vérification ont été corrigées lors de la phase
   précédente du même audit.

## Validation technique

| Contrôle | Résultat |
|---|---:|
| Build de production `heritia-admin` | Réussi, 3 245 modules |
| Build TypeScript et génération Prisma | Réussis |
| Vérification TypeScript | Réussie |
| ESLint backend | Réussi |
| Tests automatisés backend | 19/19 réussis |
| Migration `20261124180000_institution_assignment_permissions` | Appliquée |
| Migration `20261124220000_institution_communities_read_permission` | Appliquée |

## Limites restantes dans `heritia-admin`

Les parcours ci-dessus sont validés, mais l’application complète ne peut pas
encore être annoncée comme terminée à 100 %. L’inspection du frontend a révélé
les points suivants :

1. aucune bibliothèque de sons ni préférence d’activation/désactivation des
   sons de notification n’est encore intégrée ;
2. le bouton de photo de profil affiche explicitement que le téléversement est
   indisponible, alors que le backend possède maintenant les services média ;
3. les préférences d’e-mail sont sauvegardées, mais le texte de l’interface
   indique que le service d’envoi d’e-mails n’est pas encore connecté ;
4. l’ouverture d’un message déclenche inutilement une confirmation avant le
   marquage comme lu, car le frontend traite cette lecture comme une mutation
   sensible générique.

Ces quatre corrections appartiennent au dépôt `heritia-admin`. Ce dépôt était
accessible en lecture uniquement pendant cette exécution ; elles n’ont donc pas
pu être modifiées depuis le workspace `heritia-api`.

## Conclusion

Les navigations, la communication croisée, les notifications internes, les
créations, les revues, les publications, les paramètres testés et la visibilité
publique ont tous réussi dans le navigateur. Le backend et ses migrations sont
validés. La prochaine phase doit rendre `heritia-admin` modifiable afin de
traiter les quatre limites frontend documentées ci-dessus, puis relancer le même
scénario E2E comme test de non-régression.
