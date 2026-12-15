/**
 * Zone « metrics », groupes de la page : la page Métriques, la vue qui la remplit (et la Vue globale), sa barre d'outils, ce que
 * l'adresse dit (`metrics/params.ts`), la silhouette de chargement et le Rapport de rétrospective. Voir `../metrics.ts`.
 */
const fr = {
  metricsPage: {
    title: 'Métriques',
    /** `project` : le Projet tel qu'une phrase le nomme (`projectInSentence`). */
    description: (project: string) => `Le flux de livraison de ${project}, mesuré depuis l’historique Dolt, comparé à la période précédente.`,
  },
  metricsView: {
    /** Le périmètre de la Vue globale, tel que le titre du Rapport de rétrospective le nomme. */
    overview: 'Vue globale',
    computing: 'Calcul des métriques en cours…',
    errorTitle: 'Impossible de calculer les métriques',
    noProjectTitle: 'Aucun Projet n’a pu être mesuré',
    noProjectBody: 'Les métriques se calculent depuis l’historique Dolt d’un Projet lisible. Réessayez quand sa base sera de nouveau accessible.',
    chartsHeading: 'Graphiques',
    flowHeading: 'Analyse du flux',
    /** Le moment de l'âge des tickets Prêts : l'heure du calcul (« 20:00 ») pendant la période, sa fin après. */
    momentAt: (time: string) => `à ${time}`,
    momentEnd: 'à la fin de la période',
  },
  metricsToolbar: {
    period: 'Période',
    /** Un préréglage : `days` est le nombre de jours déjà écrit. */
    presetDays: (days: string) => `${days} jours`,
    custom: 'Personnalisée',
    splitBy: 'Découper par',
    busy: 'Calcul en cours',
    computedAt: (time: string) => `Calculé à ${time}`,
    timeZone: (zone: string) => `Fuseau ${zone}`,
    refresh: 'Actualiser les métriques',
    customRange: 'Plage personnalisée',
    from: 'Du',
    to: 'Au',
  },
  /** Ce que l'adresse demandait et que la page ne sert pas (`metrics/params.ts`), et les refus d'une plage personnalisée. */
  metricsParams: {
    unknownRange: (range: string) => `La période « ${range} » n’existe pas (7d, 30d ou 90d).`,
    customShown: 'La plage personnalisée est affichée.',
    presetShown: (days: string) => `Les ${days} derniers jours sont affichés.`,
    /** Le découpage dans une phrase (« Découpage par priorité affiché. »). */
    dimensionNames: { type: 'type', priority: 'priorité', project: 'Projet' },
    dimensionShown: (dimension: string) => `Découpage par ${dimension} affiché.`,
    projectOnlyInOverview: (shown: string) => `Le découpage par Projet n’existe qu’en Vue globale. ${shown}`,
    unknownDimension: (by: string, choices: string, shown: string) => `Le découpage « ${by} » n’existe pas (${choices}). ${shown}`,
    missingBound: 'Une plage personnalisée a besoin de « from » et « to » ensemble.',
    notADay: (value: string) => `« ${value} » n’est pas un jour (AAAA-MM-JJ).`,
    reversed: (from: string, to: string) => `La plage commence après sa fin (${from} > ${to}).`,
    future: (to: string, today: string) => `La plage dépasse aujourd’hui (${to} > ${today}).`,
    tooEarly: (from: string) => `La plage doit commencer le 1er janvier 1970 ou après : ${from} est trop tôt.`,
    tooLong: (days: string, max: string) => `La plage est trop longue : ${days} jours, au plus ${max}.`,
    /** Un onglet que la page n'a pas : `choices`, ceux qu'elle peut avoir. */
    unknownTab: (tab: string, choices: string) => `L’onglet « ${tab} » n’existe pas (${choices}) : l’onglet par défaut est affiché.`,
  },
  metricsSkeleton: {
    loading: 'Chargement des métriques',
  },
  /** Le Rapport de rétrospective (`metrics/retrospective.ts`), en markdown : la syntaxe (`#`, `|`, `_`) reste dans le code. */
  retrospective: {
    title: (scope: string, range: string) => `Rétrospective : ${scope}, ${range}`,
    indicators: 'Indicateurs',
    indicator: 'Indicateur',
    period: 'Période',
    previous: 'Précédente',
    evolution: 'Évolution',
    throughput: 'Débit',
    leadTimeMedian: 'Lead Time (médiane)',
    leadTimeP85: 'Lead Time (P85)',
    reopenRate: 'Taux de Réouverture',
    failureRate: 'Taux d’échec',
    deliveries: (count: string, n: number) => `${count} ${n >= 2 ? 'Livraisons' : 'Livraison'}`,
    closures: (count: string, n: number) => `${count} ${n >= 2 ? 'clôtures' : 'clôture'}`,
    /** « 2 sur 21 clôtures » : une part et son tout, déjà écrits. */
    outOf: (part: string, whole: string) => `${part} sur ${whole}`,
    notSignificant: ', non significatif',
    /** Le Débit sain d'une période qui court (bdesk-3e9.8), comme sa tuile le dit : des Livraisons peuvent encore revenir. */
    provisional: ', provisoire',
    /**
     * Sous le tableau, le motif d'un indicateur non significatif (le Débit sain, le Taux d'échec) : `measure` est son nom, masculin. `reason` commence par une
     * majuscule (« Couverture insuffisante… ») : en français, la phrase la met en minuscule après les deux-points.
     */
    notSignificantNote: (measure: string, reason: string) => `${measure} non significatif : ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`,
    soundProvisional: 'Débit sain provisoire : des Livraisons peuvent encore revenir.',
    better: ', en mieux',
    worse: ', en moins bien',
    stable: 'stable',
    /** La Chaîne d'agents (bdesk-pz0.8) : son titre et celui de l'Acceptation au premier passage sont ceux de la page (`agentChain`). */
    reviewedDeliveries: (count: string, n: number) => `${count} ${n >= 2 ? 'Livraisons relues' : 'Livraison relue'}`,
    acceptanceNote: (reviewed: string, n: number, minimum: string) =>
      `Acceptation au premier passage non significative : ${reviewed} ${n >= 2 ? 'Livraisons relues' : 'Livraison relue'}, il en faut au moins ${minimum}.`,
    humanWaitMedian: 'Attente humaine (médiane)',
    humanWaitP85: 'Attente humaine (P85)',
    /** `deliveries` : les Livraisons qui ont attendu, déjà écrites (« 5 Livraisons ») ; `percent` : la part de l'Attente humaine dans le Cycle Time cumulé. */
    humanWaitNote: (deliveries: string, n: number, percent: string) =>
      `Attente humaine : médiane et P85 ${n >= 2 ? `des ${deliveries} qui ont` : `de ${deliveries} qui a`} attendu votre validation ; ${percent} du Cycle Time cumulé de la période.`,
    humanWaitUnreliable: (minimum: string) => ` Moins de ${minimum} Livraisons : les centiles ne disent pas grand-chose.`,
    /**
     * La section Décisions (bdesk-3e9.8), quand la page a ses onglets : ses titres et ses phrases sont ceux de l'onglet Décisions (`decisionsTab`,
     * `heldDecisions`, `evidenced`…). Ici, les Feux verts ou les Refus d'un sens que rien n'a démentis : « 5 tenus », « 0 tenu ».
     */
    held: (n: number, count: string) => `${count} ${n >= 2 ? 'tenus' : 'tenu'}`,
    /** Un titre suivi de ce qu'il compte, déjà écrit : « Livraisons sans Feu vert (1 Livraison) ». */
    headingCount: (heading: string, count: string) => `${heading} (${count})`,
    longTrend: (weeks: string, n: number) => `Tendance longue (${weeks} ${n >= 2 ? 'semaines' : 'semaine'})`,
    weekOf: 'Semaine du',
    running: ' (en cours)',
    /** `minimum` : le nombre de Livraisons déjà écrit. */
    unreliable: (minimum: string) => `Moins de ${minimum} Livraisons dans la semaine : le centile ne dit pas grand-chose.`,
    rework: (tickets: string) => `Retravail (${tickets})`,
    tickets: (count: string, n: number) => `${count} ${n >= 2 ? 'tickets' : 'ticket'}`,
    noRework: 'Aucun ticket n’est revenu sur la période : ni Réouverture, ni Prise rendue, ni Bug d’origine.',
    reopens: (count: string, n: number) => `${count} ${n >= 2 ? 'Réouvertures' : 'Réouverture'}`,
    handbacks: (count: string, n: number) => `${count} ${n >= 2 ? 'Prises rendues' : 'Prise rendue'}`,
    /** `ids` : les identifiants des bugs, déjà écrits en code markdown. */
    originBugs: (n: number, ids: string) => `${n >= 2 ? 'Bugs d’origine' : 'Bug d’origine'} ${ids}`,
    /** Une ligne de liste : ce dont elle parle, puis ce qu'elle en dit. */
    item: (subject: string, detail: string) => `${subject} : ${detail}`,
    signalsHeading: 'Signaux en cours',
    signalsHeadingAt: (signals: string, at: string) => `Signaux en cours (${signals}, au ${at})`,
    signals: (count: string, n: number) => `${count} ${n >= 2 ? 'Signaux' : 'Signal'}`,
    /** Le compte quand l'état de la Porte humaine saturée est inconnu : les Signaux établis, un minimum ; aucun, ce n'est pas « 0 Signal ». */
    signalsEstablished: (count: string, n: number) => (n === 0 ? 'aucun Signal établi' : `au moins ${count} ${n >= 2 ? 'Signaux' : 'Signal'}`),
    /**
     * L'état inconnu de la Porte humaine saturée, qui ne se compte pas parmi les Signaux : le compte vu (`observed` écrit, `seen` le nombre : 0 quand rien n'a été
     * vu), la capacité, et les Projets dont le compte manque (`unreadable` écrit, `n` leur nombre).
     */
    gateUnknown: (observed: string, seen: number, capacity: string, unreadable: string, n: number) =>
      `Porte humaine saturée : état inconnu. ${seen === 0 ? 'Aucun ticket À valider dans les Projets lus' : `Au moins ${observed} ${seen >= 2 ? 'tickets' : 'ticket'} À valider`} pour une Capacité de décision de ${capacity}, ${n >= 2 ? `${unreadable} Projets illisibles` : 'un Projet illisible'}.`,
    /** Le même, quand aucun Projet n'a pu être compté : rien n'a été lu, la file est indisponible (comme son en-tête le dit à l'écran). */
    gateUnavailable: 'Porte humaine saturée : état inconnu. File de décisions indisponible : aucun Projet n’a pu être lu.',
    signalsUnreadable: 'Les Signaux n’ont pas pu être lus.',
    noSignals:
      'Aucune Dérive, aucun Blocage long, aucun Prêt qui stagne, aucun WIP inhabituel, aucun Flux à l’arrêt, aucun Stock en hausse, aucune Validation qui attend ni aucune Boucle de Retours en ce moment.',
  },
  /** Le bouton qui copie le Rapport de rétrospective et son aperçu (`metrics/RetrospectiveReport.tsx`). */
  retrospectiveReport: {
    copy: 'Copier le rapport',
    copied: 'Rapport copié',
    failed: 'Copie impossible',
    copyTitle: 'Copier le rapport de rétrospective de la période, en markdown',
    copiedAnnounce: 'Rapport de rétrospective copié dans le presse-papiers.',
    failedAnnounce: 'Copie impossible : le rapport est dans l’aperçu, à copier à la main.',
    preview: 'Aperçu du rapport de rétrospective',
    previewRegion: 'Rapport de rétrospective (markdown)',
    preparing: 'Préparation du rapport…',
  },
};

