# Throughline

Interface web locale pour suivre les tickets beads de plusieurs projets et mesurer le flux de livraison.

## Language

**Projet**:
Un dossier contenant un workspace beads stocké en Dolt, identifié par son préfixe de tickets. Les workspaces non-Dolt ne sont pas des Projets.
_English_: Project
_Avoid_: repo, workspace, dépôt

**Vue globale**:
L'agrégation de tous les Projets suivis, utilisée pour les métriques transverses.
_English_: Overview
_Avoid_: dashboard global, multi-repo

**Dernier commit**:
L'état d'un Projet tel que bd l'a enregistré en dernier dans sa base Dolt. C'est le seul état que l'application montre : ce que bd n'a pas encore commité n'en fait pas partie.
_English_: Last commit
_Avoid_: état courant, working set

**Transition**:
Un changement de statut d'un ticket, daté au moment où il a été enregistré dans l'historique du Projet. Les dates suivent l'ordre de cet historique, jamais l'inverse : quand l'horloge d'un enregistrement s'est trompée, en reculant ou en avançant, la Transition prend la date voisine qui respecte cet ordre, et aucune durée n'est négative.
_English_: Transition
_Avoid_: événement, mouvement

**Prêt**:
Un ticket ouvert dont aucune dépendance bloquante n'est en suspens (le « ready » de beads). Une Epic ou une Barrière ne l'est jamais : ce n'est pas du travail.
_English_: Ready
_Avoid_: à faire, todo

**Blocage**:
Période pendant laquelle un ticket non fermé dépend d'au moins un autre ticket non fermé (dépendance bloquante), ou porte explicitement le statut bloqué. Le Blocage se déduit des dépendances, pas du statut.
_English_: Blockage (l'état d'un ticket : Blocked)
_Avoid_: statut blocked, bloqué (seul)

**Backlog**:
Un ticket ouvert, jamais démarré ou revenu à ouvert, en Blocage.
_English_: Backlog

**Statut de travail**:
Un statut d'un ticket pris en charge et non fermé : en cours, rattaché à un agent, bloqué, un Statut de relais, ou un autre statut que le Projet déclare comme travail.
_English_: Work status
_Avoid_: statut actif

**Statut de relais**:
Un statut qui dit qui a la main sur un ticket une fois le développement passé : En relecture, En intégration ou À valider. Il porte le même nom dans tous les Projets et n'impose aucun ordre.
_English_: Handoff status
_Avoid_: étape, phase (se confond avec la Phase d'un Blocage)

**En relecture**:
Un ticket qu'un agent relecteur examine.
_English_: In review

**En intégration**:
Un ticket dont la demande de fusion est ouverte, le temps de ses vérifications automatiques et de sa revue externe.
_English_: In integration
_Avoid_: en PR, en CI

**À valider**:
Un ticket qui attend l'utilisateur : un test à la main, une décision ou son feu vert pour fusionner. Une Barrière humaine attend aussi l'utilisateur, mais n'est pas un ticket À valider.
_English_: Awaiting validation
_Avoid_: en attente

**Epic**:
Un ticket de type epic qui regroupe des Enfants. Son Avancement se mesure en nombre de Livraisons parmi ses Enfants à livrer ; elle n'est jamais elle-même une Livraison.
_English_: Epic
_Avoid_: projet, initiative

**Enfant**:
Un ticket rattaché à un parent par un lien parent-enfant. Ceux d'une Epic le sont à tous les niveaux : l'Enfant d'un Enfant en fait partie.
_English_: Child
_Avoid_: sous-tâche

**Enfant à livrer**:
Un Enfant d'une Epic qu'il reste à livrer, ou qui l'a été : tous ses Enfants, sauf ses Epics imbriquées (elles regroupent des Enfants sans être livrées), ses Barrières (elles font attendre un ticket, elles ne livrent rien), ses Abandons et ses Renoncements (fermés sans être livrés, ils n'ont plus rien à livrer).
_English_: Child to deliver

**Avancement**:
Le nombre de Livraisons parmi les Enfants à livrer d'une Epic. Les Abandons et les Renoncements n'y comptent ni comme livrés ni comme à livrer, pour qu'une Epic dont il ne reste rien à livrer atteigne 100 %.
_English_: Progress
_Avoid_: progression

**Barrière**:
Un ticket de type gate qu'un Projet pose sur un autre ticket pour le faire attendre : l'utilisateur (une Barrière humaine), un délai, une demande de fusion, un run de CI ou un autre ticket. Elle dit ce qu'elle attend et, souvent, pourquoi (sa raison). Ce n'est pas du travail : comme une Epic, elle n'est mesurée nulle part et n'est la carte d'aucune colonne du kanban, et sa levée (sa clôture) n'est ni une Livraison, ni un Abandon, ni un Renoncement. Le ticket qu'elle retient dépend d'elle : il est en Blocage tant qu'elle est ouverte, et dit ce qu'il attend. Elle se reconnaît à son type, jamais à son titre (ADR 0010). Une Barrière humaine ouverte n'est pas un ticket À valider : elle ne compte ni dans la Capacité de décision ni dans la Porte humaine saturée, et n'est pas dans la File de décisions ; le Brief du matin et la page « À regarder » d'un Projet la montrent sous « Questions bloquantes », après les demandes de validation.
_English_: Barrier (une Barrière humaine : a human Barrier)
_Avoid_: gate (le mot de l'outil), porte (la Porte humaine saturée, c'est l'utilisateur), validation (ce n'est pas un ticket À valider)

**Livraison**:
Un ticket (hors Epic et Barrière) fermé pour cause de travail terminé — ni doublon, ni remplacé, ni Renoncement. Un ticket compte pour une seule Livraison, datée de sa dernière clôture ; une Réouverture annule rétroactivement la Livraison précédente.
_English_: Delivery
_Avoid_: ticket fermé, done

