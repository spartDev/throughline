# L’Epic porte les observations, les arbitrages et le bilan humain

Une équipe peut abandonner un plan pour de bonnes raisons sans jamais atteindre son [Outcome visé](0009-outcome-vise-dans-les-metadonnees-de-l-epic.md). À l’inverse, une hypothèse réfutée peut faire trouver une solution. La page Epic doit permettre de retrouver l’observation déterminante, la raison du choix, son application et ce qu’il reste à vérifier.

Au Dernier commit, `metadata.outcome` garde exactement son sens et reste la cible actuelle. La clé facultative `metadata.throughline_learning` contient un **objet JSON** de version 1. Le JSON sérialisé dans une chaîne ne convient pas. Chaque épisode décrit un essai. Les dates de disponibilité et d’arbitrage, le lien entre les faits, l’intention initiale et le bilan sur la cible sont déclarés par leurs auteurs. Seul un changement de ticket et sa date peuvent être confirmés par l’historique. Throughline reste en lecture seule.

## Exemple pour l’agent qui tient l’Epic

Dans cet atelier fictif, la cible figure déjà dans `outcome`. L’agent peut commencer par une seule hypothèse, ajouter les observations à mesure qu’elles deviennent disponibles, puis consigner le choix humain. Il conserve les autres épisodes. Voici le contenu de `apprentissage.json` à l’étape où le contrôle reste à faire.

```json
{
  "throughline_learning": {
    "version": 1,
    "episodes": [{
      "id": "tri",
      "targetAtStart": "Préparer chaque lot en moins de dix minutes.",
      "hypothesis": "Les étiquettes illisibles ralentissent le tri.",
      "decisionRule": "Abandonner le nouveau papier si le tri ne cause aucun retard.",
      "experiment": {
        "description": "Observer quinze départs à l’atelier.",
        "startedAt": "2026-11-02T08:00:00Z",
        "observationAnchorAt": "2026-11-02T08:00:00Z",
        "observeAfterDays": 7
      },
      "evidence": [{
        "id": "releve",
        "availableAt": "2026-11-09T08:00:00Z",
        "sourceKind": "user_observation",
        "reference": "registre-21",
        "observation": "Les cinq retards viennent de lots incomplets avant le tri.",
        "verdict": "refuted"
      }],
      "arbitrations": [{
        "id": "papier",
        "evidenceIds": ["releve"],
        "decisiveEvidenceId": "releve",
        "decidedAt": "2026-11-09T13:00:00Z",
        "choice": "stop",
        "reason": "Toutes les étiquettes ont été lues du premier coup.",
        "planBefore": "Commander un autre papier.",
        "planAfter": "Contrôler les lots dès leur arrivée."
      }],
      "changes": [{
        "id": "renoncement",
        "arbitrationId": "papier",
        "effectiveAt": "2026-11-10T09:00:00Z",
        "kind": "declined_ticket",
        "reference": "atelier-42",
        "basis": "history"
      }],
      "followUp": {
        "question": "Tous les lots sont-ils prêts en moins de dix minutes ?"
      }
    }]
  }
}
```

**Un seul rédacteur à la fois sur cette clé.** Avant chaque écriture, relire l’Epic et réunir les modifications dans l’objet complet. Avec bd 1.3.1, l’option `--metadata @fichier.json` préserve les clés voisines. Deux mises à jour concurrentes de `throughline_learning` remplacent chacune l’objet entier. Un agent qui modifie la règle sur une copie ancienne peut ainsi effacer le relevé ajouté par un autre. La commande suivante s’exécute hors de Throughline, dans le Projet concerné, après avoir remplacé l’identifiant et les données fictives.

```bash
bd update atelier-1 --metadata @apprentissage.json
```

Quand une personne a contrôlé l’effet, remplacer seulement le contenu de `followUp` dans le fichier à jour, puis appliquer l’objet complet. Dans cet exemple, l’hypothèse était réfutée et la cible a été atteinte.

```json
{
  "question": "Tous les lots sont-ils prêts en moins de dix minutes ?",
  "observedAt": "2026-11-17T10:00:00Z",
  "observation": "Sur vingt lots, le plus long a pris neuf minutes.",
  "reference": "registre-22",
  "verdict": "achieved"
}
```

## Contrat de lecture

