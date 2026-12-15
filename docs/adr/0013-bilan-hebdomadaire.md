# Le Bilan hebdomadaire raconte les faits datés de chaque Épisode d’apprentissage

Une observation reçue le dimanche peut conduire à un Arbitrage le lundi et à un bilan humain la semaine suivante. Pour savoir ce que l’équipe a appris, on lit ces trois semaines séparément. Le [contrat de l’Epic](0012-apprentissage-sur-l-epic.md) fournit les faits et leurs liens. Le Rapport de rétrospective du flux reste indépendant.

## Lecture

Métriques et la liste des Epics donnent accès à `/p/:projectId/metrics?week=AAAA-MM-JJ`. Le lundi désigne la semaine. Les paramètres du flux sont conservés. Un lien vers `/p/:projectId/epics?epic=…&episode=…&week=…` ouvre l’épisode cité, avec un retour à la semaine.

Seul le bilan appelle `GET /api/projects/:projectId/learning`. Sur la voie `analysis` du client contrôlé, le serveur lit les Epics au Dernier commit, puis la lignée du premier parent pour les références de tickets réunies. Il réutilise le décodage et les contrôles de l’ADR 0012. Si le commit a changé entre les lectures ou si l’histoire est indisponible, les déclarations restent lisibles et aucune clôture n’est attestée. Un nouveau commit invalide les données avec les tickets.

Le navigateur reçoit les données typées et les traces utiles. Il calcule les semaines en mémoire dans le Fuseau de l’utilisateur, du lundi à minuit inclus au lundi suivant exclu. La semaine en cours va jusqu’à maintenant inclus. Les attentes vieillissent jusqu’à cette borne, avec une Durée écoulée. Pour une observation prévue, le délai se compte sur l’horloge du calendrier à partir de `observationAnchorAt`. L’échéance n’est dépassée qu’une fois ce délai écoulé, sans verdict.

## Portée

Les étapes postérieures restent masquées. Avant un arbitrage, ses appuis déjà disponibles ne créent aucune attente supplémentaire dès que sa preuve déterminante est connue. Une clôture connue peut encore contredire la date du premier changement, même si son application est annoncée pour une semaine ultérieure. Deux applications simultanées vérifiées après le choix restent vérifiées, sans délai attribué.

Chaque épisode donne un seul récit avec ses sources, ses arbitrages et son éventuel bilan humain. Une application de cette semaine peut avoir des causes plus anciennes, données en contexte. Les changements vérifiés puis déclarés passent en tête. Un épisode sans fait nouveau peut encore attendre un choix, une application ou une observation.

Le bilan se recalcule à partir des Epics encore présentes et de leurs corrections au Dernier commit. Il ne reconstitue pas leurs anciennes versions. Les titres reflètent le Dernier commit. Une action attestée ne prouve ni la raison de l’Arbitrage ni l’atteinte de l’Outcome visé.

Le texte complet et son aperçu reprennent aussi les épisodes et les sources repliés. La variante anonyme écrit seulement la période, les catégories du domaine et leurs effectifs. Le texte libre n’entre jamais dans sa composition. La copie se fait localement, sur demande.