**Abandon**:
Un ticket fermé parce qu'il est le doublon d'un autre ou qu'un autre ticket l'a remplacé. Il se reconnaît à un lien « doublon de » ou « remplacé par » posé sur lui-même, vers l'autre ticket, jamais au texte de sa raison de fermeture. S'il porte les deux, sa cause est celle du lien posé le premier. Un « won't fix » n'est pas un Abandon : c'est une Livraison, sauf s'il est marqué comme Renoncement.
_English_: Dropped
_Avoid_: annulé, rejeté

**Durée écoulée**:
Le temps qui s'est réellement écoulé entre deux instants, nuits, week-ends et jours fériés compris (jamais en jours ouvrés). Elle ne dépend pas du fuseau, et un changement d'heure y compte pour ce qu'il est : le dimanche où les horloges reculent dure 25 heures. C'est le sens de toutes les durées mesurées, hors l'âge d'un Prêt : Lead Time, Cycle Time, Temps de rétablissement, Attente de dépendance, Attente en Prêt, Attente humaine, âge d'un ticket en cours.
_English_: Elapsed time
_Avoid_: temps calendaire (se confond avec l'Âge calendaire)

**Âge calendaire**:
Le temps passé depuis un instant, compté sur le calendrier de l'utilisateur, dans son fuseau : chaque jour compte pour 24 heures, quelle que soit sa durée réelle, donc un changement d'heure ne l'allonge ni ne le raccourcit. Du mardi 12:00 au mardi 12:00 deux semaines plus tard, il y a 14 jours, que les horloges aient avancé ou reculé entre-temps (la Durée écoulée y compterait 13 jours 23 heures ou 14 jours 1 heure). C'est le sens de l'âge d'un Prêt.
_English_: Calendar age
_Avoid_: temps calendaire (se confond avec la Durée écoulée)

**Fuseau de l'utilisateur**:
Le fuseau horaire du navigateur qui affiche l'application, et non celui du serveur. C'est lui qui découpe le temps en jours, en semaines et en heures : les périodes des métriques, l'Âge calendaire, la Carte d'activité. Les Durées écoulées n'en dépendent pas.
_English_: User's time zone
_Avoid_: fuseau du serveur, fuseau local

**Lead Time**:
Durée écoulée entre la création d'un ticket et sa dernière clôture.
_English_: Lead Time
_Avoid_: time to delivery (ambigu), délai

**Cycle Time**:
Temps cumulé passé par un ticket dans les Statuts de travail, Blocages inclus, toutes périodes confondues. Indéfini si le ticket n'a jamais été démarré.
_English_: Cycle Time
_Avoid_: temps de dev, durée

**Débit**:
Nombre de Livraisons sur une période (équivalent de la Deployment Frequency DORA).
_English_: Throughput
_Avoid_: vélocité, throughput

**Débit récent**:
Le Débit d'une Epic sur ses 28 derniers jours, ou depuis sa création si elle est plus récente, sans jamais descendre sous 7 jours : sur une Epic de moins de 7 jours, la mesure remonte donc avant sa création. Ce sont les Livraisons de ses Enfants, sur une Durée écoulée. Sous 4 Livraisons, il n'y a pas assez de Débit pour en tirer un rythme.
_English_: Recent throughput

**Prévision de fin**:
Fourchette de Durée écoulée que mettraient les Enfants restants d'une Epic à être livrés, au rythme de son Débit récent. Elle est d'autant plus large que les Livraisons sont peu nombreuses (plus ou moins la racine de leur nombre) : une prévision ne prétend pas à plus de précision que son rythme n'en a, et au-delà d'un an elle se contente de le dire, sans date. Elle suppose le rythme constant et aucun Enfant ajouté, n'est pas un engagement, et est masquée sans assez de Débit récent, pour une Epic fermée ou dont tout est livré.
_English_: Completion forecast
_Avoid_: date de fin, échéance

**Bug d'origine**:
Un ticket de type bug, créé à ou après la dernière clôture d'une Livraison à laquelle il est relié par un lien « découvert à partir de » actif. Les deux dates sont celles de l'historique du Projet, dans l'ordre de ses changements : un bug créé après la clôture d'une Livraison, dans cet historique, lui est postérieur, même si une horloge s'est trompée. Le ticket relié est autre que lui-même : un bug n'est jamais son propre Bug d'origine. Un bug créé avant cette clôture, ou relié à un ticket qui n'est pas une Livraison (ouvert, Abandon, Renoncement), a été trouvé en cours de travail : il n'est l'origine d'aucun échec. Un bug relié à une Epic n'est l'origine d'aucun échec et n'est pas compté comme relié. Un bug en Abandon n'est jamais un Bug d'origine : il décrit le même défaut qu'un autre bug. Il transmet ses liens au bug qui le remplace ; pour ces liens, la date qui compte est celle de sa propre création, car c'est lui qui a constaté le défaut.
_English_: Escaped bug

**Taux d'échec**:
Part des Livraisons ayant au moins un Bug d'origine (équivalent du Change Failure Rate DORA). Non significatif tant que la Couverture est faible.
_English_: Change failure rate
_Avoid_: CFR, qualité

**Couverture**:
Part des bugs dont l'origine est renseignée : c'est le cas d'un bug relié par un lien « découvert à partir de » actif à un ticket du Projet hors Epic, autre que lui-même, que ce ticket soit livré ou non. Un bug en Abandon n'est pas compté : il décrit le même défaut qu'un autre bug, et transmet ses liens au bug qui le remplace.
_English_: Coverage

**Temps de rétablissement**:
Lead Time des bugs critiques (P0/P1) (équivalent du MTTR DORA).
_English_: Time to restore
_Avoid_: MTTR

**WIP**:
Nombre de tickets dans un Statut de travail au même moment, hors Epics et Barrières.
_English_: WIP

**Arrivées**:
Nombre de tickets créés sur une période, hors Epics et Barrières, à comparer au Débit.
_English_: Arrivals

**Efficacité du flux**:
Part du Cycle Time passée hors Blocage.
_English_: Flow efficiency

**Attente de dépendance**:
Temps passé en Backlog avant le premier démarrage ; composante du Lead Time.
_English_: Dependency wait

**Réouverture**:
Une Transition d'un ticket fermé vers un statut non fermé.
_English_: Reopen
_Avoid_: régression

**Taux d'abandon**:
Part des Abandons parmi les tickets fermés sur une période.
_English_: Drop rate

**Taux de Réouverture**:
Part des clôtures d'une période (Transitions vers fermé) que suit une Réouverture. Un ticket fermé, rouvert puis refermé compte deux clôtures, dont seule la première est suivie d'une Réouverture ; la Livraison, elle, est la dernière.
_English_: Reopen rate
_Avoid_: taux de régression

**Écart Arrivées–Débit**:
Arrivées moins Débit sur une période. Positif, il arrive plus de tickets qu'il n'en est livré.
_English_: Arrivals–throughput gap

**Stock**:
Les tickets d'un Projet, hors Epics et Barrières, créés à un instant donné ou avant et pas fermés à cet instant. Une Livraison, un Abandon ou un Renoncement en sort ; une Réouverture l'y remet. Il ne suit donc pas exactement l'Écart Arrivées–Débit, qui ne compte que les Livraisons.
_English_: Inventory
_Avoid_: backlog (le Backlog n'en est qu'une part, avec les Prêts et le travail en cours)

**Répartition par type**:
Part de chaque type de ticket (bug, feature, task, chore…) parmi les Arrivées, les Livraisons et le WIP d'une période.
_English_: Type mix

**Attente en Prêt**:
Temps passé dans la colonne Prêt entre la création d'un ticket et sa dernière clôture, avant un premier démarrage comme après un retour à ouvert ; composante du Lead Time. Le ticket pouvait être démarré et ne l'était pas.
_English_: Ready wait

**Décomposition du Lead Time**:
Le Lead Time cumulé des Livraisons d'une période, réparti en cinq parts qui s'additionnent : Attente de dépendance, Attente en Prêt, travail (Cycle Time hors Blocage), Blocage (dans le Cycle Time) et autre attente (le reste : Backlog après un premier démarrage, différé, fermé avant une Réouverture).
_English_: Lead Time breakdown

**Prêt qui stagne**:
Un Prêt dont l'Âge calendaire dépasse 14 jours (14 jours pile ne stagne pas). L'âge d'un Prêt se compte depuis qu'il l'est devenu : création, fin de son Blocage, retour à ouvert ou Réouverture.
_English_: Stale ready
_Avoid_: ticket oublié, ticket périmé

**Carte d'activité**:
Nombre de Transitions d'une période selon le jour de la semaine (du lundi au dimanche) et l'heure, dans le fuseau de l'utilisateur. La création d'un ticket n'en est pas une : c'est une Arrivée.
_English_: Activity map

**Carte des Décisions**:
Nombre de Décisions d'une période selon le jour de la semaine et l'heure du mur, dans le fuseau de l'utilisateur : la grille de la Carte d'activité, comptée de la même façon, mais seulement des Décisions. Chacune se lit à son échelle (le niveau d'une case est relatif au maximum de sa carte) : à côté de la Carte d'activité, elle dit quand vous décidez, l'autre quand le travail avance.
_English_: Decision map

**Parcours d'un ticket**:
Le dessin, en tête des métriques, de ce qui entre (les Arrivées), des trois états qu'un ticket traverse (Backlog, Prêt, En cours) et de ce qui sort (les Livraisons). C'est un fil : la longueur de chaque tronçon est la part du Lead Time cumulé qui s'y passe (celles de la Décomposition du Lead Time), le tube est vide là où le ticket attend et plein là où l'on y travaille. Le Lead Time y embrasse tout le fil, le Cycle Time le seul tronçon En cours.
_English_: Ticket journey
_Avoid_: pipeline, tunnel, funnel

**Panneau de ticket**:
Le détail d'un ticket, en lecture seule, ouvert depuis le kanban de son Projet. Il réunit les champs du ticket et sa Chronologie.
_English_: Ticket panel
_Avoid_: page de ticket

**Chronologie**:
La vie d'un ticket telle que son Panneau la raconte : ses Transitions avec le temps passé dans chaque statut, ses Blocages avec leurs phases, et ses durées (Lead Time, Cycle Time, temps bloqué en cours de travail), qui sont celles des métriques : le Panneau et la page Métriques disent la même chose. Elle est lue dans l'historique du Projet ; pour un ticket que cet historique ne connaît pas, on ne sait que ses dates de création et de clôture.
_English_: Timeline
_Avoid_: historique (c'est sa source : l'historique Dolt du Projet)

**Phase d'un Blocage**:
Partie d'un Blocage où le ticket reste dans la même situation : _avant le premier démarrage_ (en Backlog : l'Attente de dépendance), _en cours de travail_ (le temps bloqué, seule phase comptée dans le Cycle Time) ou _autre attente_ (tout le reste : revenu à ouvert ou rouvert après un premier démarrage, ou dans un autre statut non fermé, le différé par exemple, même avant tout démarrage). Deux phases voisines de même sorte n'en font qu'une.
_English_: Blockage phase

**Cycle Time de référence**:
Le 85ᵉ centile du Cycle Time des Livraisons des 90 derniers jours du même Projet et du même type qu'un ticket ; sous 10 Livraisons, celles de tous les types du Projet ; sous 10 encore, il n'y en a pas, et on ne prétend pas savoir ce qui est normal.
_English_: Reference cycle time

**Dérive**:
Un ticket en statut de travail dont le Cycle Time en cours dépasse son Cycle Time de référence. Un ticket revenu à ouvert ne dérive plus : il est redevenu Prêt ou Backlog. Sans Cycle Time de référence, aucun ticket ne dérive.
_English_: Drift
_Avoid_: ticket en retard, SLA

**Blocage long**:
Un Blocage dont la phase en cours de travail dure depuis plus de 3 jours de Durée écoulée (3 jours pile ne suffisent pas). Elle court depuis que le ticket est à la fois en statut de travail et en Blocage, sans interruption : passer d'un Statut de travail à un autre ne la recommence pas.
_English_: Long blockage

**WIP inhabituel**:
Un WIP d'un Projet au-dessus du 85ᵉ centile de son WIP quotidien des 90 derniers jours : le WIP relevé toutes les 24 heures, à la même heure que maintenant, les jours où le Projet existait. Sous 14 relevés, on ne sait pas ce qui est habituel.
_English_: Unusual WIP

**Flux à l'arrêt**:
Un Projet qui a au moins 3 Prêts et dont aucun ticket n'a fait de Transition depuis plus de 12 heures de Durée écoulée (12 heures pile ne l'est pas). Un Projet dont la dernière Transition a plus de 7 jours dort : il n'est pas à l'arrêt, il n'est pas en marche, et un Projet sans aucune Transition non plus. La création d'un ticket n'est pas une Transition, et les Transitions des Epics et des Barrières ne comptent pas, comme sur la Carte d'activité : ni les unes ni les autres ne sont mesurées. Il dit que rien n'avance alors que du travail attend, pas pourquoi : un agent peut travailler sans changer de statut.
_English_: Stalled flow
_Avoid_: agents inactifs, famine

