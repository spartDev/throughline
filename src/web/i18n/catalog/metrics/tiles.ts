/**
 * Zone « metrics », groupes des tuiles et des panneaux qui les entourent (voir `../metrics.ts`) : les tuiles des indicateurs
 * (`metrics/Tiles.tsx`) et de la santé du flux (`HealthTiles.tsx`), leurs infobulles, le Parcours d'un ticket (`JourneyPanel.tsx`,
 * `journey.ts`), le Retravail (`ReworkPanel.tsx`), la Tendance longue (`LongTrendPanel.tsx`) et les avis de la page (`Notices.tsx`).
 * Les nombres, durées et pourcentages arrivent déjà écrits ; le nombre brut ne sert qu'au pluriel.
 */
const fr = {
  /**
   * Ce que mesure chaque tuile, et à quoi elle sert : le texte de l'infobulle de son icône info. Les mots sont ceux de CONTEXT.md
   * (Livraison, Blocage, Prêt…), pour que l'infobulle dise la même chose que le reste de l'application.
   */
  metricHelp: {
    throughput:
      'Nombre de Livraisons sur la période : tickets fermés pour travail terminé, hors doublons, remplacés et Renoncements. Il mesure le rythme de livraison (l’équivalent de la Deployment Frequency DORA).',
    soundThroughput:
      'Nombre de Livraisons saines sur la période : livrées du premier coup, sans Réouverture avant leur clôture ni Bug d’origine depuis, même trouvé des mois plus tard (une Prise rendue en cours de travail ne compte pas). À lire à côté du Débit : l’écart, ce sont les Livraisons revenues. Provisoire tant que la période court ; non significatif tant que peu de bugs ont leur origine renseignée (Couverture), comme le Taux d’échec.',
    leadTime:
      'Durée écoulée entre la création d’un ticket et sa dernière clôture, attentes comprises. C’est le délai que voit le demandeur : en combien de temps une demande est livrée.',
    cycleTime:
      'Temps cumulé passé en travail (en cours, rattaché à un agent, bloqué, En relecture, En intégration, À valider, ou un autre statut que le Projet déclare comme travail), du premier démarrage à la clôture. Il mesure la durée du travail lui-même : l’écart avec le Lead Time montre combien les tickets attendent avant d’être pris.',
    failureRate:
      'Part des Livraisons dont découle au moins un bug, relié par un lien « découvert à partir de ». Il mesure la qualité de ce qui est livré (l’équivalent du Change Failure Rate DORA). Non significatif tant que peu de bugs ont leur origine renseignée (Couverture).',
    recoveryTime:
      'Lead Time des bugs critiques (P0 et P1) livrés sur la période. Il mesure la vitesse de réaction face à un incident (l’équivalent du MTTR DORA).',
    wip: 'Nombre de tickets en cours de travail en même temps. Trop de travail en parallèle allonge le Cycle Time : un WIP bas et stable signe un flux maîtrisé.',
    balance:
      'Tickets créés (Arrivées) moins tickets livrés sur la période. Positif, le stock de travail grossit ; négatif, il se résorbe. Il dit si l’équipe absorbe la demande.',
    efficiency:
      'Part du Cycle Time passée à travailler plutôt qu’en Blocage, à attendre un autre ticket non fermé. Plus elle est haute, moins le travail démarré reste coincé derrière ses dépendances.',
    reopening:
      'Part des clôtures de la période suivies d’une Réouverture. Un ticket rouvert n’était pas vraiment fini : un taux élevé signale du travail clos trop tôt ou mal défini.',
    abandonment:
      'Part des tickets fermés comme doublon d’un autre ou remplacés par un autre (Abandons). Ni bonne ni mauvaise en soi, elle renseigne sur l’hygiène du backlog et le travail en double.',
    ready:
      'Tickets Prêts (sans dépendance bloquante, démarrables) qui attendent depuis plus de 14 jours sans être démarrés. Ils signalent du travail oublié ou peu prioritaire, à trier ou à fermer.',
    /** Les Signaux de relais (ADR 0007) : leur aide, là où ils se montrent. */
    waitingValidation:
      'Un ticket À valider qui attend depuis plus de 24 heures de Durée écoulée, nuits et week-ends compris : depuis son passage À valider, ou depuis la question qu’une Barrière humaine posait déjà à ce passage. Il attend votre décision (un Feu vert, une réponse, un test) : tant que vous ne l’avez pas prise, la chaîne ne peut pas avancer.',
    stalledFlow:
      'Un Projet a au moins 3 tickets Prêts et aucun ticket n’a changé de statut depuis plus de 12 heures de Durée écoulée, nuits comprises. Rien n’avance alors que du travail attend : il faut regarder pourquoi, ce que le Signal ne dit pas, et un agent peut travailler sans changer de statut. Les Epics et les Barrières ne comptent pas. Un Projet sans Transition depuis plus de 7 jours dort, et n’en a pas.',
    risingStock:
      'Le Stock d’un Projet, ses tickets non fermés hors Epics et Barrières, a monté chacune des 3 dernières semaines pleines (du lundi au dimanche) : d’au moins 25 % et d’au moins 3 tickets en tout, sans qu’une semaine porte plus de la moitié de la hausse. Le Signal dit que le Stock monte, pas pourquoi. Ce n’est pas une rafale d’un jour, comme la planification d’une Epic : il faut 3 semaines de suite.',
    sendBackLoop:
      'Un ticket non fermé revenu au moins 3 fois au développement après une relecture, une intégration ou une validation (des Retours). Le défaut revient, ou le besoin est flou : mieux vaut regarder le ticket que relancer un tour de plus.',
    saturatedGate:
      'Plus de tickets À valider, tous Projets confondus, que votre Capacité de décision (5 par défaut, la clé decisionCapacity de config.json) : autant ne suffit pas. C’est un Signal de vous, pas d’un Projet : la porte, c’est vous. Il reste certain quand un Projet n’a pas pu être lu, puisque le compte vu dépasse déjà. Les Barrières humaines n’y comptent pas.',
    /** Les mesures de la Chaîne d'agents (bdesk-pz0.8, `AgentChain.tsx`). */
    firstPassAcceptance:
      'Part des Livraisons relues de la période (au moins un passage En relecture) qui ne sont jamais reparties au développement : aucun Retour depuis la relecture, l’intégration ou la validation. Elle dit si la chaîne d’agents livre juste du premier coup. Non significative sous 10 Livraisons relues ; la tendance la compare à la période précédente.',
    reviewCoverage:
      'Part des Livraisons de la période passées au moins une fois En relecture (les Livraisons relues). Elle dit si l’Acceptation au premier passage est représentative : basse, l’Acceptation repose sur peu de Livraisons.',
    reviewRounds:
      'Les Livraisons relues de la période selon leur nombre de Tours de relecture (chaque passage En relecture) : 1, 2, 3, 4 ou plus. Beaucoup de Tours, c’est un défaut qui revient ou un besoin flou.',
    sendBacks:
      'Chaque fois qu’une Livraison de la période est repartie au développement depuis un Statut de relais (un Retour), selon le statut qu’elle quittait : relecture, intégration ou validation. Un Retour n’est pas du Retravail : la chaîne arrête un défaut avant la Livraison.',
    failureRateAfterReview:
      'Le Taux d’échec des seules Livraisons relues, à côté de celui des Livraisons qui ne l’ont pas été : la relecture évite-t-elle des Bugs d’origine ? Non significatif tant que peu de bugs ont leur origine renseignée (Couverture), comme le Taux d’échec.',
    cycleTimeBreakdown:
      'Le Cycle Time cumulé des Livraisons de la période, en six parts qui s’additionnent : le temps de chaque Statut de relais (Relecture, Intégration, Attente humaine), le Blocage, et le reste du travail, coupé au premier Retour entre Développement et Correction. Il dit où passe le temps de travail.',
    humanWait:
      'Le temps qu’une Livraison a passé À valider, hors Blocage : elle attendait votre test, votre décision ou votre Feu vert. Médiane et P85 des seules Livraisons qui ont attendu, et part de ce temps dans le Cycle Time cumulé de la période. Sous 4 Livraisons qui ont attendu, les centiles ne sont pas dignes de foi.',
    /** Les mesures de l'onglet Décisions (bdesk-3e9.7, `DecisionsTab.tsx`). */
    heldDecisions:
      'Les Feux verts et les Refus de la période que rien n’a démentis : un Feu vert l’est quand la Livraison qui le suit est rouverte ou reçoit un Bug d’origine, un Refus quand le ticket est rouvert. C’est tout ce que l’historique peut dire d’une Décision : pas qu’elle était bonne, seulement que rien ne l’a contredite. Provisoire tant que la période court.',
    heldDecisionsWeekly:
      'Les Feux verts et les Refus de chacune des 12 dernières semaines, datés de leur Décision, et ceux que rien n’a démentis depuis, à la même échelle : l’écart, ce sont les Décisions démenties. Une Décision récente n’a pas encore eu le temps d’être démentie.',
    decisionSenses:
      'Les Décisions de la période, les sorties de À valider, selon le statut où elles mènent le ticket : Feu vert (vers une Livraison ou En intégration), Relance (de nouveau dans la chaîne), Refus (fermé sans Livraison) ou Report (sorti de la chaîne sans être fermé).',
    declines:
      'Les tickets fermés sur la période avec le label declined : vous avez décidé de ne pas les faire. Ni Livraisons ni Abandons, ils ne comptent ni dans le Débit ni dans le Lead Time. Ni bon ni mauvais en soi : renoncer est aussi une décision.',
    evidencedDeliveries:
      'Part des Livraisons de la période passées par la chaîne (au moins un Statut de relais depuis leur dernière Réouverture) qui réunissent les quatre preuves : une Intention écrite à leur premier démarrage, un Tour de relecture, un passage En intégration et votre Feu vert. Une Intention écrite que l’historique ne permet pas de lire manque. Seuls comptent les Projets qui ont À valider.',
    withoutGreenLight:
      'Les Livraisons de la période passées par un Statut de relais depuis leur dernière Réouverture, mais fermées sans Feu vert entre-temps : la chaîne les a livrées sans votre décision. Le travail fait à la main, hors chaîne, n’y est jamais. Seuls comptent les Projets qui ont À valider.',
    attentionCost:
      'Le nombre moyen de Décisions qu’ont demandées les Livraisons de la période passées par la chaîne, toutes leurs Décisions comprises, même d’avant une Réouverture. Chaque Relance l’augmente : c’est une fois de plus où vous avez dû juger. Seuls comptent les Projets qui ont À valider.',
    attentionCostWeekly:
      'Le Coût d’attention de chacune des 12 dernières semaines : les Décisions qu’ont demandées les Livraisons passées par la chaîne de la semaine, datées de leur dernière clôture, par Livraison. Une semaine sans Livraison passée par la chaîne n’a pas de point.',
    acceptanceWithIntent:
      'L’Acceptation au premier passage des seules Livraisons relues qui avaient une Intention écrite, des critères d’acceptation non vides, à leur premier démarrage. À comparer avec celle des autres : écrire l’intention avant de démarrer évite-t-il des Retours ? Non significative sous 10 Livraisons relues.',
    acceptanceWithoutIntent:
      'L’Acceptation au premier passage des Livraisons relues sans Intention écrite à leur premier démarrage : sans critères d’acceptation, ou avec des critères écrits ensuite, ou que l’historique ne permet pas de lire. Non significative sous 10 Livraisons relues.',
    targetOutcomes:
      'La part des Epics démarrées, celles dont au moins un Enfant a été démarré, qui ont un Outcome visé : le résultat que l’Epic doit produire au-delà de ses Livraisons, écrit dans la clé « outcome » de ses métadonnées. Elle se lit dans l’état présent des Projets, quelle que soit la période choisie : une Epic compte dès son premier Enfant démarré, ouverte ou fermée, et un Outcome visé écrit après le démarrage compte aussi. Elle ne dit pas si l’Outcome visé est atteint.',
    /** La Carte d'activité (`ActivityMap.tsx`), dans l'analyse du flux et parmi les deux horloges de l'onglet Décisions. */
    activityMap:
      'Les Transitions de la période, les changements de statut des tickets, selon le jour de la semaine et l’heure où elles ont eu lieu, dans votre fuseau : une case par jour et par heure, du lundi au dimanche. La création d’un ticket n’en est pas une (c’est une Arrivée), et les Epics et les Barrières ne comptent pas. Comptes bruts, non rapportés au nombre de lundis ou de mardis de la période ; l’intensité d’une case se lit par rapport à la case la plus chargée de la carte. Elle dit quand le travail avance ; les Heures à l’arrêt, quand rien n’a bougé alors que du travail attendait.',
    decisionMap:
      'Les Décisions de la période selon le jour de la semaine et l’heure où vous les avez prises, dans votre fuseau, à lire à côté de la Carte d’activité : l’horloge de la chaîne face à la vôtre. Comptes bruts ; l’intensité d’une case se lit, comme sur la Carte d’activité, par rapport à la case la plus chargée de la carte.',
  },
  /** Le cadre d'une tuile et sa tendance (`Tile`, `Trend` de `metrics/Tiles.tsx`), partagés par toutes les tuiles. */
  tileFrame: {
    about: (title: string) => `À propos de ${title}`,
    /** « Avant : » suivi de la valeur de la période précédente, quand la courante n'en a pas. */
    before: 'Avant : ',
    noPrevious: 'Pas de période précédente à comparer.',
    flat: 'stable',
    previous: (value: string) => `avant ${value}`,
    /** La phrase de la tendance pour les lecteurs d'écran, précédée de ce qu'elle mesure ; `sentence` commence par une minuscule. */
    labelled: (label: string, sentence: string) => `${label} : ${sentence}`,
  },
  /** Les sept tuiles des indicateurs (`MetricTiles`). */
  tiles: {
    heading: 'Indicateurs',
    throughput: 'Débit',
    soundThroughput: 'Débit sain',
    leadTime: 'Lead Time',
    cycleTime: 'Cycle Time',
    failureRate: 'Taux d’échec',
    recoveryTime: 'Temps de rétablissement',
    wip: 'WIP',
    deliveries: (n: number, count: string) => `${count} ${n >= 2 ? 'Livraisons' : 'Livraison'}`,
    criticalBugs: (n: number, count: string) => `${count} ${n >= 2 ? 'bugs critiques' : 'bug critique'}`,
    noDeliveries: 'Aucune Livraison sur la période.',
    noStartedDeliveries: 'Aucune Livraison démarrée sur la période.',
    noCriticalBugs: 'Aucun bug critique (P0 ou P1) livré sur la période.',
    deliveriesInPeriod: 'Livraisons sur la période',
    soundDeliveriesInPeriod: 'Livraisons saines sur la période',
    /** L'écart du Débit sain avec le Débit : les Livraisons revenues (`n`, déjà écrit dans `count`), puis le Débit. */
    belowThroughput: (_n: number, count: string, throughput: string) => `${count} de moins que le Débit (${throughput})`,
    allSound: 'Autant que le Débit : aucune Livraison n’est revenue.',
    /** Le Débit sain non significatif, en retrait : les Livraisons saines sur celles du Débit (`n`). */
    observedSound: (sound: string, n: number, deliveries: string) => `Observé : ${sound} sur ${deliveries} ${n >= 2 ? 'Livraisons' : 'Livraison'}`,
    provisional: 'Provisoire : des Livraisons peuvent encore revenir.',
    median: 'médiane',
    medianLabel: 'Médiane',
    p85: 'P85',
    notSignificant: 'Non significatif',
    observed: (percent: string, failed: string, deliveries: string) => `Observé : ${percent} (${failed} sur ${deliveries})`,
    failedOf: (failed: string, deliveries: string) => `${failed} sur ${deliveries} en échec`,
    coverage: (percent: string) => `Couverture ${percent}`,
    wipAt: (time: string) => `en cours à ${time}`,
    wipAtEnd: 'en cours à la fin de la période',
    average: 'moyenne',
    averageLabel: 'Moyenne',
  },
  /** Les cinq tuiles de la santé du flux (`HealthTiles`). */
  healthTiles: {
    heading: 'Santé du flux',
    balance: 'Arrivées vs Débit',
    balanceCaption: 'Arrivées moins Débit',
    arrivals: (n: number, count: string) => `${count} ${n >= 2 ? 'Arrivées' : 'Arrivée'}`,
    efficiency: 'Efficacité du flux',
    efficiencyCaption: 'du Cycle Time hors Blocage',
    /** « Blocage : 2 j sur 30 j de Cycle Time » : les deux durées s'insèrent entre ces trois morceaux. */
    blockedLead: 'Blocage : ',
    blockedOf: ' sur ',
    blockedTail: ' de Cycle Time',
    deliveriesWithBlockage: (deliveries: string) => `${deliveries} avec du Blocage`,
    noBlockage: 'Aucun Blocage pendant le travail.',
    efficiencyNote:
      'Souvent proche de 100\u00a0% : un ticket est démarré une fois débloqué. L’attente d’une dépendance se lit dans la Décomposition du Lead Time (Attente de dépendance).',
    reopening: 'Taux de Réouverture',
    closures: (n: number, count: string) => `${count} ${n >= 2 ? 'clôtures' : 'clôture'}`,
    /** L'accord se fait avec les clôtures : « 0 sur 1 clôture suivie ». */
    reopenedOf: (reopened: string, n: number, closures: string) =>
      `${reopened} sur ${closures} ${n >= 2 ? 'suivies' : 'suivie'} d’une Réouverture`,
    noClosures: 'Aucune clôture sur la période.',
    abandonment: 'Taux d’abandon',
    closedTickets: (n: number, count: string) => `${count} ${n >= 2 ? 'tickets fermés' : 'ticket fermé'}`,
    droppedOf: (dropped: string, closed: string) => `${dropped} sur ${closed}`,
    noClosedTickets: 'Aucun ticket fermé sur la période.',
    duplicates: (n: number, count: string) => `${count} ${n >= 2 ? 'doublons' : 'doublon'}`,
    superseded: (n: number, count: string) => `${count} ${n >= 2 ? 'remplacés' : 'remplacé'}`,
    causesSeparator: ', ',
    abandonmentNote:
      'Seuls les liens duplicates et supersedes sont reconnus : un ticket fermé «\u00a0Duplicate: …\u00a0» sans lien compte comme une Livraison.',
    ready: 'Prêts qui stagnent',
    readyTickets: (n: number, count: string) => `${count} ${n >= 2 ? 'Prêts' : 'Prêt'}`,
    staleOf: (ready: string, duration: string) => `sur ${ready}, depuis plus de ${duration}`,
    noReady: 'Aucun ticket Prêt.',
  },
  /** Les trois états du Parcours d'un ticket (`metrics/journey.ts`) : le nom de la colonne au kanban, et ce que le ticket y fait. */
  journeyStages: {
    backlog: 'Backlog',
    ready: 'Prêt',
    work: 'En cours',
    /** À lire après « du temps » : « 18 % du temps, à attendre une dépendance ». */
    backlogDoing: 'à attendre une dépendance',
    readyDoing: 'à attendre d’être démarré',
    workDoing: 'au travail',
  },
  /** Le Parcours d'un ticket (`JourneyPanel`). */
  journeyPanel: {
    heading: 'Le parcours d’un ticket',
    intro: 'Ce qui entre, ce qui attend, ce qui sort. Le tube est vide quand le ticket attend, plein quand on y travaille.',
    leadTimeNote: 'de la création à la Livraison, en médiane',
    cycleTimeNote: 'de travail, en médiane',
    medianOf: (title: string) => `${title}, médiane`,
    now: 'en ce moment',
    atEnd: 'à la fin de la période',
    arrivals: 'Arrivées',
    created: (n: number): string => (n >= 2 ? 'tickets créés' : 'ticket créé'),
    deliveries: 'Livraisons',
    /** « , dont 3 stagnent depuis plus de 14 j » : le nombre est un lien vers « À regarder ». */
    ofWhich: ', dont',
    stagnant: (n: number, count: string) => `${count} ${n >= 2 ? 'stagnent' : 'stagne'}`,
    staleFor: (duration: string) => `depuis plus de ${duration}`,
    blockedAmong: (n: number, count: string) => `, dont ${count} en Blocage`,
    shareOfTime: (doing: string) => `du temps, ${doing}`,
    tickets: (n: number, moment: string) => `${n >= 2 ? 'tickets' : 'ticket'} ${moment}`,
    empty: 'Aucune Livraison sur la période : le fil est dessiné sans proportions.',
    waiting: (percent: string) => `Un ticket livré a passé ${percent} de sa vie à attendre`,
    inBacklog: 'en Backlog',
    inReady: 'en Prêt',
    /** Suivi de la durée du Lead Time cumulé, puis de `end`. */
    where: (where: string, deliveries: string) =>
      `, surtout ${where}. Les parts sont celles du Lead Time cumulé des ${deliveries} de la période, soit `,
    end: '.',
    otherWait: (percent: string) =>
      ` Le reste, ${percent}, est une autre attente : ticket différé, ou revenu en Backlog après un premier démarrage.`,
    blockedShare: (percent: string) => ` Le Blocage compte pour ${percent}, dans le tronçon En cours.`,
  },
  /** Le Retravail (`ReworkPanel`). */
  rework: {
    title: 'Retravail',
    description:
      'Les tickets revenus sur la période : rouverts, rendus en cours de travail ou mis en échec par un Bug d’origine. Du plus d’événements au moins.',
    empty: 'Aucun ticket n’est revenu sur la période : ni Réouverture, ni Prise rendue, ni Bug d’origine.',
    list: 'Tickets en Retravail',
    reopens: (n: number, count: string) => `${count} ${n >= 2 ? 'Réouvertures' : 'Réouverture'}`,
    handbacks: (n: number, count: string) => `${count} ${n >= 2 ? 'Prises rendues' : 'Prise rendue'}`,
    /** `ids` : les identifiants des bugs, déjà joints. */
    escapedBugs: (n: number, ids: string) => `${n >= 2 ? 'Bugs d’origine' : 'Bug d’origine'} ${ids}`,
    separator: ', ',
  },
  /** La Tendance longue (`LongTrendPanel`). */
  longTrend: {
    title: 'Tendance longue',
    description:
      'Les 12 dernières semaines, du lundi au dimanche, quelle que soit la période choisie : le flux s’améliore-t-il ? Chaque semaine est comptée seule, sans lissage.',
    legend: 'Légende de la Tendance longue',
    throughput: 'Débit',
    soundThroughput: 'Débit sain',
    leadTime: 'Lead Time au P85',
    reopening: 'Taux de Réouverture',
    unreliable: (minimum: string) => `Moins de ${minimum} Livraisons`,
    partial: 'Semaine en cours',
    empty: 'Aucune Livraison ni clôture sur les 12 dernières semaines.',
    leadTimeSubject: 'Lead Time au P85 par semaine',
    reopeningSubject: 'Taux de Réouverture par semaine',
    deliveries: (n: number, count: string) => (n === 0 ? 'aucune Livraison' : `${count} ${n >= 2 ? 'Livraisons' : 'Livraison'}`),
    throughputLabel: (deliveries: string, weeks: string) => `Débit par semaine : ${deliveries} sur ${weeks} semaines.`,
    soundDeliveries: (n: number, count: string) => (n === 0 ? 'aucune Livraison saine' : `${count} ${n >= 2 ? 'Livraisons saines' : 'Livraison saine'}`),
    soundThroughputLabel: (deliveries: string, weeks: string) => `Débit sain par semaine : ${deliveries} sur ${weeks} semaines.`,
    /** Sous le titre du Débit sain, et à la suite de son nom pour les lecteurs d'écran : `reason` est le motif écrit (`failureRateReason`). */
    notSignificant: (reason: string) => `Non significatif. ${reason}`,
    /** Le Débit sain de la semaine en cours, dans l'infobulle de sa barre : `value` est déjà écrit (« 1 Livraison saine »). */
    provisionalPoint: (value: string) => `${value}, provisoire : des Livraisons peuvent encore revenir`,
    lineLabel: (subject: string, n: number, measured: string, weeks: string) =>
      `${subject} : ${measured} ${n >= 2 ? 'semaines mesurées' : 'semaine mesurée'} sur ${weeks}.`,
    week: (range: string) => `Semaine du ${range}`,
    point: (week: string, value: string) => `${week} : ${value}`,
    caption: 'Débit, Débit sain, Lead Time au P85 et Taux de Réouverture de chacune des 12 dernières semaines',
    /** La légende du tableau (`caption`), quand le Débit sain n'est pas significatif. */
    captionNotSignificant: (caption: string, reason: string) => `${caption}. Débit sain non significatif. ${reason}`,
    weekColumn: 'Semaine',
    deliveriesColumn: 'Livraisons',
    soundColumn: 'Livraisons saines',
    leadTimeColumn: 'Lead Time P85',
    reopeningColumn: 'Réouverture',
    remarkColumn: 'Remarque',
    reopeningCell: (percent: string, reopened: string, closures: string) => `${percent} (${reopened} sur ${closures})`,
    inProgress: 'En cours',
    /** La remarque de la semaine en cours, dès qu'elle a une Livraison : son Débit sain peut encore baisser. */
    soundProvisional: 'Débit sain provisoire',
    remarkSeparator: ', ',
  },
  /** Les avis de la page (`Notices.tsx`). Le motif d'un Projet illisible vient du serveur, tel quel. */
  notices: {
    ignoredSettings: (n: number): string => (n >= 2 ? 'Réglages de l’adresse ignorés' : 'Réglage de l’adresse ignoré'),
    zoneTitle: (asked: string) => `Le serveur ne connaît pas votre fuseau, ${asked}`,
    zoneBody: (counted: string) => `Les jours, les semaines et les heures des métriques sont comptés en ${counted}, le fuseau du serveur.`,
    unreadable: (n: number, count: string) =>
      n >= 2 ? `${count} Projets illisibles, absents de ces chiffres` : 'Un Projet illisible, absent de ces chiffres',
    /** Entre le nom du Projet et son motif. */
    reasonSeparator: ' : ',
  },
};

