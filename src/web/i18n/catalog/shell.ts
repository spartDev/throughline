import type { Zone } from './zone';

/**
 * Zone « shell » (bdesk-ewr.2) : `shell/`, `palette/`, `shortcuts/`, `live/`, `ui/`, `data/`, `lib/` (dont `signals.ts`), `theme/`, titres d'onglet, et les pages
 * qui n'appartiennent à aucune autre zone (Vue globale, accueil « À regarder » et « Depuis votre dernière visite », page introuvable, erreur de route). Le sélecteur de langue
 * (`LanguageToggle`, entrées de la palette) y a ses textes.
 *
 * Textes partagés que les autres zones lisent ici : `common` (Réessayer, Sans titre…), `sections` (noms des onglets d'un Projet),
 * `signals` (sortes et phrases des Signaux), `badges` (Priorité, Abandon, Renoncement), `projectNames` (le nom d'un Projet sans nom), `loadErrors`.
 */
const fr = {
  language: {
    /** Nom du groupe de boutons du sélecteur. */
    group: 'Langue',
    /** La position « suivre le navigateur ». Les autres portent le nom de la langue écrit dans cette langue (`LANGUAGE_NAMES`). */
    system: 'Langue du navigateur',
    /** Mots qui trouvent les entrées de langue dans la palette, en plus de leur libellé. */
    keywords: ['langue', 'language', 'traduction', 'français', 'anglais', 'english', 'french'],
  },
  /** Mots que toute l'interface emploie. */
  common: {
    retry: 'Réessayer',
    close: 'Fermer',
    /** Ce qui s'écrit à la place d'un titre (ticket, page, Projet) qu'on ne verrait pas. */
    untitled: 'Sans titre',
    loading: 'Chargement…',
    /** Un Projet que le serveur n'arrive pas à lire. */
    unreadable: 'Illisible',
    /** Devant la raison d'un Projet illisible, pour les lecteurs d'écran (« Illisible : base verrouillée »). */
    unreadableBecause: 'Illisible : ',
  },
  /** Les onglets d'un Projet (barre latérale, barre d'onglets, fil d'Ariane, palette, raccourcis). */
  sections: {
    kanban: 'Kanban',
    signals: 'À regarder',
    epics: 'Epics',
    metrics: 'Analyses',
  },
  layout: {
    skipToContent: 'Aller au contenu',
    /** Nom du contenu principal (`<main>`), que le lecteur d'écran dit quand il prend le focus. */
    main: 'Contenu',
    search: 'Rechercher',
    today: 'Aujourd’hui',
    analyses: 'Analyses',
    allProjects: 'Tous les projets',
    options: 'Préférences',
    filterProjects: 'Filtrer les projets',
    noMatches: 'Aucun projet correspondant.',
    primaryNavigation: 'Navigation principale',
    /** La barre d'onglets du mobile. */
    tabs: 'Onglets',
    /** Premier onglet du Projet, qui revient au Brief tous Projets confondus. */
    home: 'Accueil',
    /** Sur mobile, le nom des liens entre ces deux pages, posés en haut de chacune. */
    allProjectsPages: 'Pages de tous les Projets',
    breadcrumb: "Fil d'Ariane",
    /** Suite du nom du bouton du Projet sur mobile, pour les lecteurs d'écran : « bdesk, changer de Projet ». */
    switchProject: ', changer de Projet',
    shortcuts: 'Raccourcis clavier',
    showShortcuts: 'Afficher les raccourcis clavier',
    projects: 'Projets',
    noProjects: 'Aucun Projet trouvé.',
    projectsUnavailable: 'Projets indisponibles : le serveur ne répond pas.',
    loadingProjects: 'Chargement des Projets',
  },
  theme: {
    group: 'Thème',
    system: 'Thème du système',
    light: 'Thème clair',
    dark: 'Thème sombre',
    /** Mots qui trouvent les thèmes dans la palette, en plus de leur libellé. */
    keywords: ['apparence', 'mode', 'couleurs', 'clair', 'sombre', 'thème', 'dark', 'light'],
  },
  /** Les raccourcis de l'application et leur aide. Les touches ne changent pas d'une langue à l'autre, seuls les libellés. */
  shortcuts: {
    groups: { general: 'Général', navigation: 'Navigation' },
    togglePalette: 'Ouvrir la palette de commandes',
    showHelp: 'Afficher les raccourcis clavier',
    goToHome: 'Aller à l’accueil',
    goToOverview: 'Aller à la Vue globale',
    switchProject: 'Changer de Projet',
    /** « Aller à Métriques » : le nom d'un onglet (`sections`). */
    goTo: (place: string) => `Aller à ${place}`,
    helpTitle: 'Raccourcis clavier',
    helpDescription:
      'Ils sont ignorés quand le curseur est dans un champ de saisie. Entrée et les flèches restent au bouton, au lien ou à la liste qui les utilise.',
    list: 'Liste des raccourcis',
    /** Entre deux touches d'une même action : « H ou ← ». */
    or: 'ou',
    /** Entre deux étapes d'une séquence : « G puis K ». */
    then: 'puis',
  },
  /** Le nom écrit des touches qui ne sont pas un signe (`keyCaps`). */
  keys: {
    escape: 'Échap',
    space: 'Espace',
    tab: 'Tab',
    shift: 'Maj',
  },
  live: {
    lost: 'Mises à jour en direct interrompues : reconnexion en cours. Ce qui est affiché peut ne plus être à jour.',
    reconnect: 'Reconnecter',
    refreshFailed: 'Actualisation impossible : les données affichées ne sont peut-être plus à jour.',
  },
  /** Titres et détails d'une erreur de chargement (`describeError`). */
  loadErrors: {
    unreachable: 'Le serveur Throughline est injoignable',
    unreachableDetail: 'Vérifiez que la commande throughline tourne toujours, puis réessayez.',
    unreadableProject: 'Projet illisible',
    serverError: 'Le serveur a rencontré une erreur',
    notFound: 'Ressource introuvable',
    failed: 'Chargement impossible',
    /** Le détail d'une réponse d'erreur sans message. */
    http: (status: number) => `Erreur HTTP ${status}`,
  },
  /** Le nom d'un Projet dont le dossier n'a pas de nom qu'on voie, et les Projets dans une phrase (`data/projectNames.ts`). */
  projectNames: {
    /** Après « de » ou « dans » : « Les tickets de ce Projet ». */
    thisProject: 'ce Projet',
    /** Un nom entre guillemets : ce qui est entre guillemets est un nom, quoi qu'il dise. */
    quoted: (name: string) => `« ${name} »`,
    /** Les Projets sans nom d'une liste, ensemble, après les autres. `count` : leur nombre écrit. */
    unnamedInList: (count: string, n: number) => (n >= 2 ? `${count} Projets sans nom` : 'un Projet sans nom'),
    /** Un Projet sans nom, en tête de sa ligne. */
    unnamedLabel: 'Un Projet sans nom',
  },
  /** Les Signaux (`lib/signals.ts`) : le nom de chaque sorte, et ce qu'il dit. Les durées et les nombres arrivent écrits. */
  signals: {
    kinds: {
      drift: 'Dérive',
      longBlockage: 'Blocage long',
      stagnantReady: 'Prêt qui stagne',
      unusualWip: 'WIP inhabituel',
      stalledFlow: 'Flux à l’arrêt',
      risingStock: 'Stock en hausse',
      waitingValidation: 'Validation qui attend',
      sendBackLoop: 'Boucle de Retours',
    },
    /** D'où vient le Cycle Time de référence. */
    scopes: { type: 'des Livraisons du même type', project: 'des Livraisons du Projet' },
    drift: (cycleTime: string, reference: string, scope: string) =>
      `${cycleTime} de Cycle Time en cours, au-delà de ${reference}, le P85 ${scope}`,
    longBlockage: (duration: string) => `bloqué en cours de travail depuis ${duration}`,
    stagnantReady: (age: string) => `Prêt depuis ${age}`,
    /** `wip` et `threshold` : les nombres écrits ; `n` : le WIP, pour l'accord. */
    unusualWip: (wip: string, threshold: string, n: number) =>
      `${wip} ${n >= 2 ? 'tickets' : 'ticket'} en cours, au-delà de ${threshold}, le P85 du WIP quotidien des 90 derniers jours`,
    /** `ready` : le nombre écrit, toujours au moins 3 (le seuil du Flux à l'arrêt) : toujours au pluriel. */
    stalledFlow: (ready: string, duration: string) => `${ready} tickets Prêts, et aucune Transition depuis ${duration}`,
    /**
     * `stock` : le Stock écrit, au début de la première semaine puis à la fin de chacune. Il finit à 3 tickets au moins (le plancher du Stock en hausse),
     * sur 3 semaines : toujours au pluriel.
     */
    risingStock: (stock: readonly string[]) =>
      `Stock de ${stock[0]} à ${stock.at(-1)} tickets en ${stock.length - 1} semaines (${stock.join(' → ')}), en hausse chaque semaine`,
    waitingValidation: (duration: string) => `À valider depuis ${duration}`,
    /** Une Validation qui attend dont l'attente part d'une Barrière humaine (ADR 0011) : `duration` depuis la question, `validation` depuis le passage À valider. */
    waitingSinceQuestion: (duration: string, validation: string) => `Vous attend depuis ${duration}, dont ${validation} À valider`,
    /** `count` : le nombre écrit, toujours au moins 3 (le seuil de la Boucle de Retours) : toujours au pluriel. */
    sendBackLoop: (count: string) => `${count} Retours au développement, sans être fermé`,
    /** La Porte humaine saturée (CONTEXT.md) : un Signal de l'utilisateur, pas d'un Projet, hors des sortes de `kinds`. */
    saturatedGate: 'Porte humaine saturée',
    /**
     * Ce qu'elle dit : `observed` et `capacity` écrits, `n` le compte (plus que la capacité, au moins 2 : toujours au pluriel). `atLeast` : un Projet n'a pas pu
     * être lu, le compte vu est un minimum, et le dépassement reste certain.
     */
    saturatedGateSentence: (observed: string, capacity: string, atLeast: boolean) =>
      `${atLeast ? 'au moins ' : ''}${observed} tickets À valider pour une Capacité de décision de ${capacity}`,
  },
  badges: {
    /** Infobulle d'une priorité : « Priorité Haute » (`label` : le nom de la priorité). */
    priority: (label: string) => `Priorité ${label}`,
    abandon: 'Abandon',
    /** Infobulle de la pastille, avec son motif. */
    abandonTitle: (reason: string) => `Abandon : ${reason}`,
    /** Le motif, dit après la pastille aux lecteurs d'écran. */
    abandonSpoken: (reason: string) => ` : ${reason}`,
    duplicateOf: (id: string) => `doublon de ${id}`,
    supersededBy: (id: string) => `remplacé par ${id}`,
    /** Pastille d'un Renoncement (ADR 0008) : fermé parce que l'utilisateur a décidé de ne pas le faire. */
    decline: 'Renoncement',
    /** Infobulle de la pastille, avec son motif. */
    declineTitle: 'Renoncement : décidé de ne pas le faire',
    /** Le motif, dit après la pastille aux lecteurs d'écran. */
    declineSpoken: ' : décidé de ne pas le faire',
  },
  palette: {
    title: 'Palette de commandes',
    description:
      'Cherchez un Projet, une Epic ou un ticket, ou lancez une commande. Flèches pour choisir, Entrée pour ouvrir.',
    /** Noms des régions de statut, qui n'ont pas de titre à l'écran. */
    searchState: 'État de la recherche',
    resultCountLabel: 'Nombre de résultats',
    /** Verbe du pied de la palette, selon la ligne sélectionnée. */
    verbs: {
      goTo: 'Aller à',
      switchProject: 'Changer de Projet',
      openEpic: 'Ouvrir l’Epic',
      openIssue: 'Ouvrir le ticket',
      widen: 'Élargir la recherche',
      retry: 'Réessayer',
      run: 'Exécuter',
      open: 'Ouvrir',
    },
    placeholder: 'Chercher un ticket, une Epic, un Projet ou une commande',
    placeholderProjects: 'Changer de Projet',
    loadingTickets: 'Chargement des tickets…',
    /** `projects` : la liste écrite par `projectList`. */
    ticketsUnavailable: (projects: string) => `Tickets indisponibles : ${projects}.`,
    noResults: (search: string) => `Aucun résultat pour « ${search} ».`,
    nothingYet: 'Rien à afficher pour le moment.',
    projectsFailed: 'Impossible de charger les Projets : le serveur ne répond pas.',
    widenHeading: 'Élargir',
    widen: (search: string) => `Chercher « ${search} » dans tous les Projets`,
    navigate: 'naviguer',
    close: 'fermer',
    /** Décompte que seuls les lecteurs d'écran lisent. `count` : le nombre écrit. */
    results: (count: string, n: number) => (n >= 2 ? `${count} résultats` : `${count} résultat`),
    /** Sous les tickets, au-delà de la limite d'affichage. */
    more: (count: string, n: number) =>
      n >= 2 ? `${count} autres correspondances : affinez la recherche.` : `${count} autre correspondance : affinez la recherche.`,
    headings: {
      switchProject: 'Changer de Projet',
      navigation: 'Navigation',
      projects: 'Projets',
      epics: 'Epics',
      issues: 'Tickets',
      recentIssues: 'Tickets récents',
      actions: 'Actions',
    },
    currentProject: 'Projet courant',
    active: 'Actif',
    allProjects: 'Tous les Projets',
    /** Mots qui trouvent l'accueil (« À regarder » de tous les Projets), en plus de son nom. */
    homeKeywords: ['accueil', 'aujourd’hui', 'brief', 'dernière visite', 'nouveautés', 'tous les projets'],
    /** Mots qui trouvent la Vue globale, en plus de son nom. */
    overviewKeywords: ['tous les projets', 'analyses'],
    metricsKeywords: ['métriques'],
    /** Mots qui trouvent l'aide des raccourcis, en plus de son nom. */
    shortcutsKeywords: ['aide', 'touches', 'clavier'],
  },
  pages: {
    /** Le nom du titre d'une page qui charge. */
    loadingTitle: 'Chargement…',
    comingSoon: 'À venir',
  },
  /** La Vue globale : son titre est aussi son nom partout (barre latérale, onglets, palette, fil d'Ariane). */
  overview: {
    title: 'Vue globale',
    description:
      'Tous les projets · Flux de travail et décisions',
    projects: 'Projets suivis',
    none: 'Aucun Projet trouvé',
    /** « Throughline scanne `~/Developer` à la recherche… » : le texte autour du dossier. */
    scanBefore: 'Throughline scanne ',
    scanAfter: ' à la recherche de Projets stockés en Dolt.',
    /** « Pour scanner d’autres dossiers, listez-les dans la clé `roots` de `config.json`, puis relancez la commande. » */
    configBefore: 'Pour scanner d’autres dossiers, listez-les dans la clé ',
    configBetween: ' de ',
    configAfter: ', puis relancez la commande.',
    loadFailed: 'Impossible de charger les Projets',
    loading: 'Chargement des Projets',
    ignored: (count: string, n: number) => (n >= 2 ? `${count} dossiers ignorés` : `${count} dossier ignoré`),
    modes: { embedded: 'Dolt embarqué', server: 'Dolt serveur' },
  },
  /** La page « À regarder » : son titre est le nom de son onglet (`sections.signals`). */
  signalsPage: {
    /** Courte : la File de décisions doit tenir dans le premier écran, sous elle (bdesk-3e9.6). */
    globalDescription: 'Ce qui attend votre décision, puis ce qui s’est passé depuis votre dernière visite et ce qui mérite d’être regardé, dans tous les Projets.',
    /** `project` : le Projet comme une phrase le nomme (`projectInSentence`). Courte, comme `globalDescription` : la première demande de la file doit tenir dans le premier écran. */
    projectDescription: (project: string) => `Ce qui attend votre décision, puis ce qui mérite d’être regardé maintenant, dans ${project}.`,
    loadFailed: 'Impossible de lire les Signaux',
    loading: 'Chargement des Signaux',
    /** Seulement quand tout a été lu et que rien n'attend : jamais quand un Projet de la page n'a pas pu être lu, ni quand le compte de la file est incomplet. */
    nothingTitle: 'Rien à regarder',
    /**
     * À la place de `nothingTitle` quand rien de plus n'est à dire. `other` : la file montrée porte déjà un Signal (une Validation qui attend, la Porte humaine
     * saturée) ; `scope` : `all` quand tout a été lu (des Barrières ou des demandes attendent), `read` sur l'accueil et `project` sur la page d'un Projet quand
     * un compte manque : le titre ne dit que ce qui a été lu.
     */
    noSignalsTitle: (other: boolean, scope: 'all' | 'read' | 'project') =>
      `${other ? 'Aucun autre Signal' : 'Aucun Signal'}${scope === 'read' ? ' dans les Projets lus' : scope === 'project' ? ' dans ce Projet' : ''}`,
    /** La Validation qui attend se lit sur les lignes de la File de décisions, et la Porte humaine saturée sur son en-tête : la phrase ne dit rien d'elles. */
    nothing: 'Aucune Dérive, aucun Blocage long, aucun Prêt qui stagne, aucun WIP inhabituel, aucun Flux à l’arrêt, aucun Stock en hausse ni aucune Boucle de Retours en ce moment.',
    /** Quand aucun Projet n'a pu être lu : ni « Rien à regarder », ni zéro. */
    unavailableTitle: 'Signaux indisponibles',
    unavailable: 'Aucun Projet n’a pu être lu en entier : rien ne dit ce qui mérite d’être regardé.',
    /** Le même, sur la page d'un Projet qui n'a pas pu être lu : les autres ont pu l'être (le compte de la file le montre). */
    unavailableHere: 'Ce Projet n’a pas pu être lu en entier : rien ne dit ce qui y mérite d’être regardé.',
    /** Entre le Projet d'un WIP inhabituel et ce qu'il dit : « bdesk : 7 tickets en cours… ». */
    separator: ' : ',
  },
  /**
   * « Questions bloquantes », sur l'accueil (tous Projets) et sur la page « À regarder » d'un Projet, juste après la File de décisions : les Barrières humaines ouvertes
   * (ADR 0010), chacune avec son Projet, sa raison, les tickets qu'elle retient et son âge. Ce ne sont ni des Signaux ni des tickets À valider. `count` : leur nombre écrit.
   */
  humanGates: {
    title: 'Questions bloquantes',
    more: (count: string, n: number) => n === 1 ? 'Une autre question' : `${count} autres questions`,
    count: (count: string, n: number) => (n >= 2 ? `${count} Barrières` : `${count} Barrière`),
    description: 'Les Barrières qui attendent l’utilisateur, de la plus ancienne à la plus récente : les tickets qu’elles retiennent restent en Blocage tant qu’elles ne sont pas levées.',
    /** À la place de la raison, quand la Barrière n'en a pas. */
    noReason: 'Sans raison donnée',
    /** Devant les tickets qu'elle retient. */
    holds: 'retient',
    /** Devant le titre d'une Epic qu'elle retient, dans le lien vers sa page, pour les lecteurs d'écran (le pictogramme le dit aux autres). */
    epic: 'Epic',
    /** Une Barrière qui ne retient aucun ticket ouvert. */
    holdsNothing: 'ne retient aucun ticket ouvert',
    /**
     * Son âge, depuis sa création : `age` est déjà écrit (`formatAge`), une durée (« il y a 3 j », « hier ») ou, au-delà de 30 jours, une date (« 30 oct. » :
     * `dated`, qui demande « le »).
     */
    placed: (age: string, dated: boolean) => (dated ? `posée le ${age}` : `posée ${age}`),
    /** Devant l'identifiant de la Barrière, dans le lien qui l'ouvre, pour les lecteurs d'écran. */
    link: 'Barrière',
  },
  /** Demande de décision du Brief et de la File (ADR 0020). Le contenu du ticket reste dans sa langue. */
  decisionQuestion: {
    missing: 'Question non renseignée',
    invalid: 'Demande illisible',
    structured: 'Demande structurée',
    barrier: 'Raison de la Barrière humaine',
    options: (count: string, n: number) => n >= 2 ? `${count} options` : `${count} option`,
    recommended: 'Option recommandée',
  },
  /** Le Brief de l'accueil. Une validation de plus de 24 h n'est connue que par sa ligne : si des lignes manquent, ce nombre est un minimum. */
  brief: {
    greeting: (hour: number): string => (hour < 18 ? 'Bonjour' : 'Bonsoir'),
    computedToday: (time: string) => `calculé à ${time}`,
    computedEarlier: (instant: string) => `calculé le ${instant}`,
    none: 'Aucune validation ne vous attend.',
    unknownTracking: 'Aucune validation en attente. Le suivi des validations n’a pas pu être vérifié pour tous les Projets.',
    untracked: 'Aucun Projet n’utilise le statut « À valider ».',
    summary: (count: string, n: number, partial: boolean, late: string, allLate: boolean, latePartial: boolean, capacity: string) => {
      const start = `${partial ? 'Au moins ' : ''}${count} ${n === 1 ? 'validation vous attend' : 'validations vous attendent'}`;
      const overdue = allLate
        ? n === 1 ? ' depuis plus de 24 h' : ', toutes depuis plus de 24 h'
        : late ? `, dont ${latePartial ? 'au moins ' : ''}${late} depuis plus de 24 h` : '';
      return `${start}${overdue}, pour une capacité de ${capacity}.`;
    },
    title: 'À vous de décider',
    requests: (count: string, n: number, partial: boolean) => `${partial ? 'Au moins ' : ''}${count} ${n === 1 ? 'demande' : 'demandes'}`,
    overdueSuffix: ', soit plus de 24 h',
    more: (count: string, n: number) => n === 1 ? 'Une autre demande' : `${count} autres demandes`,
    attention: {
      title: 'Votre attention',
      source: 'File de décisions',
      question: 'Quelle part de la file dépasse 24 h d’attente ?',
      count: (late: string, total: string, n: number) => `${late} ${n > 1 ? 'demandes' : 'demande'} sur ${total}`,
      oldest: (duration: string) => `La plus ancienne attend depuis ${duration}.`,
      scope: 'Seules les demandes détaillées sont prises en compte.',
      explore: 'Explorer les analyses',
    },
    evidence: 'Pièces',
    writtenIntent: { present: 'Intention écrite présente', absent: 'Intention écrite absente', unknown: 'Intention écrite inconnue' },
    open: 'Ouvrir le ticket',
    actions: {
      apply: 'À appliquer',
      effect: 'Effet à mesurer',
      plan: 'Effet du plan',
      target: 'Outcome visé au départ',
      count: (count: string, partial: boolean) => partial ? `Au moins ${count}` : count,
      morePlans: 'Voir les autres choix',
      moreEffects: 'Voir les autres effets',
      declared: 'Arbitrage déclaré',
      both: 'Changements vérifiés et déclarés',
      ago: (duration: string) => `il y a ${duration}`,
      invalid: 'Bilan à vérifier',
      pending: 'Plan en partie appliqué',
      projectsMissing: 'Lecture partielle des Projets. Des actions peuvent manquer.',
      partial: 'Certains apprentissages sont incomplets ou invérifiables. Des actions peuvent manquer.',
      title: 'Brief du matin',
      back: 'Retour au Brief',
    },
  },
  /**
   * La File de décisions (bdesk-3e9.6), en tête de « À regarder » : les tickets À valider, du plus ancien au plus récent, et le compte de tous les Projets contre la
   * Capacité de décision. Les nombres et les durées arrivent écrits ; `n` : le nombre, pour l'accord.
   */
  decisionQueue: {
    title: 'File de décisions',
    help:
      'Les tickets À valider, du plus ancien au plus récent, chacun avec son attente et ses preuves. Les Tours de relecture, les Retours et le passage En intégration sont ceux de la tentative en cours : depuis la dernière Réouverture, ou la création. L’Intention écrite se lit à son premier démarrage. Un passage En intégration observé ne prouve ni un test réussi ni une CI verte. L’attente est la durée continue depuis le passage À valider, Blocages compris : l’Attente humaine des métriques, elle, les retranche. Quand une Barrière humaine posait déjà la question à ce passage, l’attente part de la question.',
    /** Le nom de la portée du compte global, partout où il est dit. */
    allProjects: 'Tous Projets',
    /** Le compte de tous les Projets suivis contre la capacité, lecture complète. */
    load: (observed: string, n: number, capacity: string) => `${observed} ${n >= 2 ? 'validations' : 'validation'} pour une capacité de ${capacity}`,
    /** Le même en lecture partielle : le compte vu est un minimum. */
    loadAtLeast: (observed: string, n: number, capacity: string) => `Au moins ${observed} ${n >= 2 ? 'validations' : 'validation'} pour une capacité de ${capacity}`,
    /** En lecture partielle, rien vu : ce qui a été lu, jamais « au moins 0 ». */
    noneRead: (capacity: string) => `Aucune validation dans les Projets lus, pour une capacité de ${capacity}`,
    /** Des demandes comptées par le résumé de leur Projet, sans ligne : il n'a pas pu être lu en entier. */
    undetailed: (count: string, n: number) =>
      n >= 2
        ? `${count} demandes comptées ne sont pas détaillées : leur Projet n’a pas pu être lu en entier.`
        : 'Une demande comptée n’est pas détaillée : son Projet n’a pas pu être lu en entier.',
    /** La page d'un Projet qui n'a pas pu être lu, à la place de son compte. */
    unreadHere: 'Ce Projet n’a pas pu être lu en entier.',
    /** Ce que le compte dit de la porte, en toutes lettres (jamais par la seule couleur). */
    states: { under: 'Sous la capacité', at: 'À capacité', over: 'Porte humaine saturée', unknown: 'État inconnu' },
    /** Les Projets dont le compte manque. */
    unreadable: (count: string, n: number) => (n >= 2 ? `${count} Projets sont illisibles.` : 'Un Projet est illisible.'),
    /** Le compte du seul Projet de la page, à côté du compte de tous les Projets : jamais une fraction de la capacité. */
    local: (count: string, n: number) => (n === 0 ? 'Aucune validation dans ce Projet' : n >= 2 ? `${count} validations dans ce Projet` : `${count} validation dans ce Projet`),
    /** L'instant du calcul (`formatInstant`). */
    computedAt: (instant: string) => `Calculée le ${instant}`,
    refresh: 'Actualiser',
    /** Une relecture a échoué : ce qui est affiché est le calcul d'avant (le bandeau de l'échec l'annonce, cette ligne le montre près de l'instant du calcul). */
    stale: 'Données du dernier calcul : l’actualisation a échoué.',
    unavailable: 'File de décisions indisponible : aucun Projet n’a pu être lu.',
    /** Le nom de la liste des demandes, pour les lecteurs d'écran. */
    list: 'Demandes, de la plus ancienne à la plus récente',
    /** L'attente d'une demande : `duration` écrite (`formatDuration`). */
    waiting: (duration: string) => `À valider depuis ${duration}`,
    /** La marque de la Validation qui attend, sur sa ligne. */
    overdue: 'À valider depuis plus de 24 h',
    /**
     * L'attente d'une demande dont une Barrière humaine posait déjà la question à son passage À valider (`DecisionQueueItem.gate`, ADR 0011) : depuis la question,
     * `duration` écrite (`formatDuration`). Sa marque, au-delà de 24 h, est `overdueSinceQuestion`.
     */
    waitingSinceQuestion: (duration: string) => `Vous attend depuis ${duration}`,
    overdueSinceQuestion: 'Vous attend depuis plus de 24 h',
    /**
     * L'instant de la question (`DecisionQueueGate.askedAt`, écrit avec `formatInstant`) reste celui de la Barrière,
     * même quand l'attente est bornée plus tard.
     */
    asked: (instant: string) => `Question posée le ${instant}`,
    /** Le jour du passage À valider (`formatDay`). */
    validationSince: (day: string) => `À valider depuis le ${day}`,
    /** Devant l'identifiant de la Barrière, dans le lien qui l'ouvre, pour les lecteurs d'écran. */
    questionLink: 'Barrière',
    writtenIntent: { present: 'Intention écrite', absent: 'Sans Intention écrite', unknown: 'Intention écrite inconnue' },
    rounds: (count: string, n: number) => (n === 0 ? 'Aucun Tour de relecture' : n >= 2 ? `${count} Tours de relecture` : `${count} Tour de relecture`),
    /** Les Retours de la tentative, par origine : `parts` déjà écrites (« 1 de relecture »), dans l'ordre relecture, intégration, validation. */
    sendBacks: (parts: readonly string[]) => (parts.length === 0 ? 'Aucun Retour' : `Retours : ${parts.join(', ')}`),
    sendBackOrigin: {
      review: (count: string) => `${count} de relecture`,
      integration: (count: string) => `${count} d’intégration`,
      validation: (count: string) => `${count} de validation`,
    },
    integration: { observed: 'Passage En intégration observé', notObserved: 'Passage En intégration non observé' },
    blocked: 'En Blocage',
    /** Devant les autres Signaux du ticket, nommés. */
    otherSignals: 'Aussi : ',
  },
  /** « Depuis votre dernière visite », en tête de l'accueil (voir « Dernière visite » dans CONTEXT.md). Les instants arrivent écrits (`formatInstant`). */
  sinceLastVisit: {
    title: 'Depuis votre dernière visite',
    /** `instant` : la Dernière visite. */
    since: (instant: string) => `Depuis le ${instant}, dans tous les Projets, les mauvaises nouvelles d’abord.`,
    withoutLastVisit:
      'Ces dernières 24 heures, dans tous les Projets, les mauvaises nouvelles d’abord : aucune visite n’est encore notée dans ce navigateur.',
    /** Les genres, au pluriel : ce sont des listes de tickets. */
    kinds: {
      reopenings: 'Réouvertures',
      escapedBugs: 'Bugs d’origine',
      deliveries: 'Livraisons',
      newBlockages: 'Nouveaux Blocages',
      arrivals: 'Arrivées',
    },
    /**
     * Un genre et son compte, tels que les lecteurs d'écran les disent (« Livraisons : 3 tickets ») : la ligne, elle, montre le nom et le nombre seul.
     * `kind` : le nom du genre ; `count` : le nombre écrit.
     */
    spokenKind: (kind: string, count: string, n: number) => (n >= 2 ? `${kind} : ${count} tickets` : `${kind} : ${count} ticket`),
    /** Un Bug d'origine, sous son titre : les Livraisons qu'il met en échec (`ids` : leurs identifiants, déjà joints). */
    failedDeliveries: (ids: string, n: number) => (n >= 2 ? `Livraisons en échec : ${ids}` : `Livraison en échec : ${ids}`),
    /** Le bouton qui note la visite : la Dernière visite devient l'instant des données affichées. */
    markSeen: 'Tout vu',
    /** Ce qu'il fait, pour son infobulle et les lecteurs d'écran. `instant` : l'instant des données affichées. */
    markSeenHint: (instant: string) => `La prochaine fois, ne montrer que ce qui s’est passé après le ${instant}`,
    /**
     * À côté de « Tout vu », quand des Projets n'ont pas pu être lus : ce que le geste laissera de côté (le bouton reste utilisable, un Projet peut rester
     * illisible longtemps). `since` : le début de la fenêtre affichée ; `projects` : leurs noms, écrits par `projectList`.
     */
    skippedByMarkSeen: (since: string, projects: string, n: number) =>
      n >= 2
        ? `« Tout vu » laissera de côté ce qui s’est passé depuis le ${since} dans ces Projets illisibles : ${projects}.`
        : `« Tout vu » laissera de côté ce qui s’est passé depuis le ${since} dans ce Projet illisible : ${projects}.`,
    /** Annoncé une fois la visite notée. */
    markedSeen: (instant: string) => `Visite notée : tout est vu jusqu’au ${instant}.`,
    /** Annoncé une fois la visite notée par-dessus des Projets illisibles : les mêmes paramètres que `markedSeen` et `skippedByMarkSeen`. */
    markedSeenSkipping: (instant: string, since: string, projects: string, n: number) =>
      n >= 2
        ? `Visite notée : tout est vu jusqu’au ${instant}. Ce qui s’est passé depuis le ${since} dans ces Projets illisibles ne sera pas montré : ${projects}.`
        : `Visite notée : tout est vu jusqu’au ${instant}. Ce qui s’est passé depuis le ${since} dans ce Projet illisible ne sera pas montré : ${projects}.`,
    /** Le nom de la région de statut qui annonce `markedSeen`. */
    lastVisit: 'Dernière visite',
    loading: 'Chargement de ce qui s’est passé depuis votre dernière visite',
    loadFailed: 'Impossible de lire ce qui s’est passé depuis votre dernière visite',
  },
  notFound: {
    title: 'Page introuvable',
    notice: 'Cette adresse ne correspond à aucune page',
    back: 'Aller à la Vue globale',
    /** « Les pages d’un Projet sont de la forme `/p/identifiant/kanban`. » */
    hintBefore: 'Les pages d’un Projet sont de la forme ',
    hintPath: '/p/identifiant/kanban',
    hintAfter: '.',
  },
  routeError: {
    title: 'Une erreur a interrompu l’affichage de cette page',
    reload: 'Recharger la Vue globale',
  },
  projectGate: {
    unavailable: 'Projets indisponibles',
    loading: 'Chargement du Projet',
    notFound: 'Projet introuvable',
    unknown: (id: string) => `Aucun Projet n’a l’identifiant « ${id} »`,
    back: 'Voir les Projets suivis',
    unknownHint: 'Il a peut-être été masqué dans la configuration, ou son dossier a été déplacé.',
    unreadable: 'Ce Projet est illisible',
    unreadableDetail: 'Le serveur n’a pas pu lire sa base.',
  },
};