const en: typeof fr = {
  metricsPage: {
    title: 'Metrics',
    description: (project) => `The delivery flow of ${project}, measured from the Dolt history, compared with the previous period.`,
  },
  metricsView: {
    overview: 'Overview',
    computing: 'Calculating metrics…',
    errorTitle: 'Unable to calculate the metrics',
    noProjectTitle: 'No Project could be measured',
    noProjectBody: 'Metrics are calculated from the Dolt history of a readable Project. Try again when its database is reachable again.',
    chartsHeading: 'Charts',
    flowHeading: 'Flow analysis',
    momentAt: (time) => `at ${time}`,
    momentEnd: 'at the end of the period',
  },
  metricsToolbar: {
    period: 'Period',
    presetDays: (days) => `${days} days`,
    custom: 'Custom',
    splitBy: 'Break down by',
    busy: 'Calculating',
    computedAt: (time) => `Calculated at ${time}`,
    timeZone: (zone) => `Time zone ${zone}`,
    refresh: 'Refresh metrics',
    customRange: 'Custom range',
    from: 'From',
    to: 'To',
  },
  metricsParams: {
    unknownRange: (range) => `The period “${range}” does not exist (7d, 30d or 90d).`,
    customShown: 'The custom range is shown.',
    presetShown: (days) => `The last ${days} days are shown.`,
    dimensionNames: { type: 'type', priority: 'priority', project: 'Project' },
    dimensionShown: (dimension) => `Breakdown by ${dimension} shown.`,
    projectOnlyInOverview: (shown) => `The breakdown by Project only exists in the Overview. ${shown}`,
    unknownDimension: (by, choices, shown) => `The breakdown “${by}” does not exist (${choices}). ${shown}`,
    missingBound: 'A custom range needs “from” and “to” together.',
    notADay: (value) => `“${value}” is not a day (YYYY-MM-DD).`,
    reversed: (from, to) => `The range starts after its end (${from} > ${to}).`,
    future: (to, today) => `The range goes past today (${to} > ${today}).`,
    tooEarly: (from) => `The range must start on or after January 1, 1970: ${from} is too early.`,
    tooLong: (days, max) => `The range is too long: ${days} days, at most ${max}.`,
    unknownTab: (tab, choices) => `The tab “${tab}” does not exist (${choices}): the default tab is shown.`,
  },
  metricsSkeleton: {
    loading: 'Loading metrics',
  },
  retrospective: {
    title: (scope, range) => `Retrospective: ${scope}, ${range}`,
    indicators: 'Key metrics',
    indicator: 'Metric',
    period: 'Period',
    previous: 'Previous',
    evolution: 'Change',
    throughput: 'Throughput',
    leadTimeMedian: 'Lead Time (median)',
    leadTimeP85: 'Lead Time (P85)',
    reopenRate: 'Reopen rate',
    failureRate: 'Change failure rate',
    deliveries: (count, n) => `${count} ${n === 1 ? 'Delivery' : 'Deliveries'}`,
    closures: (count, n) => `${count} ${n === 1 ? 'closure' : 'closures'}`,
    outOf: (part, whole) => `${part} of ${whole}`,
    notSignificant: ', not significant',
    provisional: ', provisional',
    notSignificantNote: (measure, reason) => `${measure} not significant: ${reason.startsWith('Coverage') ? reason : `${reason.charAt(0).toLowerCase()}${reason.slice(1)}`}`,
    soundProvisional: 'Sound throughput provisional: Deliveries may still come back.',
    better: ', better',
    worse: ', worse',
    stable: 'steady',
    reviewedDeliveries: (count, n) => `${count} ${n === 1 ? 'Reviewed delivery' : 'Reviewed deliveries'}`,
    acceptanceNote: (reviewed, n, minimum) =>
      `First-pass acceptance not significant: ${reviewed} ${n === 1 ? 'Reviewed delivery' : 'Reviewed deliveries'}, at least ${minimum} needed.`,
    humanWaitMedian: 'Human wait (median)',
    humanWaitP85: 'Human wait (P85)',
    humanWaitNote: (deliveries, _n, percent) =>
      `Human wait: median and P85 of the ${deliveries} that waited for your validation; ${percent} of the period’s cumulative Cycle Time.`,
    humanWaitUnreliable: (minimum) => ` Fewer than ${minimum} Deliveries: the percentiles say little.`,
    held: (_n, count) => `${count} held`,
    headingCount: (heading, count) => `${heading} (${count})`,
    longTrend: (weeks, n) => `Long trend (${weeks} ${n === 1 ? 'week' : 'weeks'})`,
    weekOf: 'Week of',
    running: ' (in progress)',
    unreliable: (minimum) => `Fewer than ${minimum} Deliveries in the week: the percentile says little.`,
    rework: (tickets) => `Rework (${tickets})`,
    tickets: (count, n) => `${count} ${n === 1 ? 'ticket' : 'tickets'}`,
    noRework: 'No ticket came back in the period: no Reopen, no Handback, no Escaped bug.',
    reopens: (count, n) => `${count} ${n === 1 ? 'Reopen' : 'Reopens'}`,
    handbacks: (count, n) => `${count} ${n === 1 ? 'Handback' : 'Handbacks'}`,
    originBugs: (n, ids) => `${n === 1 ? 'Escaped bug' : 'Escaped bugs'} ${ids}`,
    item: (subject, detail) => `${subject}: ${detail}`,
    signalsHeading: 'Current Signals',
    signalsHeadingAt: (signals, at) => `Current Signals (${signals}, as of ${at})`,
    signals: (count, n) => `${count} ${n === 1 ? 'Signal' : 'Signals'}`,
    signalsEstablished: (count, n) => (n === 0 ? 'no Signal established' : `at least ${count} ${n === 1 ? 'Signal' : 'Signals'}`),
    gateUnknown: (observed, seen, capacity, unreadable, n) =>
      `Decision capacity: state unknown. ${seen === 0 ? 'No ticket awaiting validation in the projects read' : `At least ${observed} ${seen === 1 ? 'ticket' : 'tickets'} awaiting validation`}, decision capacity ${capacity}; ${n === 1 ? 'one project' : `${unreadable} projects`} could not be read.`,
    gateUnavailable: 'Decision capacity: state unknown. Decision queue unavailable: no project could be read.',
    signalsUnreadable: 'The Signals could not be read.',
    noSignals:
      'No Drift, no Long blockage, no Stale ready, no Unusual WIP, no Stalled flow, no Rising inventory, no Waiting validation and no Send-back loop right now.',
  },
  retrospectiveReport: {
    copy: 'Copy report',
    copied: 'Report copied',
    failed: 'Copy failed',
    copyTitle: 'Copy the period’s retrospective report, as markdown',
    copiedAnnounce: 'Retrospective report copied to the clipboard.',
    failedAnnounce: 'Copy failed: the report is in the preview, to copy by hand.',
    preview: 'Retrospective report preview',
    previewRegion: 'Retrospective report (markdown)',
    preparing: 'Preparing the report…',
  },
};

export const page = { fr, en };
