# Learning Velocity suit les observations d’un Projet jusqu’à la lecture

Une observation du dimanche peut conduire à changer le plan le mardi. Le [Bilan hebdomadaire](0013-bilan-hebdomadaire.md) du dimanche montre une attente. **Learning Velocity** rattache le changement à l’observation du dimanche, même quand on relit cette semaine des mois plus tard.

## Deux bornes différentes

La période sélectionne les observations devenues disponibles dans le Fuseau de l’utilisateur, de minuit le premier jour inclus à minuit le lendemain du dernier jour exclu. L’analyse suit leur sort jusqu’à l’instant du calcul inclus. Elle reprend les [vérifications de l’Epic](0012-apprentissage-sur-l-epic.md) et la projection du Bilan à cette seconde borne. Les corrections du Dernier commit peuvent modifier une ancienne cohorte.

Un cas associe une Epic, un Épisode d’apprentissage et une observation déterminante ou indépendante. Un appui qui détermine aussi un autre Arbitrage garde son propre cas. Les preuves sans date ou sans source exploitable restent hors de toute période. La couverture et les Epics illisibles se lisent sur le Projet entier.

## Mesures

De la preuve **P** à l’Arbitrage **D**, l’attente court depuis **P**. Pour un choix de changer encore à appliquer, elle court depuis **D**. Le premier changement effectif **C** donne trois Durées écoulées, **D − P** pour décider, **C − D** pour appliquer et **C − P** pour s’adapter. Un maintien n’a aucun Délai d’adaptation. Une date douteuse, un ordre ambigu ou une clôture contredite ne produit aucun délai certain. Un bilan humain sur l’Outcome visé compte une fois par épisode, quel que soit le nombre de cas ou de Livraisons.

Les changements vérifiés et déclarés ont chacun leur distribution. La médiane de chaque durée se calcule directement à partir de quatre mesures de même origine. Le 85ᵉ centile du délai total en exige dix. Ces seuils de présentation ne garantissent aucune signification statistique.

La lecture à sept jours retient les choix de changer exploitables dont **P** remonte à 168 heures au moins. Le dénominateur inclut les Arbitrages tardifs et les applications en attente. Parmi ces cas, les changements vérifiés et ceux déclarés dans les 168 heures suivant **P**, borne comprise, sont distingués. Sans cas admissible, la part reste inconnue.

## Accès

Le lien `/p/:projectId/metrics?velocity=1` reprend les dates des Métriques ou le lundi du Bilan (`week`). Choisir `velocityRange=7d|30d|90d` conserve les paramètres de départ. Les liens vers les épisodes gardent cette adresse pour le retour. La vue réutilise à la demande la lecture du Bilan, son cache et son invalidation en direct. Changer de période recalcule les cas dans le navigateur. Les exports du flux et du Bilan restent indépendants.