const en: typeof fr = {
  language: {
    group: 'Language',
    system: 'Browser language',
    keywords: ['language', 'langue', 'translation', 'english', 'french', 'français'],
  },
  common: {
    retry: 'Retry',
    close: 'Close',
    untitled: 'Untitled',
    loading: 'Loading…',
    unreadable: 'Unreadable',
    unreadableBecause: 'Unreadable: ',
  },
  sections: {
    kanban: 'Kanban',
    signals: 'Watch list',
    epics: 'Epics',
    metrics: 'Analytics',
  },
  layout: {
    skipToContent: 'Skip to content',
    main: 'Content',
    search: 'Search',
    today: 'Today',
    analyses: 'Analytics',
    allProjects: 'All projects',
    options: 'Preferences',
    filterProjects: 'Filter projects',
    noMatches: 'No matching projects.',
    primaryNavigation: 'Main navigation',
    tabs: 'Tabs',
    home: 'Home',
    allProjectsPages: 'Pages for all projects',
    breadcrumb: 'Breadcrumb',
    switchProject: ', switch project',
    shortcuts: 'Keyboard shortcuts',
    showShortcuts: 'Show keyboard shortcuts',
    projects: 'Projects',
    noProjects: 'No projects found.',
    projectsUnavailable: 'Projects unavailable: the server is not responding.',
    loadingProjects: 'Loading projects',
  },
  theme: {
    group: 'Theme',
    system: 'System theme',
    light: 'Light theme',
    dark: 'Dark theme',
    keywords: ['appearance', 'mode', 'colors', 'light', 'dark', 'theme'],
  },
  shortcuts: {
    groups: { general: 'General', navigation: 'Navigation' },
    togglePalette: 'Open the command palette',
    showHelp: 'Show keyboard shortcuts',
    goToHome: 'Go to Home',
    goToOverview: 'Go to the Overview',
    switchProject: 'Switch project',
    goTo: (place: string) => `Go to ${place}`,
    helpTitle: 'Keyboard shortcuts',
    helpDescription:
      'They are ignored while the cursor is in a text field. Enter and the arrow keys stay with the button, link or list that uses them.',
    list: 'Shortcut list',
    or: 'or',
    then: 'then',
  },
  keys: {
    escape: 'Esc',
    space: 'Space',
    tab: 'Tab',
    shift: 'Shift',
  },
  live: {
    lost: 'Live updates interrupted: reconnecting. What is shown may be out of date.',
    reconnect: 'Reconnect',
    refreshFailed: 'Refresh failed: the data shown may be out of date.',
  },
  loadErrors: {
    unreachable: 'The Throughline server is unreachable',
    unreachableDetail: 'Check that the throughline command is still running, then try again.',
    unreadableProject: 'Unreadable project',
    serverError: 'The server ran into an error',
    notFound: 'Resource not found',
    failed: 'Loading failed',
    http: (status: number) => `HTTP error ${status}`,
  },
  projectNames: {
    thisProject: 'this project',
    quoted: (name: string) => `“${name}”`,
    unnamedInList: (count: string, n: number) => (n === 1 ? 'an unnamed project' : `${count} unnamed projects`),
    unnamedLabel: 'An unnamed project',
  },
  signals: {
    kinds: {
      drift: 'Drift',
      longBlockage: 'Long blockage',
      stagnantReady: 'Stale ready',
      unusualWip: 'Unusual WIP',
      stalledFlow: 'Stalled flow',
      risingStock: 'Rising inventory',
      waitingValidation: 'Waiting validation',
      sendBackLoop: 'Send-back loop',
    },
    scopes: { type: 'of deliveries of the same type', project: 'of the project’s deliveries' },
    drift: (cycleTime: string, reference: string, scope: string) =>
      `${cycleTime} of Cycle Time so far, above ${reference}, the P85 ${scope}`,
    longBlockage: (duration: string) => `blocked while in progress for ${duration}`,
    stagnantReady: (age: string) => `Ready for ${age}`,
    unusualWip: (wip: string, threshold: string, n: number) =>
      `${wip} ${n === 1 ? 'ticket' : 'tickets'} in progress, above ${threshold}, the P85 of daily WIP over the last 90 days`,
    stalledFlow: (ready: string, duration: string) => `${ready} Ready tickets, and no Transition for ${duration}`,
    risingStock: (stock: readonly string[]) =>
      `Inventory up from ${stock[0]} to ${stock.at(-1)} tickets in ${stock.length - 1} weeks (${stock.join(' → ')}), rising every week`,
    waitingValidation: (duration: string) => `Awaiting validation for ${duration}`,
    waitingSinceQuestion: (duration: string, validation: string) => `Awaiting you for ${duration}, ${validation} of it awaiting validation`,
    sendBackLoop: (count: string) => `${count} Send-backs to development, still not closed`,
    // Le terme anglais du glossaire, « Saturated human gate », dit le mot de l'outil (`noUnderlyingTool.test.ts`, ADR 0010) : l'interface anglaise dit le dépassement de la capacité.
    saturatedGate: 'Decision capacity exceeded',
    saturatedGateSentence: (observed: string, capacity: string, atLeast: boolean) =>
      `${atLeast ? 'at least ' : ''}${observed} tickets awaiting validation, above a decision capacity of ${capacity}`,
  },
  badges: {
    priority: (label: string) => `Priority: ${label}`,
    abandon: 'Dropped',
    abandonTitle: (reason: string) => `Dropped: ${reason}`,
    abandonSpoken: (reason: string) => `: ${reason}`,
    duplicateOf: (id: string) => `duplicate of ${id}`,
    supersededBy: (id: string) => `superseded by ${id}`,
    decline: 'Decline',
    declineTitle: 'Decline: decided not to do it',
    declineSpoken: ': decided not to do it',
  },
  palette: {
    title: 'Command palette',
    description: 'Search for a project, an epic or a ticket, or run a command. Arrow keys to choose, Enter to open.',
    searchState: 'Search status',
    resultCountLabel: 'Result count',
    verbs: {
      goTo: 'Go to',
      switchProject: 'Switch project',
      openEpic: 'Open epic',
      openIssue: 'Open ticket',
      widen: 'Widen the search',
      retry: 'Retry',
      run: 'Run',
      open: 'Open',
    },
    placeholder: 'Search for a ticket, an epic, a project or a command',
    placeholderProjects: 'Switch project',
    loadingTickets: 'Loading tickets…',
    ticketsUnavailable: (projects: string) => `Tickets unavailable: ${projects}.`,
    noResults: (search: string) => `No results for “${search}”.`,
    nothingYet: 'Nothing to show yet.',
    projectsFailed: 'Could not load projects: the server is not responding.',
    widenHeading: 'Widen',
    widen: (search: string) => `Search for “${search}” in all projects`,
    navigate: 'navigate',
    close: 'close',
    results: (count: string, n: number) => (n === 1 ? `${count} result` : `${count} results`),
    more: (count: string, n: number) =>
      n === 1 ? `${count} more match: refine your search.` : `${count} more matches: refine your search.`,
    headings: {
      switchProject: 'Switch project',
      navigation: 'Navigation',
      projects: 'Projects',
      epics: 'Epics',
      issues: 'Tickets',
      recentIssues: 'Recent tickets',
      actions: 'Actions',
    },
    currentProject: 'Current project',
    active: 'Active',
    allProjects: 'All projects',
    homeKeywords: ['home', 'today', 'brief', 'last visit', 'news', 'all projects'],
    overviewKeywords: ['all projects', 'analytics'],
    metricsKeywords: ['metrics'],
    shortcutsKeywords: ['help', 'keys', 'keyboard'],
  },
  pages: {
    loadingTitle: 'Loading…',
    comingSoon: 'Coming soon',
  },
  overview: {
    title: 'Overview',
    description: 'All projects · Workflow and decisions',
    projects: 'Tracked projects',
    none: 'No projects found',
    scanBefore: 'Throughline scans ',
    scanAfter: ' for projects stored in Dolt.',
    configBefore: 'To scan other folders, list them under the ',
    configBetween: ' key of ',
    configAfter: ', then run the command again.',
    loadFailed: 'Could not load projects',
    loading: 'Loading projects',
    ignored: (count: string, n: number) => (n === 1 ? `${count} ignored folder` : `${count} ignored folders`),
    modes: { embedded: 'Embedded Dolt', server: 'Dolt server' },
  },
  signalsPage: {
    globalDescription: 'What awaits your decision, then what happened since your last visit and what deserves a look, across all projects.',
    projectDescription: (project: string) => `What awaits your decision, then what deserves a look right now, in ${project}.`,
    loadFailed: 'Could not read signals',
    loading: 'Loading signals',
    nothingTitle: 'Nothing to watch',
    noSignalsTitle: (other: boolean, scope: 'all' | 'read' | 'project') =>
      `${other ? 'No other signals' : 'No signals'}${scope === 'read' ? ' in the projects read' : scope === 'project' ? ' in this project' : ''}`,
    nothing: 'No drift, long blockage, stale ready ticket, unusual WIP, stalled flow, rising inventory or send-back loop right now.',
    unavailableTitle: 'Signals unavailable',
    unavailable: 'No project could be read in full: nothing tells what deserves a look.',
    unavailableHere: 'This project could not be read in full: nothing tells what deserves a look in it.',
    separator: ': ',
  },
  humanGates: {
    title: 'Blocking questions',
    more: (count, n) => n === 1 ? 'One more question' : `${count} more questions`,
    count: (count: string, n: number) => (n === 1 ? `${count} Barrier` : `${count} Barriers`),
    description: 'Barriers that await the user, oldest first: the tickets they hold stay blocked until they are lifted.',
    noReason: 'No reason given',
    holds: 'holds',
    epic: 'Epic',
    holdsNothing: 'holds no open ticket',
    placed: (age: string, dated: boolean) => (dated ? `placed on ${age}` : `placed ${age}`),
    link: 'Barrier',
  },
  decisionQuestion: {
    missing: 'Question not provided',
    invalid: 'Unreadable request',
    structured: 'Structured request',
    barrier: 'Human Barrier reason',
    options: (count, n) => n === 1 ? '1 option' : `${count} options`,
    recommended: 'Recommended option',
  },
  brief: {
    greeting: (hour) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'),
    computedToday: (time) => `computed at ${time}`,
    computedEarlier: (instant) => `computed on ${instant}`,
    none: 'No ticket awaits your validation.',
    unknownTracking: 'No validations are pending. We couldn’t verify whether every project tracks validations.',
    untracked: 'No project uses the “Awaiting validation” status.',
    summary: (count, n, partial, late, allLate, latePartial, capacity) => {
      const waiting = n === 1 ? (allLate ? 'ticket has awaited' : 'ticket awaits') : 'tickets await';
      const overdue = allLate
        ? n === 1 ? ' for over 24 hours' : ', all for over 24 hours'
        : late ? `, ${latePartial ? 'at least ' : ''}${late} of them for over 24 hours` : '';
      return `${partial ? 'At least ' : ''}${count} ${waiting} your validation${overdue}, with a decision capacity of ${capacity}.`;
    },
    title: 'Yours to decide',
    requests: (count, n, partial) => `${partial ? 'At least ' : ''}${count} ${n === 1 ? 'request' : 'requests'}`,
    overdueSuffix: ', over 24 hours',
    more: (count, n) => n === 1 ? 'One more request' : `${count} more requests`,
    attention: {
      title: 'Your attention',
      source: 'Decision queue',
      question: 'What share of the queue has waited over 24 hours?',
      count: (late, total, n) => `${late} ${n === 1 ? 'request' : 'requests'} out of ${total}`,
      oldest: (duration) => `The oldest has been waiting for ${duration}.`,
      scope: 'Only requests with details are included.',
      explore: 'Explore analytics',
    },
    evidence: 'Evidence',
    writtenIntent: { present: 'Written intent present', absent: 'Written intent absent', unknown: 'Written intent unknown' },
    open: 'Open ticket',
    actions: {
      apply: 'To implement',
      effect: 'Effect to measure',
      plan: 'Effect of the plan',
      target: 'Initial Target outcome',
      count: (count, partial) => partial ? `At least ${count}` : count,
      morePlans: 'Show other plans',
      moreEffects: 'Show other effects',
      declared: 'Reported plan decision',
      both: 'Verified and reported changes',
      ago: (duration) => `${duration} ago`,
      invalid: 'Check the assessment',
      pending: 'Plan partly implemented',
      projectsMissing: 'Some projects could not be read. Actions may be missing.',
      partial: 'Some learning records are incomplete or could not be verified. Actions may be missing.',
      title: 'Morning brief',
      back: 'Back to the brief',
    },
  },
  decisionQueue: {
    title: 'Decision queue',
    help:
      'Tickets awaiting validation, oldest first, each with its wait and its evidence. Review rounds, send-backs and passage through In integration are those of the current attempt: since the last reopen, or creation. Written intent is read at the first start. An observed passage through In integration proves neither a passing test nor a green CI. The wait is the continuous time since the move to Awaiting validation, blockages included: the human wait of the metrics leaves them out. When a human Barrier had already asked the question at that move, the wait starts from the question.',
    allProjects: 'All projects',
    load: (observed: string, _n: number, capacity: string) => `${observed} awaiting validation, capacity ${capacity}`,
    loadAtLeast: (observed: string, _n: number, capacity: string) => `At least ${observed} awaiting validation, capacity ${capacity}`,
    noneRead: (capacity: string) => `None awaiting validation in the projects read, capacity ${capacity}`,
    undetailed: (count: string, n: number) =>
      n === 1 ? 'One counted request is not listed: its project could not be read in full.' : `${count} counted requests are not listed: their project could not be read in full.`,
    unreadHere: 'This project could not be read in full.',
    states: { under: 'Under capacity', at: 'At capacity', over: 'Decision capacity exceeded', unknown: 'State unknown' },
    unreadable: (count: string, n: number) => (n === 1 ? 'One project could not be read.' : `${count} projects could not be read.`),
    local: (count: string, n: number) => (n === 0 ? 'None awaiting validation in this project' : `${count} awaiting validation in this project`),
    computedAt: (instant: string) => `Computed ${instant}`,
    refresh: 'Refresh',
    stale: 'Showing the last available results: the refresh failed.',
    unavailable: 'Decision queue unavailable: no project could be read.',
    list: 'Requests, oldest first',
    waiting: (duration: string) => `Awaiting validation for ${duration}`,
    overdue: 'Awaiting validation for over 24 hours',
    waitingSinceQuestion: (duration: string) => `Awaiting you for ${duration}`,
    overdueSinceQuestion: 'Awaiting you for over 24 hours',
    asked: (instant: string) => `Question asked on ${instant}`,
    validationSince: (day: string) => `awaiting validation since ${day}`,
    questionLink: 'Barrier',
    writtenIntent: { present: 'Written intent', absent: 'No written intent', unknown: 'Written intent unknown' },
    rounds: (count: string, n: number) => (n === 0 ? 'No review round' : n === 1 ? `${count} review round` : `${count} review rounds`),
    sendBacks: (parts: readonly string[]) => (parts.length === 0 ? 'No send-back' : `Send-backs: ${parts.join(', ')}`),
    sendBackOrigin: {
      review: (count: string) => `${count} from review`,
      integration: (count: string) => `${count} from integration`,
      validation: (count: string) => `${count} from validation`,
    },
    integration: { observed: 'In integration observed', notObserved: 'In integration not observed' },
    blocked: 'Blocked',
    otherSignals: 'Also: ',
  },
  sinceLastVisit: {
    title: 'Since your last visit',
    since: (instant: string) => `Since ${instant}, across all projects, bad news first.`,
    withoutLastVisit: 'The last 24 hours, across all projects, bad news first: no visit has been recorded in this browser yet.',
    kinds: {
      reopenings: 'Reopens',
      escapedBugs: 'Escaped bugs',
      deliveries: 'Deliveries',
      newBlockages: 'New blockages',
      arrivals: 'Arrivals',
    },
    spokenKind: (kind: string, count: string, n: number) => (n === 1 ? `${kind}: ${count} ticket` : `${kind}: ${count} tickets`),
    failedDeliveries: (ids: string, n: number) => (n === 1 ? `Failed delivery: ${ids}` : `Failed deliveries: ${ids}`),
    markSeen: 'Mark all seen',
    markSeenHint: (instant: string) => `Next time, only show what happened after ${instant}`,
    skippedByMarkSeen: (since: string, projects: string, n: number) =>
      n === 1
        ? `“Mark all seen” will leave out what happened since ${since} in this unreadable project: ${projects}.`
        : `“Mark all seen” will leave out what happened since ${since} in these unreadable projects: ${projects}.`,
    markedSeen: (instant: string) => `Visit recorded: everything up to ${instant} is seen.`,
    markedSeenSkipping: (instant: string, since: string, projects: string, n: number) =>
      n === 1
        ? `Visit recorded: everything up to ${instant} is seen. What happened since ${since} in this unreadable project will not be shown: ${projects}.`
        : `Visit recorded: everything up to ${instant} is seen. What happened since ${since} in these unreadable projects will not be shown: ${projects}.`,
    lastVisit: 'Last visit',
    loading: 'Loading what happened since your last visit',
    loadFailed: 'Could not read what happened since your last visit',
  },
  notFound: {
    title: 'Page not found',
    notice: 'This address does not match any page',
    back: 'Go to the Overview',
    hintBefore: 'Project pages look like ',
    hintPath: '/p/identifier/kanban',
    hintAfter: '.',
  },
  routeError: {
    title: 'An error interrupted the display of this page',
    reload: 'Reload the Overview',
  },
  projectGate: {
    unavailable: 'Projects unavailable',
    loading: 'Loading project',
    notFound: 'Project not found',
    unknown: (id: string) => `No project has the identifier “${id}”`,
    back: 'See tracked projects',
    unknownHint: 'It may have been hidden in the configuration, or its folder may have moved.',
    unreadable: 'This project is unreadable',
    unreadableDetail: 'The server could not read its database.',
  },
};

export const shell: Zone<typeof fr> = { fr, en };