**Heures à l'arrêt**:
La Durée écoulée d'une période pendant laquelle le Flux d'un Projet était à l'arrêt (la condition du Signal, vraie à chaque instant compté), sommée sur les Projets de la vue, avec le nombre moyen de Prêts pendant ce temps, pesé par lui. Elle se lit avec la Carte d'activité : une case vide dit que rien n'a bougé, les Heures à l'arrêt disent que rien n'a bougé alors que du travail attendait.
_English_: Stalled hours

**Stock en hausse**:
Un Projet dont le Stock a monté chacune des 3 dernières semaines pleines (du lundi au dimanche, dans le Fuseau de l'utilisateur ; la semaine en cours n'en est pas une) et a crû sur ces 3 semaines d'au moins 25 % (25 % pile compris) et d'au moins 3 tickets, du début de la première semaine à la fin de la dernière, sans qu'une semaine porte plus de la moitié de cette hausse (la moitié pile compte). Chaque semaine se juge sur le Stock d'alors, lu à ses bornes : ce qui arrive après (une Réouverture, une nouvelle clôture, un label `declined` posé après coup) ne change pas son verdict. Il dit que le Stock monte, pas pourquoi. Une rafale d'un jour, comme la planification d'une Epic, n'en fait pas un : elle porte presque toute la hausse sur une semaine. Ses limites : une rafale à cheval sur dimanche minuit, partagée à parts égales entre deux semaines, en fait un si la troisième monte aussi ; et un ticket supprimé, ou dont le type passe à Epic ou à Barrière, ou en sort, réécrit le Stock des semaines passées, comme toute mesure, puisque l'historique ne lit que les tickets du Dernier commit avec leur type d'aujourd'hui.
_English_: Rising inventory
_Avoid_: afflux, surcharge

