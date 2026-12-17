# La demande de décision se lit sur le ticket À valider

Un titre peut encore poser une question déjà tranchée. Une note peut mêler la décision du jour à celles des semaines précédentes. La [File de décisions](0011-file-de-decisions-et-porte-humaine-saturee.md) et le Brief du matin montrent la demande que l’orchestrateur a écrite sur le ticket. Throughline ne la déduit ni du titre ni des notes et reste en lecture seule.

## Règle à reprendre par l’orchestrateur

En passant un ticket À valider, écrire ou remplacer `metadata.throughline_decision` sur **ce ticket**. Préserver les autres clés. À chaque nouveau relais, actualiser la question, la date et les choix. Supprimer la clé si la demande ne s’applique plus. L’instant déclaré ne déclenche aucune Transition.

L’[exemple JSON prêt à reprendre](examples/throughline_decision.json) décrit un atelier fictif. Trois options s’offrent à lui pour présenter ses lots incomplets. L’orchestrateur recommande de les placer en tête pour conserver une seule page de contrôle. Il cite un essai et signale le retour encore manquant d’un autre atelier. Les tests relisent directement cet exemple.

## Contrat v1

La valeur est un objet JSON. Une chaîne qui contient sa sérialisation est illisible. Les champs admis sont ceux du tableau, aux noms et à la casse indiqués.

| Champ | Valeur |
| --- | --- |
| `version` | Nombre `1` obligatoire. |
| `question` | Texte obligatoire de la décision attendue. |
| `requestedAt` | Instant obligatoire de la demande, au format ISO 8601 avec secondes et fuseau explicite. |
| `options` | Liste obligatoire, vide si aucun choix n’est proposé. Chaque objet contient un `id` unique, un libellé `label` et une conséquence `consequence`. |
| `recommendation` | Facultatif. Objet contenant l’`optionId` exact d’une des options et la raison `reason`. |
| `provided` | Facultatif. Liste des pièces déclarées disponibles, chaque objet contenant les textes `type`, `label` et `reference`. |
| `missing` | Facultatif. Liste des libellés des pièces déclarées manquantes. |

Les textes contiennent au moins un caractère visible et au plus 2 048 unités UTF-16. Un identifiant d’option commence par une lettre ou un chiffre et accepte ensuite lettres, chiffres, points, tirets et traits de soulignement, sur 128 caractères au plus. L’instant suit les mêmes contrôles que l’[apprentissage sur l’Epic](0012-apprentissage-sur-l-epic.md). Il peut comporter jusqu’à trois chiffres après le point des secondes. Le fuseau s’écrit `Z` ou avec un décalage borné à ±14:00. Les jours impossibles sont refusés. Chaque liste est limitée à 64 entrées et l’objet compact à 65 536 unités UTF-16 après décodage.

Un champ inconnu ou invalide, même dans une pièce, invalide la demande entière. Le ticket reste dans la File avec « Demande illisible ». Aucun repli ne masque cette erreur.

## Ce que montrent les deux vues

1. Une déclaration valide fournit la question, sa provenance « Demande structurée », sa date, le nombre d’options et, le cas échéant, le libellé et la raison du choix recommandé. Throughline ne suit aucune référence et ne certifie aucune pièce.
2. Si la clé ou la colonne manque, la [Barrière humaine](0010-barriere-lue-a-son-type-hors-des-mesures.md) peut fournir sa raison. L’historique doit établir un lien bloquant direct, encore actif ou interrompu par la clôture de la Barrière dans les 60 secondes avant ou après l’entrée À valider, bornes comprises. Une question antérieure à la dernière sortie d’À valider ou à la dernière Réouverture du ticket est écartée. Le maintien commencé le plus récemment l’emporte, puis le premier identifiant de Barrière si deux maintiens commencent au même commit. La date est celle du début de ce maintien. Sa raison est reprise telle quelle, sans en déduire de choix. Dans une succession de Barrières, le début de l’attente peut donc précéder la dernière question.
3. Faute de raison, on lit « Question non renseignée ».

La question concerne le ticket dès que la Barrière est ouverte et le lien posé, au plus tardif de ces deux commits. Un nouveau lien à une Barrière partagée peut donc suivre une sortie d’À valider ou une Réouverture du ticket. La Réouverture seule ne renouvelle aucun lien. Un lien retiré avant la clôture de la Barrière ne donne aucune question, même si les dates coïncident. L’[ordre des commits](0001-historique-dolt-source-unique.md) distingue ces changements même après correction des dates. Un maintien observé entre deux commits de même date peut ainsi fournir une raison sans allonger l’attente.

L’analyse lit la seule clé des tickets À valider au Dernier commit dans le processus Dolt de l’état courant. Le résumé transmis à la File exclut les autres métadonnées, les pièces et les références. Le kanban et les fiches ne demandent aucune de ces déclarations. L’historique reste seul à établir les passages de relais, les Réouvertures et les passages En intégration. La déclaration ne modifie ni l’âge ni les Questions bloquantes.

Si un statut vient d’un commit absent de la lignée lue, l’analyse relit une fois l’historique, liens compris. Si le décalage persiste, elle ajoute les commits supplémentaires dans l’ordre de la requête des statuts, tous tickets confondus. Elle corrige alors les dates de toute la lignée selon l’[ADR 0001](0001-historique-dolt-source-unique.md), sans dépasser l’instant de lecture. À date égale, le rang du commit départage les changements. Ceux d’un même commit restent simultanés. Les liens partagent les dates corrigées, mais leur historique s’arrête au dernier commit de la lignée lue pour eux. Un statut plus récent ne prouve aucun retrait de lien.

Dolt limite chaque demande à 393 216 octets avant transfert pour laisser place aux échappements JSON. Si la réponse entière dépasse le plafond du client, l’analyse relit le groupe avec les demandes de 65 536 octets au plus. Si ce plafond est encore dépassé, elle le relit une dernière fois avec les seuls types. Toute demande présente dont la valeur n’a pas été transmise apparaît comme « Demande illisible », même si elle était valide. Seule une clé absente permet de reprendre la raison d’une Barrière.