const en: typeof fr = {
  metricHelp: {
    throughput:
      'Number of Deliveries in the period: tickets closed because the work is done, excluding duplicates, superseded ones and Declines. It measures the delivery pace (the equivalent of DORA Deployment Frequency).',
    soundThroughput:
      'Number of Sound deliveries in the period: delivered first time, with no Reopen before their closure and no Escaped bug since, even one found months later (a Handback during work does not count). Read it next to Throughput: the gap is the Deliveries that came back. Provisional while the period is running; not significant while few bugs have a recorded origin (Coverage), like the Change failure rate.',
    leadTime:
      'Elapsed time between a ticket’s creation and its last closure, waits included. It is the delay the requester sees: how long it takes for a request to be delivered.',
    cycleTime:
      'Cumulative time spent in work (in progress, assigned to an agent, blocked, In review, In integration, Awaiting validation, or another status the Project declares as work), from the first start to closure. It measures how long the work itself takes: the gap with Lead Time shows how long tickets wait before being picked up.',
    failureRate:
      'Share of Deliveries that led to at least one bug, linked by a “discovered from” link. It measures the quality of what is delivered (the equivalent of DORA Change Failure Rate). Not significant while few bugs have a recorded origin (Coverage).',
    recoveryTime:
      'Lead Time of critical bugs (P0 and P1) delivered in the period. It measures how fast the team reacts to an incident (the equivalent of DORA MTTR).',
    wip: 'Number of tickets being worked on at the same time. Too much parallel work stretches Cycle Time: a low, steady WIP is the sign of a flow under control.',
    balance:
      'Tickets created (Arrivals) minus tickets delivered in the period. Positive, the work stock grows; negative, it shrinks. It tells whether the team keeps up with demand.',
    efficiency:
      'Share of Cycle Time spent working rather than in Blockage, waiting for another ticket that is not closed. The higher it is, the less started work stays stuck behind its dependencies.',
    reopening:
      'Share of the period’s closures followed by a Reopen. A reopened ticket was not really finished: a high rate points to work closed too early or poorly defined.',
    abandonment:
      'Share of closed tickets closed as a duplicate of another or superseded by another (Dropped). Neither good nor bad in itself, it tells about backlog hygiene and duplicated work.',
    ready:
      'Ready tickets (no blocking dependency, can be started) waiting for more than 14 days without being started. They point to forgotten or low-priority work, to triage or close.',
    waitingValidation:
      'A ticket Awaiting validation that has waited for more than 24 hours of Elapsed time, nights and weekends included: since its move to Awaiting validation, or since the question a human Barrier had already asked at that move. It waits for your decision (a Green light, an answer, a test): until you make it, the chain cannot move on.',
    stalledFlow:
      'A project has at least 3 Ready tickets and no ticket has changed status for more than 12 hours of Elapsed time, nights included. Nothing moves while work is waiting: look into why, which the Signal does not say, and an agent can work without changing a status. Epics and Barriers do not count. A project with no Transition for more than 7 days is dormant and has none.',
    risingStock:
      'A project’s Inventory, its tickets not closed apart from Epics and Barriers, rose in each of the last 3 full weeks (Monday to Sunday): by at least 25% and by at least 3 tickets in all, with no week carrying more than half of the rise. The Signal says the Inventory is rising, not why. It is not a one-day burst, like planning an Epic: it takes 3 weeks in a row.',
    sendBackLoop:
      'A ticket not yet closed that went back to development at least 3 times after a review, an integration or a validation (Send-backs). The defect keeps coming back, or the need is unclear: better look at the ticket than run one more round.',
    saturatedGate:
      'More tickets Awaiting validation, across all projects, than your Decision capacity (5 by default, the decisionCapacity key of config.json): as many is not enough. It is a Signal about you, not about a project: you are the bottleneck. It stays certain when a project could not be read, since the count seen already exceeds it. Human Barriers do not count.',
    firstPassAcceptance:
      'Share of the period’s Reviewed deliveries (at least one pass In review) that never went back to development: no Send-back from review, integration or validation. It tells whether the agent chain gets it right the first time. Not significant under 10 Reviewed deliveries; the trend compares it with the previous period.',
    reviewCoverage:
      'Share of the period’s Deliveries that went In review at least once (the Reviewed deliveries). It tells whether First-pass acceptance is representative: when it is low, the acceptance rests on few Deliveries.',
    reviewRounds:
      'The period’s Reviewed deliveries by number of Review rounds (each pass In review): 1, 2, 3, 4 or more. Many rounds mean a defect that keeps coming back or an unclear need.',
    sendBacks:
      'Each time one of the period’s Deliveries went back to development from a Handoff status (a Send-back), by the status it left: review, integration or validation. A Send-back is not Rework: the chain stops a defect before the Delivery.',
    failureRateAfterReview:
      'The Change failure rate of Reviewed deliveries only, next to that of Deliveries that were not reviewed: does review prevent Escaped bugs? Not significant while few bugs have a recorded origin (Coverage), like the Change failure rate.',
    cycleTimeBreakdown:
      'The cumulative Cycle Time of the period’s Deliveries, in six parts that add up: the time in each Handoff status (Review, Integration, Human wait), Blockage, and the rest of the work, split at the first Send-back into Development and Fixing. It tells where working time goes.',
    humanWait:
      'The time a Delivery spent Awaiting validation, outside Blockage: it was waiting for your test, your decision or your Green light. Median and P85 of the Deliveries that waited only, and the share of this time in the period’s cumulative Cycle Time. Under 4 Deliveries that waited, the percentiles are not trustworthy.',
    heldDecisions:
      'The period’s Green lights and Rejections that nothing has contradicted: a Green light is contradicted when the Delivery after it is reopened or gets an Escaped bug, a Rejection when the ticket is reopened. That is all the history can say about a Decision: not that it was right, only that nothing has contradicted it. Provisional while the period is running.',
    heldDecisionsWeekly:
      'Green lights and Rejections for each of the last 12 weeks, dated by their Decision, and those nothing has contradicted since, on the same scale: the gap is the contradicted Decisions. A recent Decision has not had time to be contradicted yet.',
    decisionSenses:
      'The period’s Decisions, the exits from Awaiting validation, by the status they take the ticket to: Green light (towards a Delivery or In integration), Rerun (back into the chain), Rejection (closed without a Delivery) or Postponement (out of the chain without being closed).',
    declines:
      'Tickets closed in the period with the declined label: you decided not to do them. Neither Deliveries nor Dropped tickets, they count neither in Throughput nor in Lead Time. Neither good nor bad in itself: declining is a decision too.',
    evidencedDeliveries:
      'Share of the period’s Deliveries through the chain (at least one Handoff status since their last Reopen) that bring together all four pieces of evidence: a Written intent when first started, a Review round, a pass In integration and your Green light. A Written intent the history cannot read is missing. Only Projects that have Awaiting validation count.',
    withoutGreenLight:
      'The period’s Deliveries that went through a Handoff status since their last Reopen, but were closed without a Green light in between: the chain delivered them without your decision. Work done by hand, outside the chain, is never listed. Only Projects that have Awaiting validation count.',
    attentionCost:
      'The average number of Decisions the period’s Deliveries through the chain asked for, all their Decisions included, even those before a Reopen. Each Rerun raises it: one more time you had to judge. Only Projects that have Awaiting validation count.',
    attentionCostWeekly:
      'The Attention cost of each of the last 12 weeks: the Decisions asked for by the week’s Deliveries through the chain, dated by their last closure, per Delivery. A week without a Delivery through the chain has no point.',
    acceptanceWithIntent:
      'First-pass acceptance of the Reviewed deliveries that had a Written intent, non-empty acceptance criteria, when first started. Compare it with the others: does writing the intent before starting avoid Send-backs? Not significant under 10 Reviewed deliveries.',
    acceptanceWithoutIntent:
      'First-pass acceptance of the Reviewed deliveries without a Written intent when first started: no acceptance criteria, criteria written later, or criteria the history cannot read. Not significant under 10 Reviewed deliveries.',
    targetOutcomes:
      'Share of started Epics, those with at least one Child started, that have a Target outcome: the result the Epic must produce beyond its Deliveries, written under the “outcome” key of its metadata. It reads the Projects as they are now, whatever the chosen period: an Epic counts from its first started Child, open or closed, and a Target outcome written after the start counts too. It does not say whether the Target outcome is reached.',
    activityMap:
      'The period’s Transitions, the tickets’ status changes, by the day of the week and hour they happened, in your time zone: one cell per day and hour, Monday to Sunday. Creating a ticket is not one (it is an Arrival), and Epics and Barriers do not count. Raw counts, not adjusted for how many Mondays or Tuesdays the period has; a cell’s intensity is read against the busiest cell of the map. It tells when work moves; the Stalled hours, when nothing moved while work was waiting.',
    decisionMap:
      'The period’s Decisions by the day of the week and hour you made them, in your time zone, to read next to the Activity map: the chain’s clock against yours. Raw counts; as on the Activity map, a cell’s intensity is read against the busiest cell of its own map.',
  },
  tileFrame: {
    about: (title) => `About ${title}`,
    before: 'Previously: ',
    noPrevious: 'No previous period to compare with.',
    flat: 'steady',
    previous: (value) => `previously ${value}`,
    labelled: (label, sentence) => `${label}: ${sentence}`,
  },
  tiles: {
    heading: 'Key metrics',
    throughput: 'Throughput',
    soundThroughput: 'Sound throughput',
    leadTime: 'Lead Time',
    cycleTime: 'Cycle Time',
    failureRate: 'Change failure rate',
    recoveryTime: 'Time to restore',
    wip: 'WIP',
    deliveries: (n, count) => `${count} ${n === 1 ? 'Delivery' : 'Deliveries'}`,
    criticalBugs: (n, count) => `${count} ${n === 1 ? 'critical bug' : 'critical bugs'}`,
    noDeliveries: 'No Deliveries in the period.',
    noStartedDeliveries: 'No started Deliveries in the period.',
    noCriticalBugs: 'No critical bugs (P0 or P1) delivered in the period.',
    deliveriesInPeriod: 'Deliveries in the period',
    soundDeliveriesInPeriod: 'Sound deliveries in the period',
    belowThroughput: (_n, count, throughput) => `${count} fewer than Throughput (${throughput})`,
    allSound: 'Same as Throughput: no Delivery came back.',
    observedSound: (sound, n, deliveries) => `Observed: ${sound} of ${deliveries} ${n === 1 ? 'Delivery' : 'Deliveries'}`,
    provisional: 'Provisional: Deliveries may still come back.',
    median: 'median',
    medianLabel: 'Median',
    p85: 'P85',
    notSignificant: 'Not significant',
    observed: (percent, failed, deliveries) => `Observed: ${percent} (${failed} of ${deliveries})`,
    failedOf: (failed, deliveries) => `${failed} of ${deliveries} failed`,
    coverage: (percent) => `Coverage ${percent}`,
    wipAt: (time) => `in progress at ${time}`,
    wipAtEnd: 'in progress at the end of the period',
    average: 'average',
    averageLabel: 'Average',
  },
  healthTiles: {
    heading: 'Flow health',
    balance: 'Arrivals vs Throughput',
    balanceCaption: 'Arrivals minus Throughput',
    arrivals: (n, count) => `${count} ${n === 1 ? 'Arrival' : 'Arrivals'}`,
    efficiency: 'Flow efficiency',
    efficiencyCaption: 'of Cycle Time outside Blockage',
    blockedLead: 'Blockage: ',
    blockedOf: ' out of ',
    blockedTail: ' of Cycle Time',
    deliveriesWithBlockage: (deliveries) => `${deliveries} with Blockage`,
    noBlockage: 'No Blockage during work.',
    efficiencyNote:
      'Often close to 100%: a ticket is started once unblocked. Waiting for a dependency shows in the Lead Time breakdown (Dependency wait).',
    reopening: 'Reopen rate',
    closures: (n, count) => `${count} ${n === 1 ? 'closure' : 'closures'}`,
    reopenedOf: (reopened, _n, closures) => `${reopened} of ${closures} followed by a Reopen`,
    noClosures: 'No closures in the period.',
    abandonment: 'Drop rate',
    closedTickets: (n, count) => `${count} ${n === 1 ? 'closed ticket' : 'closed tickets'}`,
    droppedOf: (dropped, closed) => `${dropped} of ${closed}`,
    noClosedTickets: 'No closed tickets in the period.',
    duplicates: (n, count) => `${count} ${n === 1 ? 'duplicate' : 'duplicates'}`,
    superseded: (_n, count) => `${count} superseded`,
    causesSeparator: ', ',
    abandonmentNote:
      'Only duplicates and supersedes links are recognized: a ticket closed as “Duplicate: …” without a link counts as a Delivery.',
    ready: 'Stale ready',
    readyTickets: (n, count) => `${count} ${n === 1 ? 'Ready ticket' : 'Ready tickets'}`,
    staleOf: (ready, duration) => `of ${ready}, for more than ${duration}`,
    noReady: 'No Ready tickets.',
  },
  journeyStages: {
    backlog: 'Backlog',
    ready: 'Ready',
    work: 'In progress',
    backlogDoing: 'waiting for a dependency',
    readyDoing: 'waiting to be started',
    workDoing: 'being worked on',
  },
  journeyPanel: {
    heading: 'Ticket journey',
    intro: 'What comes in, what waits, what goes out. The tube is empty while the ticket waits, full while it is being worked on.',
    leadTimeNote: 'from creation to Delivery, median',
    cycleTimeNote: 'of work, median',
    medianOf: (title) => `${title}, median`,
    now: 'right now',
    atEnd: 'at the end of the period',
    arrivals: 'Arrivals',
    created: (n) => (n === 1 ? 'ticket created' : 'tickets created'),
    deliveries: 'Deliveries',
    ofWhich: ', of which',
    stagnant: (n, count) => `${count} ${n === 1 ? 'has' : 'have'} been stale`,
    staleFor: (duration) => `for more than ${duration}`,
    blockedAmong: (n, count) => `, of which ${count} ${n === 1 ? 'is' : 'are'} Blocked`,
    shareOfTime: (doing) => `of the time, ${doing}`,
    tickets: (n, moment) => `${n === 1 ? 'ticket' : 'tickets'} ${moment}`,
    empty: 'No Deliveries in the period: the thread is drawn without proportions.',
    waiting: (percent) => `A delivered ticket spent ${percent} of its life waiting`,
    inBacklog: 'in Backlog',
    inReady: 'in Ready',
    where: (where, deliveries) => `, mostly ${where}. Shares are those of the cumulative Lead Time of the period’s ${deliveries}, that is `,
    end: '.',
    otherWait: (percent) => ` The rest, ${percent}, is another kind of wait: a deferred ticket, or one sent back to Backlog after a first start.`,
    blockedShare: (percent) => ` Blockage accounts for ${percent}, within the In progress section.`,
  },
  rework: {
    title: 'Rework',
    description: 'Tickets that came back in the period: reopened, handed back mid-work or failed by an Escaped bug. Most events first.',
    empty: 'No ticket came back in the period: no Reopen, no Handback, no Escaped bug.',
    list: 'Tickets in Rework',
    reopens: (n, count) => `${count} ${n === 1 ? 'Reopen' : 'Reopens'}`,
    handbacks: (n, count) => `${count} ${n === 1 ? 'Handback' : 'Handbacks'}`,
    escapedBugs: (n, ids) => `${n === 1 ? 'Escaped bug' : 'Escaped bugs'} ${ids}`,
    separator: ', ',
  },
  longTrend: {
    title: 'Long trend',
    description:
      'The last 12 weeks, Monday to Sunday, whatever the chosen period: is the flow improving? Each week is counted on its own, without smoothing.',
    legend: 'Long trend legend',
    throughput: 'Throughput',
    soundThroughput: 'Sound throughput',
    leadTime: 'Lead Time at P85',
    reopening: 'Reopen rate',
    unreliable: (minimum) => `Fewer than ${minimum} Deliveries`,
    partial: 'Current week',
    empty: 'No Deliveries or closures in the last 12 weeks.',
    leadTimeSubject: 'Lead Time at P85 per week',
    reopeningSubject: 'Reopen rate per week',
    deliveries: (n, count) => (n === 0 ? 'no Deliveries' : `${count} ${n === 1 ? 'Delivery' : 'Deliveries'}`),
    throughputLabel: (deliveries, weeks) => `Throughput per week: ${deliveries} over ${weeks} weeks.`,
    soundDeliveries: (n, count) => (n === 0 ? 'no Sound deliveries' : `${count} ${n === 1 ? 'Sound delivery' : 'Sound deliveries'}`),
    soundThroughputLabel: (deliveries, weeks) => `Sound throughput per week: ${deliveries} over ${weeks} weeks.`,
    notSignificant: (reason) => `Not significant. ${reason}`,
    provisionalPoint: (value) => `${value}, provisional: Deliveries may still come back`,
    lineLabel: (subject, n, measured, weeks) => `${subject}: ${measured} ${n === 1 ? 'week' : 'weeks'} measured out of ${weeks}.`,
    week: (range) => `Week of ${range}`,
    point: (week, value) => `${week}: ${value}`,
    caption: 'Throughput, Sound throughput, Lead Time at P85 and Reopen rate for each of the last 12 weeks',
    captionNotSignificant: (caption, reason) => `${caption}. Sound throughput not significant. ${reason}`,
    weekColumn: 'Week',
    deliveriesColumn: 'Deliveries',
    soundColumn: 'Sound deliveries',
    leadTimeColumn: 'Lead Time P85',
    reopeningColumn: 'Reopens',
    remarkColumn: 'Note',
    reopeningCell: (percent, reopened, closures) => `${percent} (${reopened} of ${closures})`,
    inProgress: 'In progress',
    soundProvisional: 'Sound throughput provisional',
    remarkSeparator: ', ',
  },
  notices: {
    ignoredSettings: (n) => (n === 1 ? 'URL setting ignored' : 'URL settings ignored'),
    zoneTitle: (asked) => `The server does not know your time zone, ${asked}`,
    zoneBody: (counted) => `Days, weeks and hours in the metrics are counted in ${counted}, the server’s time zone.`,
    unreadable: (n, count) => (n === 1 ? 'One unreadable Project, left out of these figures' : `${count} unreadable Projects, left out of these figures`),
    reasonSeparator: ': ',
  },
};

export const tiles = { fr, en };