**Signal**:
Une situation en cours qui mérite d'être regardée maintenant : Dérive, Prêt qui stagne, Blocage long, WIP inhabituel, Flux à l'arrêt, Stock en hausse, Validation qui attend, Boucle de Retours ou Porte humaine saturée. Un Signal existe tant que sa condition est vraie dans le Dernier commit ; on ne peut pas l'écarter. Le Retravail n'en est pas un : c'est un constat après coup. Une Barrière humaine ouverte non plus : elle attend l'utilisateur dès qu'elle est posée, sans seuil.
_English_: Signal
_Avoid_: alerte, notification

**Prise rendue**:
Une Transition d'un Statut de travail autre que À valider vers ouvert, sans clôture entre les deux. Remettre à ouvert un ticket À valider est un Report, pas une Prise rendue.
_English_: Handback
_Avoid_: abandon de prise (se confond avec l'Abandon), régression

**Retravail**:
Un ticket qui, sur une période, a subi au moins une Réouverture, une Prise rendue, ou dont une Livraison a reçu un Bug d'origine créé sur cette période. Chaque cause se nomme : c'est la liste des tickets qui reviennent, là où le Taux de Réouverture et le Taux d'échec n'en donnent que la proportion.
_English_: Rework
_Avoid_: rework, régression

**Tendance longue**:
Débit, Débit sain, Lead Time au 85ᵉ centile et Taux de Réouverture semaine par semaine sur les 12 dernières semaines du Fuseau de l'utilisateur, sans lissage. Une semaine de moins de 4 Livraisons ne suffit pas à un centile digne de foi.
_English_: Long trend

**Rapport de rétrospective**:
Un résumé en markdown, à copier, de la période que montre la page Métriques : Débit, Débit sain, Lead Time, Taux de Réouverture et Taux d'échec avec leur évolution par rapport à la période précédente, la Tendance longue, le Retravail de la période et les Signaux en cours ; dès qu'une Livraison de la période est passée par un Statut de relais, l'Acceptation au premier passage avec son évolution et l'Attente humaine (médiane, 85ᵉ centile et part du Cycle Time) ; avec les Statuts de relais, les Décisions tenues et leur répartition par sens, la part des Livraisons prouvées, le Coût d'attention et la liste des Livraisons sans Feu vert. Les Signaux disent le moment du rapport, pas la période.
_English_: Retrospective report
_Avoid_: export, bilan

**Bilan hebdomadaire**:
Pour un Projet, les faits datés de la semaine dans ses Épisodes d’apprentissage, du lundi au dimanche dans le Fuseau de l’utilisateur. Un même épisode réunit les observations, les Arbitrages, leurs applications et le bilan humain sur l’Outcome visé. Les attentes déjà ouvertes restent distinctes. La lecture du Dernier commit tient compte des corrections actuelles (ADR 0013). On peut joindre à la copie complète des contributions préparées dans le Brief du soir (ADR 0017).
_English_: Weekly review

**Tour de relecture**:
Un passage d'un ticket En relecture : une Transition vers ce statut, ou sa création dans ce statut.
_English_: Review round
_Avoid_: itération

**Retour**:
Une Transition d'un Statut de relais vers en cours ou rattaché à un agent : le ticket repart au développement. Son origine est le statut qu'il quitte (relecture, intégration ou validation). Un Retour n'est pas du Retravail : la chaîne arrête un défaut avant la Livraison.
_English_: Send-back
_Avoid_: rejet, renvoi, rework

**Livraison relue**:
Une Livraison qui a connu au moins un Tour de relecture avant sa dernière clôture.
_English_: Reviewed delivery

**Acceptation au premier passage**:
Part des Livraisons relues d'une période qui n'ont subi aucun Retour avant leur dernière clôture. Non significative sous 10 Livraisons relues. Elle se découpe aussi selon l'Intention écrite : avec, et sans (une Livraison dont on ne sait pas si elle en avait une compte sans), chaque partie soumise au même seuil.
_English_: First-pass acceptance
_Avoid_: first-pass yield, taux de réussite

**Couverture de relecture**:
Part des Livraisons d'une période qui sont des Livraisons relues. Elle dit si l'Acceptation au premier passage est représentative.
_English_: Review coverage

**Tours par Livraison**:
Répartition des Livraisons relues d'une période selon leur nombre de Tours de relecture : 1, 2, 3, 4 ou plus.
_English_: Review rounds per delivery

**Taux d'échec après relecture**:
Le Taux d'échec des seules Livraisons relues d'une période, à lire à côté de celui des Livraisons qui ne l'ont pas été.
_English_: Change failure rate after review

**Attente humaine**:
Temps cumulé passé À valider par un ticket, toutes périodes confondues, hors Blocage (un temps À valider en Blocage compte en Blocage) ; composante du Cycle Time.
_English_: Human wait
_Avoid_: temps de validation

**Décomposition du Cycle Time**:
Le Cycle Time cumulé des Livraisons d'une période, réparti en six parts qui s'additionnent : Relecture, Intégration et Attente humaine (le temps passé dans chaque Statut de relais), Blocage, et le reste du travail, coupé au premier Retour en Développement (avant) et Correction (après). Un temps à la fois de relais et de Blocage compte en Blocage.
_English_: Cycle Time breakdown

**Validation qui attend**:
Un ticket À valider dont l'attente, celle de la File de décisions, dure depuis plus de 24 heures de Durée écoulée (24 heures pile ne suffisent pas) : depuis son entrée À valider, ou depuis la Barrière humaine qui posait déjà la question.
_English_: Waiting validation

**Boucle de Retours**:
Un ticket non fermé qui a subi au moins 3 Retours.
_English_: Send-back loop
_Avoid_: ping-pong

**Décision**:
Une Transition qui fait sortir un ticket de À valider : la main repasse de l'utilisateur à la chaîne. Son sens se lit au statut d'arrivée : Feu vert, Relance, Refus ou Report. Une clôture y est une Livraison ou non selon la règle de clôture du Dernier commit, celle de la Livraison elle-même (liens d'Abandon, label `declined`), même si le ticket a été rouvert depuis. Un ticket qui n'est jamais passé À valider ne porte aucune Décision.
_English_: Decision
_Avoid_: validation, approbation (ce n'est qu'un de ses sens)

**Feu vert**:
Une Décision qui fait avancer le ticket : vers une clôture qui est une Livraison, ou vers En intégration.
_English_: Green light
_Avoid_: approbation, merge

**Relance**:
Une Décision qui remet le ticket dans la chaîne : vers en cours, rattaché à un agent, un statut compté comme en cours, ou En relecture. Vers les trois premiers, c'est aussi un Retour, d'origine validation ; vers En relecture, ce n'en est pas un.
_English_: Rerun
_Avoid_: renvoi, rejet (se confondent avec le Retour)

**Refus**:
Une Décision qui ferme le ticket sans Livraison.
_English_: Rejection
_Avoid_: abandon (l'Abandon est une cause de clôture, le Refus une Décision)

**Report**:
Une Décision qui sort le ticket de la chaîne sans le fermer : vers ouvert, différé, bloqué, ou tout autre statut non fermé que ceux du Feu vert et de la Relance.
_English_: Postponement
_Avoid_: mise en attente

**Livraison sans Feu vert**:
Une Livraison passée par au moins un Statut de relais depuis sa dernière Réouverture (ou sa création), sans avoir reçu de Feu vert entre-temps. Le travail que l'utilisateur fait lui-même, sans passer par la chaîne, n'en produit jamais. Un Feu vert reçu avant la dernière Réouverture ne compte pas : il a laissé passer la Livraison rouverte. Seuls comptent les Projets qui ont À valider, déclaré ou porté par un ticket, comme pour le Coût d'attention : ailleurs, aucune Livraison ne peut recevoir de Feu vert, et la liste ne dirait que l'absence de porte humaine.
_English_: Delivery without green light

**Livraison saine**:
Une Livraison sans Bug d'origine, qu'aucune Réouverture n'a précédée : livrée du premier coup, et rien n'en est revenu. Sans limite de temps : un Bug d'origine trouvé des mois plus tard la rend malsaine après coup, comme il compte dans le Taux d'échec. Une Prise rendue ne compte pas : elle précède la Livraison, et la chaîne l'a arrêtée.
_English_: Sound delivery
_Avoid_: livraison réussie, bonne livraison

**Débit sain**:
Le nombre de Livraisons saines sur une période, à lire à côté du Débit. Provisoire pour une période récente, dont les Livraisons n'ont pas encore eu le temps de revenir ; non significatif tant que la Couverture est faible, comme le Taux d'échec.
_English_: Sound throughput

**Capacité de décision**:
Le nombre de tickets que l'utilisateur accepte d'avoir À valider en même temps, tous Projets confondus. Il la fixe lui-même, dans la clé `decisionCapacity` du fichier de configuration (un entier strictement positif ; 5 par défaut) : elle ne se tire pas de l'historique, car une pile habituelle n'est pas pour autant acceptable.
_English_: Decision capacity

**Porte humaine saturée**:
Plus de tickets À valider, tous Projets confondus, que la Capacité de décision (autant ne suffit pas). C'est un Signal de l'utilisateur, pas d'un Projet : la porte, c'est lui. C'est donc un état de tous les Projets, le même sur l'accueil et sur la page de chacun, même d'un Projet qui n'a pas À valider. Il reste certain quand un Projet n'a pas pu être lu, dès que le compte vu dépasse déjà la capacité ; sinon, une lecture incomplète ne dit pas si la porte est saturée : son état est inconnu, ce n'est ni un Signal ni une absence de Signal, et rien ne se dit alors « Rien à regarder ». Les Barrières humaines n'y comptent pas.
_English_: Saturated human gate (l'interface anglaise dit « Decision capacity exceeded » : gate est le mot de l'outil, ADR 0010)

**Intention écrite**:
Un ticket dont les critères d'acceptation n'étaient pas vides à son premier démarrage. Des critères écrits ensuite, en cours de travail, n'en font pas une.
_English_: Written intent
_Avoid_: spec, ticket bien rédigé

**Dernière visite**:
Le moment où l'utilisateur a indiqué avoir vu tout ce qui s'est passé. Elle ne bouge que sur ce geste, jamais à l'ouverture ni au rechargement de l'application, et reste propre à un navigateur ; sans geste, on remonte 24 heures.
_English_: Last visit

**Décision tenue**:
Un Feu vert ou un Refus que rien n'a démenti. Un Feu vert est démenti quand la Livraison qui le suit reçoit un Bug d'origine ou est rouverte ; un Refus, quand le ticket est rouvert. Un Feu vert suivi d'un Retour d'intégration n'est pas démenti : la chaîne a fait son travail. Seule la première clôture après un Feu vert (la sienne, s'il ferme le ticket) peut le démentir, et seulement si c'est une Livraison : tant qu'aucune clôture ne le suit, rien ne l'a démenti, et un Abandon ou un Renoncement qui le suit, rouvert ou non, ne le dément pas. Une Relance ou un Report ne sont jamais ni tenus ni démentis. Provisoire pour une période récente. C'est tout ce que l'historique peut dire d'une Décision : pas qu'elle était bonne, seulement que rien ne l'a contredite.
_English_: Held decision
_Avoid_: bonne décision

**Livraison prouvée**:
Une Livraison passée par la chaîne (au moins un Statut de relais depuis sa dernière Réouverture ou sa création), qui est une Intention écrite et a connu sur ce même intervalle au moins un Tour de relecture, au moins un passage En intégration et un Feu vert. Aucune exception selon le type. Une Intention écrite que l'historique ne permet pas de lire (un schéma ou un commit d'avant la colonne des critères d'acceptation) manque : rien ne la prouve. Sur une période, la part des Livraisons prouvées se prend parmi les Livraisons passées par la chaîne des Projets qui ont À valider (comme le Coût d'attention), datées de leur dernière clôture comme le Débit, et la preuve qui leur manque le plus souvent se départage, à égalité, dans l'ordre où la chaîne les produit : Intention écrite, Tour de relecture, passage En intégration, Feu vert.
_English_: Evidenced delivery
_Avoid_: livraison validée, livraison conforme

**Coût d'attention**:
Le nombre moyen de Décisions qu'ont demandées les Livraisons passées par la chaîne sur une période. Chaque Relance l'augmente : c'est une fois de plus où l'utilisateur a dû juger. Une Livraison y appartient à la période de sa dernière clôture, comme dans le Débit, avec toutes ses Décisions, celles d'avant une Réouverture comprises. Seules comptent les Livraisons des Projets qui ont À valider, déclaré ou porté par un ticket : ailleurs, aucune ne peut demander de Décision. Sans Livraison passée par la chaîne, il n'y a pas de Coût d'attention.
_English_: Attention cost

**File de décisions**:
Les tickets À valider, du plus ancien au plus récent, chacun avec son attente et ses preuves (Intention écrite, Tours de relecture, Retours par origine, passage En intégration), comptés contre la Capacité de décision. Y sont tous les tickets (hors Epics et Barrières) dont le statut au Dernier commit est À valider, même depuis une minute, que leur Projet déclare À valider ou non. L'attente court depuis le début du séjour en cours, sa dernière entrée À valider : un ticket qui en est sorti puis y est revenu ne garde pas l'attente d'avant, et cette sortie reste une Décision. Quand une Barrière humaine retenait déjà le ticket à cette entrée, ou avait été levée une minute au plus avant, l'attente part de cette Barrière, de proche en proche entre Barrières humaines qui se relaient, sans remonter avant cette sortie ni avant la dernière Réouverture, et seulement si elle remonte ainsi de plus d'une minute (ADR 0011). C'est la durée continue depuis ce début, Blocages compris (l'Attente humaine, elle, les retranche). Les Tours de relecture, les Retours et le passage En intégration sont ceux de la tentative en cours, depuis la dernière Réouverture ou la création, comme pour la Livraison prouvée : rien d'une tentative rouverte n'est présenté comme une preuve de la nouvelle ; l'Intention écrite, elle, se lit à son premier démarrage. Un passage En intégration observé ne prouve ni un test réussi ni une CI verte. Une Validation qui attend s'y marque sur sa ligne, et une demande n'a qu'une ligne, qui nomme ses autres Signaux. Les demandes vont de la plus ancienne à la plus récente ; à égalité, par identifiant de Projet puis de ticket, comparés caractère par caractère : un ordre total, que la langue ne change pas. Son compte est celui de tous les Projets suivis, et chaque Projet s'y compte par une seule règle, quelle que soit la page : par son analyse quand elle a pu être lue, sinon par ses tickets au Dernier commit ; un Projet dont seuls les tickets se lisent y est compté sans que ses demandes aient de ligne, et la file le dit. Quand ni l'un ni l'autre ne se lit, le compte n'est qu'un minimum (« au moins N », et « aucune validation dans les Projets lus » quand rien n'a été vu) ; quand rien ne se lit d'aucun Projet, la file est indisponible. Un Projet qui n'a pas À valider, déclaré ou porté par un ticket, n'a pas de file. Sur l'accueil, le Brief du matin présente la file de tous les Projets suivis.
_English_: Decision queue

**Brief du matin**:
La présentation de « À regarder » à l'ouverture de l'application, à toute heure. Le jour et la salutation suivent l'heure du navigateur. Le nombre de validations, les attentes au-delà de 24 h et la charge contre la Capacité de décision sont ceux du dernier calcul. Avant la file, le Brief rappelle les Arbitrages de changement qui attendent leur application depuis au moins 168 heures et les effets à mesurer depuis la dernière application fiable de chaque Épisode d’apprentissage sans bilan humain valide (ADR 0015). Ces rappels ont leurs propres effectifs. Le Brief distingue une File de décisions vide, l'absence de statut À valider, une lecture partielle et une file indisponible. Il met en avant la plus ancienne demande détaillée avec ses pièces, puis les suivantes dans l'ordre de la file. Le titre du ticket ne dit pas quelle question trancher. Ouvrir le ticket ne prend aucune Décision. Les Questions bloquantes viennent ensuite, avant « Depuis votre dernière visite » et les autres Signaux.
_English_: Morning brief

**Brief du soir**:
Un carnet personnel accessible depuis « À regarder » à toute heure. Une note datée peut réunir ce qu’on a appris, les décisions prises et les questions ouvertes, avec un Projet ou un Épisode d’apprentissage en contexte. Elle reste dans le navigateur. Dès le lendemain dans le Fuseau de l’utilisateur, « À reprendre » rappelle les questions encore ouvertes. On peut les résoudre et les rouvrir une à une (ADR 0016).
_English_: Evening brief

**Contribution au bilan**:
Une observation personnelle préparée depuis une note du Brief du soir, avec le type de source et la référence de sa preuve. Elle garde le Projet choisi, la date de la note à la préparation et, le cas échéant, son Épisode d’apprentissage. On choisit dans le Bilan hebdomadaire de cette semaine les contributions à joindre à la copie complète. La version anonyme les exclut (ADR 0017). Après discussion, une personne peut y consigner l’Arbitrage de l’équipe et en préparer la transmission à l’agent de l’Epic. La copie ne prouve ni le partage ni l’inscription sur l’Epic (ADR 0018).
_English_: Review contribution

**Renoncement**:
Un ticket fermé que l'utilisateur a décidé de ne pas faire, marqué à sa clôture par le label `declined`. Ce n'est ni une Livraison ni un Abandon. Rien n'est rétroactif : un « won't fix » sans ce label reste une Livraison, et la cause ne se devine jamais au texte de la raison de clôture. Un ticket qui porte aussi un lien « doublon de » ou « remplacé par » est un Abandon, pas un Renoncement. Un Bug d'origine le reste s'il devient un Renoncement : il constate un défaut qu'on décide de ne pas corriger, alors qu'un bug en Abandon décrit le même défaut qu'un autre bug.
_English_: Decline
_Avoid_: won't fix, rejet

**Outcome visé**:
Le résultat qu'une Epic doit produire, au-delà de ses Livraisons : « réduire le temps de chargement de la page d'accueil de 3 s à 1 s ». Il s'écrit avant qu'elle démarre, dans la clé `outcome` de ses métadonnées. Ses critères d'acceptation disent quand son travail est fini, son Outcome visé ce que ce travail doit changer. Son atteinte se mesure hors de l’historique des Projets. Un Épisode d’apprentissage peut rapporter ce qu’une personne a observé.
_English_: Target outcome
_Avoid_: objectif, output, critères d'acceptation

**Épisode d’apprentissage**:
Sur une Epic, une hypothèse et ce qu’on en apprend. Chaque observation peut étayer un Arbitrage. Le bilan humain sur l’Outcome visé est distinct du verdict sur l’hypothèse. Une question indique ce qui reste à vérifier (ADR 0012).
_English_: Learning episode

**Suivi des objectifs**:
Pour chaque Epic du Projet avec un Outcome visé au Dernier commit, le dernier bilan humain sourcé sur cette cible. La Couverture du suivi compte les Epics fermées avec un tel bilan parmi toutes les Epics fermées avec une cible actuelle. Les trois verdicts comptent, y compris le non concluant. Les Epics ouvertes restent visibles à part. Le Délai de suivi est la Durée écoulée depuis la dernière clôture de l’Epic jusqu’au bilan quand celui-ci est strictement postérieur (ADR 0019).
_English_: Goal tracking, Follow-up coverage, Time to follow up

**Arbitrage**:
Le choix déclaré du plan à la lumière d’une observation déterminante et, éventuellement, d’autres observations. On peut généraliser, ajuster, arrêter, approfondir ou maintenir le plan. La raison et le lien avec une action sont déclarés, même si l’historique du Projet atteste cette action.
_English_: Plan decision
_Avoid_: Décision (sortie du statut À valider)

**Délai d’adaptation**:
Durée écoulée entre la disponibilité de l’observation déterminante et le premier changement effectif du plan. Elle additionne le temps pour décider et le temps pour appliquer. Un changement déclaré se distingue d’un changement vérifié dans l’historique. Un plan maintenu n’a pas de Délai d’adaptation.
_English_: Time to adapt

**Learning Velocity**:
Pour un Projet, le temps entre une observation exploitable et le premier changement de plan. La période regroupe les observations selon leur date de disponibilité. Chaque cas reste suivi jusqu’au moment du calcul, y compris après la période. Les attentes, les maintiens, les délais vérifiés ou déclarés et les cas incertains se lisent séparément. Après sept jours de recul, on peut compter les plans changés en sept jours parmi les choix de changer, même ceux qui attendent encore leur application (ADR 0014).
_English_: Learning Velocity
_Avoid_: Débit, vélocité de livraison

## Relationships

- Un **Projet** contient zéro ou plusieurs tickets
- Les durées (**Lead Time**, **Cycle Time**, **Temps de rétablissement**, **Attente de dépendance**, **Attente en Prêt**, **Attente humaine**, âge d'un ticket en cours) sont des **Durées écoulées** ; l'âge d'un **Prêt**, lui, est un **Âge calendaire**
- Une **Epic** a des **Enfants** ; son **Avancement** = **Livraisons** parmi ses **Enfants à livrer**
- Une **Barrière** retient un ticket, qui est en **Blocage** tant qu'elle est ouverte ; comme une **Epic**, elle n'est mesurée nulle part, et sa levée n'est ni une **Livraison**, ni un **Abandon**, ni un **Renoncement**, ni un événement de « Depuis votre **Dernière visite** »
- Une **Barrière** humaine attend l'utilisateur sans être À valider : elle n'est ni un **Signal**, ni comptée dans la **Capacité de décision** ou la **Porte humaine saturée**
- La **Prévision de fin** d'une **Epic** se tire de son **Débit récent**
- Un **Bug d'origine** est relié à au moins une **Livraison**, qu'il met chacune en échec ; une **Livraison** peut avoir plusieurs Bugs d'origine
- Les jours des périodes, l'**Âge calendaire**, la **Carte d'activité** et la **Carte des Décisions** se comptent dans le **Fuseau de l'utilisateur**, pas dans celui du serveur
- La **Vue globale** agrège tous les **Projets** suivis ; le kanban reste centré sur un **Projet**
- Le kanban, le **Panneau de ticket**, les métriques et la **Chronologie** d'un **Projet** lisent le même **Dernier commit**
- Un **Blocage** se découpe en **phases** : seule celle en cours de travail compte dans le **Cycle Time** ; celle d'avant le premier démarrage est l'**Attente de dépendance**
- Une **Dérive** compare le **Cycle Time** en cours d'un ticket à son **Cycle Time de référence**
- Les **Signaux** sont la **Dérive**, le **Prêt qui stagne**, le **Blocage long**, le **WIP inhabituel**, le **Flux à l'arrêt**, le **Stock en hausse**, la **Validation qui attend**, la **Boucle de Retours** et la **Porte humaine saturée** ; le **Retravail** n'en est pas un
- Le **Stock en hausse** lit le **Stock** aux bornes de chaque semaine, tel qu'il était alors, et pas l'**Écart Arrivées–Débit**, dont une **Réouverture** annule rétroactivement une **Livraison**
- Une **Décision** fait sortir un ticket de À valider ; ses sens sont le **Feu vert**, la **Relance**, le **Refus** et le **Report**. Une **Relance** vers le développement est aussi un **Retour**, d'origine validation
- Le **Débit sain** compte les **Livraisons saines** parmi les **Livraisons** du **Débit**
- Une **Décision tenue** est un **Feu vert** ou un **Refus** que ni **Bug d'origine** ni **Réouverture** n'a démenti
- Une **Livraison prouvée** réunit une **Intention écrite**, un **Tour de relecture**, un passage En intégration et un **Feu vert**
- La **Carte des Décisions** range les **Décisions** de la période sur la grille de la **Carte d'activité**
- Les métriques ont un onglet Décisions (les **Décisions tenues**, les **Livraisons prouvées**, le **Coût d'attention**, l'**Acceptation au premier passage** selon l'**Intention écrite**, la part des **Epics** démarrées qui ont un **Outcome visé**, l'**Attente humaine** et la **Carte des Décisions**) dès qu'un **Projet** de la vue a les **Statuts de relais**, déclarés ou portés ; sinon, elles n'ont que le Flux
- Un **Renoncement** n'est ni une **Livraison** ni un **Abandon** ; fermé depuis À valider, c'est un **Refus**
- Un **Report** depuis À valider n'est pas une **Prise rendue**, donc pas du **Retravail**
- Une **Epic** peut porter plusieurs **Épisodes d’apprentissage**. Le **Délai d’adaptation** se mesure par **Arbitrage**
- Une **Epic** peut porter un **Outcome visé** ; ses **Livraisons** et son **Avancement** ne disent pas s'il est atteint ; l'onglet Décisions compte, au **Dernier commit** et quelle que soit la période, la part des **Epics** démarrées (un **Enfant** au moins l'a été) qui en portent un
- La **Porte humaine saturée** compare les tickets À valider de tous les **Projets** à la **Capacité de décision**
- Le **Brief du matin** présente la **File de décisions** de tous les **Projets** et distingue les **Barrières** humaines des tickets À valider
- Les notes du **Brief du soir** laissent inchangés les **Épisodes d’apprentissage**, les faits du **Bilan hebdomadaire**, **Learning Velocity** et la **File de décisions**. Les questions ouvertes sont distinctes des Questions bloquantes. Les décisions consignées ne constituent pas des **Décisions** au sens du flux
- Les rappels des **Épisodes d’apprentissage** dans le **Brief du matin** ne comptent ni dans la **File de décisions** ni dans la **Capacité de décision**
- La **File de décisions** range les tickets À valider ; son compte, celui de tous les **Projets**, se mesure à la **Capacité de décision** ; une **Validation qui attend** s'y marque sur sa ligne
- Les **Statuts de relais** sont des **Statuts de travail** : leur temps compte dans le **Cycle Time**, et un ticket n'est que dans un statut à la fois
- Un **Retour** n'est pas du **Retravail** : il revient au développement avant la **Livraison**, pas après
- La **Décomposition du Cycle Time** détaille les parts travail et **Blocage** de la **Décomposition du Lead Time**
- L'**Acceptation au premier passage**, les **Tours par Livraison** et le **Taux d'échec après relecture** ne portent que sur les **Livraisons relues** ; la **Couverture de relecture** dit quelle part des Livraisons elles représentent
- Le **Retravail** naît d'une **Réouverture**, d'une **Prise rendue** ou d'un **Bug d'origine**
- Le **Bilan hebdomadaire** reprend les **Épisodes d’apprentissage** des **Epics** du **Projet**, avec un lien vers chacun
- Le **Rapport de rétrospective** réunit les indicateurs d'une période, sa **Tendance longue**, son **Retravail** et les **Signaux** en cours
- Le **Panneau de ticket** montre la **Chronologie** du ticket : ses **Transitions**, ses **Blocages** et leurs phases, avec les durées des métriques
- Le **Parcours d'un ticket** dessine la **Décomposition du Lead Time** : l'**Attente de dépendance** est le tronçon Backlog, l'**Attente en Prêt** le tronçon Prêt, le travail et le **Blocage** le tronçon En cours