- `episodes` est un tableau. Chaque épisode a un `id` unique dans l’Epic. La cible de départ, l’hypothèse, la règle et l’expérience sont facultatives. `observeAfterDays` (entier de 0 à 36 500) est un délai prévu à partir de `observationAnchorAt`. Il ne date aucune observation.
- `evidence`, `arbitrations` et `changes` peuvent manquer ou être vides. Chaque liste a ses propres identifiants uniques dans l’épisode. Chaque preuve cite sa source et son observation. Les libellés de source connus sont `user_observation`, `metric`, `test_result` et `interview`. Les autres sont du texte. Le verdict facultatif sur l’hypothèse vaut `confirmed`, `refuted` ou `inconclusive`. Une observation peut rester sans choix ni verdict.
- Un arbitrage cite les preuves disponibles dans `evidenceIds`, sans répétition. Sa preuve déterminante `decisiveEvidenceId` appartient à cette liste et ne détermine qu’un arbitrage. Une preuve citée en appui ne crée aucune attente supplémentaire. Les choix admis sont `scale`, `adjust`, `stop`, `investigate` et `maintain`. Une adaptation exige un motif et des plans avant et après distincts. Un maintien est un résultat à part. Un changement ou des plans contradictoires le rendent incohérent.
- Un changement cite l’arbitrage par son identifiant. Avec `basis: "declared"`, sa référence et sa date constituent une déclaration, par exemple `kind: "control_applied"` et `reference: "journal atelier 19"`. Avec `basis: "history"`, seuls `declined_ticket` et `delivered_ticket` sont vérifiables. La référence est alors l’identifiant exact d’un ticket du même Projet. Aucun autre Projet, fichier ou lien externe n’est consulté. La date ou le titre ne servent jamais à choisir le ticket.
- La même clôture ne peut compter deux fois dans un épisode. Répéter une référence de ticket avec `basis: "history"` rend l’épisode ambigu, même en changeant l’identifiant du changement ou de l’arbitrage. Deux épisodes distincts peuvent citer le même ticket.
- Le contrôle facultatif porte sur la cible de l’épisode, que rappelle `targetAtStart` quand elle est précisée. Une simple question suffit pour un contrôle en attente. Pour établir un bilan humain, il faut la question, la date du relevé, le fait observé, la référence et le verdict `achieved`, `missed` ou `inconclusive`. Ce relevé doit être strictement postérieur aux applications de l’épisode, ou à l’arbitrage pour un maintien. Une vérification historique indisponible n’efface pas un relevé humain dont la chronologie déclarée tient. Aucune Livraison, aucun verdict d’hypothèse et aucun calcul d’Avancement ne valent bilan.
- Un identifiant interne compte de 1 à 128 lettres, chiffres, points, tirets et tirets bas et commence par une lettre ou un chiffre. La référence de ticket admet la même forme sur 255 caractères. Les textes libres sont bornés à 2 048 caractères. Une liste admet 64 entrées, une Epic 64 changements au total. L’objet compact est plafonné à 65 536 unités UTF-16. Les deux épisodes homonymes sont écartés. Un lien hors de son épisode, une référence répétée, la désignation d’un Projet (`project` ou `projectId`) ou une correction par `supersedesId` rendent l’épisode illisible. Les autres épisodes valides restent visibles. Une forme ou une version inconnue est signalée sans publier les données brutes.

## Temps et vérification

Les dates sont des instants ISO avec secondes et fuseau obligatoire (`Z` ou décalage de type `+01:00`), avec au plus trois décimales de seconde. On compare des millisecondes, sans arrondir à un nombre de jours. L’affichage prend le fuseau du navigateur (ADR 0004).

- De la disponibilité **P** jusqu’à l’arbitrage **D**, la preuve attend un choix. Après ce choix, l’attente d’application part de **D**. L’âge se mesure à l’instant de lecture.
- Pour le premier changement effectif **C**, le Délai d’adaptation est **C − P**, décomposé en **D − P** et **C − D**. L’exemple donne 5 h pour décider, 20 h pour appliquer, soit 25 h. Une date absente, illisible, future ou inversée, une égalité ou deux premiers changements ex æquo ne permettent aucun délai. Le premier changement non vérifiable ne cède pas sa place à un autre.
- Pour plusieurs changements, le délai exige de pouvoir identifier le premier. Si la lignée montre qu’une Livraison annoncée plus tard le précède ou tombe au même instant, le délai reste incertain. Pour le bilan, on vérifie une autre condition. Le relevé doit suivre **toutes** les applications, à leurs dates déclarées et aux dates de clôture connues. Deux changements simultanés permettent donc un bilan postérieur. Une nouvelle observation sans arbitrage ne l’efface pas.
- La lignée du premier parent (ADR 0001) doit montrer un ticket passant d’un statut non fermé à fermé à l’instant exact de `effectiveAt`. On exige une clôture encore valable, un ticket mesuré et une cause stable depuis cette clôture. Un Abandon, une Epic, une Barrière, un ticket supprimé, rouvert ou créé déjà fermé ne conviennent pas. La date de fiche, une horloge corrigée et une branche parallèle ne constituent pas des preuves.
- Pour un Renoncement, le label `declined` doit être présent dès la clôture. Pour une Livraison, il doit en être absent. Le tableau applique toujours l’ADR 0008 au Dernier commit. Un label ajouté après la clôture peut donc y donner un Renoncement sans en attester l’instant. La première présence observée de la clé d’apprentissage sur l’Epic est affichée séparément quand la lignée le permet. Elle ne date aucune de ses entrées.
- Après une migration, Dolt peut rendre illisible un ancien label ou type de lien. La cause de clôture reste alors inconnue pour le ticket concerné, ou pour tous les tickets fermés à ce commit si l’identifiant aussi est illisible. Une clôture ultérieure reste vérifiable.

## Conséquences

Le tableau détecte la présence de la clé dans le groupe de lecture de l’Outcome visé, avec le même repli pour un ancien schéma. Seule la page d’une Epic concernée appelle `GET /api/projects/:projectId/issues/:issueId/learning`. Le serveur lit la clé typée au Dernier commit, puis les instantanés de la lignée pour toutes les références à la fois, sur la voie `analysis` du client vérifié (ADR 0003 et 0005). Si la lignée ne correspond plus au même commit, elle ne confirme rien. L’historique des labels fait partie des tables surveillées. Un changement de commit invalide la lecture avec celle des tickets.

Le calcul pur de `src/domain/learning.ts` reçoit l’horloge et les traces de clôture. Il ne tient aucun journal en parallèle de l’historique. Les données ne modifient ni le kanban, ni le Brief, ni les métriques. Le bilan est propre à l’épisode, sans notation ou classement.
