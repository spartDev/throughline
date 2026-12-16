# Suivre les bilans humains sur la cible actuelle de chaque Epic

La mesure des Epics démarrées avec un [Outcome visé](0009-outcome-vise-dans-les-metadonnees-de-l-epic.md) répond à une question d’intention. Le Suivi des objectifs répond à une autre question. Pour quelles cibles une personne a-t-elle rapporté un résultat, et où le vérifier ?

## Rattachement et couverture

Une Epic avec une cible écrite au Dernier commit donne une ligne, même sans Enfant ou sans apprentissage. Seul un bilan humain `observed` au sens de [l’ADR 0012](0012-apprentissage-sur-l-epic.md) peut compter. La cible de départ `targetAtStart` doit reprendre exactement la cible actuelle `outcome`, après retrait des blancs aux deux extrémités. Un bilan sans ce rattachement reste sur son épisode et se signale séparément. Une cible réécrite à l’identique est indiscernable de la première.

On garde le bilan de date la plus récente sur cette cible. Une question en attente ne l’efface pas. Deux derniers bilans simultanés, un bilan invalide sur cette cible ou un épisode illisible empêchent de trancher. Aucun de ces cas ne compte au numérateur.

La Couverture du suivi compte les Epics fermées avec un tel bilan parmi les Epics fermées avec une cible actuelle, sans filtre de période. Atteint, manqué et non concluant sont trois verdicts humains distincts. Les ouvertes et les Epics sans statut lisible forment deux groupes distincts hors calcul. La clôture, l’Avancement, une hypothèse confirmée ou une note privée ne prouvent jamais un effet. Le bilan ne démontre pas de lien causal.

## Dates et lecture

Seul un bilan strictement postérieur à la dernière clôture donne un Délai de suivi. Une date antérieure ou simultanée est signalée et le bilan compte toujours. La lignée du premier parent doit montrer une Epic passant à fermé et le restant. Une création déjà fermée, un trou ou une date corrigée ne permettent aucun délai. La date de fiche ne la remplace pas. Le Délai d’adaptation reste propre à l’Arbitrage.

Seule la vue `/p/:projectId/epics?outcomes=1` demande `GET /api/projects/:projectId/outcomes`. Une requête au Dernier commit lit les cibles, les statuts et les épisodes ensemble. Une seconde lecture groupée sur la voie `analysis` vérifie les références et date les clôtures utiles avec le schéma du même commit. Pour chaque Epic, seules ses propres références admissibles servent à vérifier ses changements. Si la lignée manque ou finit à un autre commit, on le signale. Les observations valides sur la chronologie déclarée restent visibles, sans confirmation ni délai. L’API renvoie les résultats et leurs sources, sans les autres champs des épisodes. La page Epic utilise sa lecture d’apprentissage existante et ne reprend le résultat que si cible et état de clôture concordent avec sa fiche, même sans épisode.
