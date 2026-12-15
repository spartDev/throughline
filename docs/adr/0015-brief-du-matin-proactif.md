# Le Brief du matin rappelle les choix à appliquer et les effets à mesurer

Un Arbitrage peut attendre longtemps après l’arrivée d’une preuve. Une fois le plan modifié, l’équipe peut encore ignorer son effet. Le Brief montre le plus ancien cas de chaque sorte avant la [File de décisions](0011-file-de-decisions-et-porte-humaine-saturee.md). Les autres se déplient sur place. Ces rappels ne changent ni les validations, ni la capacité, ni les Signaux.

## Deux points de départ

Le calcul reprend les [contrôles de l’Epic](0012-apprentissage-sur-l-epic.md) et la projection de [Learning Velocity](0014-learning-velocity.md) à l’instant du calcul inclus. La preuve **P** peut être ancienne. Aucune période ne filtre les épisodes.

- **À appliquer** apparaît une fois par choix de changer encore en attente, à partir de **D** + 168 heures écoulées, borne comprise. **D** est l’instant déclaré de l’Arbitrage. L’application retire ce rappel.
- **Effet à mesurer** apparaît dès qu’un changement exploitable est vérifié ou déclaré, une fois par épisode. L’âge et la provenance se rapportent à la dernière application fiable. Des applications simultanées peuvent établir un changement même sans Délai d’adaptation. À égalité, les deux provenances sont indiquées si nécessaire. La question ouverte prime sur la cible de départ puis sur le nouveau plan. Un autre choix encore à appliquer reste distinct.
- Seul un bilan humain valide, strictement postérieur aux applications, retire le contrôle, quel que soit le verdict. Un bilan incomplet ou incohérent demande vérification. Sans effet fiable auquel rattacher cet avertissement, le Brief signale une lecture partielle.

Une clôture déjà connue peut contredire la date annoncée pour une application à venir. Elle rend la lecture partielle et invalide l’attente ou les premiers changements qu’elle précède ou rejoint, même ex æquo. Un premier changement strictement antérieur reste fiable. Si la lignée devient indisponible, le Brief écarte les seuls Arbitrages qui dépendent de ces vérifications.

À âge égal, l’ordre suit les identifiants du Projet, de l’Epic, de l’épisode puis de l’Arbitrage. Le lien vers l’épisode ajoute `brief=effect` ou `brief=apply&arbitration=…`. Ces identifiants suffisent à retrouver la ligne même depuis un lien partagé. Pour « Précédent », chaque entrée de l’historique de l’accueil garde une seule ligne de départ, celle du Brief ou celle de la File.

## Une lecture à la demande

Seul l’accueil utilise `GET /api/signals?include=decisionQueueAndBrief`, sans `project` et avec une clé de cache distincte. L’analyse garde la présence de la clé d’apprentissage par Projet et par HEAD. À chaque calcul, le serveur reprend la [lecture groupée du Bilan](0013-bilan-hebdomadaire.md) une fois par Projet concerné et vérifie ses seules références. Le temps peut franchir le seuil sans nouveau commit.

La réponse ajoute `brief.apply`, `brief.effects` et `brief.partial`. Les lignes ne contiennent que le nécessaire pour les afficher et ouvrir l’épisode. Les sources, les verdicts et les questions des bilans renseignés restent sur l’Epic. Une lecture incomplète ou une trace invérifiable laisse les autres actions visibles avec des effectifs minimaux. « Actualiser » relance le calcul. L’annulation de la requête interrompt aussi les lectures du Brief.
