import type { BriefLearning } from '../../domain/brief';
import type { Issue, IssueDetail, IssuesResponse, LearningResponse, Project, ProjectLearningResponse, ProjectOutcomesResponse, ProjectsResponse } from '../../shared/api';
import type { ApiErrorDetail, ProjectReasonDetail } from '../../shared/errors';
import { projectOrigin } from '../../shared/project-origin';
import { projectReason } from '../../shared/project-reasons';
import { ReadAborted } from '../abort';
import type { Config } from '../config';
import { type DoltClient, type DoltDatabase, DoltNotFoundError, DoltQueryError, queryAll, withOptions } from '../dolt/client';
import { hasCommittedHistorySchema, type ProjectHistory, readHistory, UNCOMMITTED_HISTORY_SCHEMA_SQL } from '../dolt/history';
import { readLearning, readProjectLearning, readProjectOutcomes } from '../dolt/learning';
import { asText, HEAD_SQL, type IssueBase, readHead, readIssueBase, readIssueParts } from '../dolt/reader';
import { createCheckedDoltClient } from '../dolt/stored-sql';
import { type Discovery, type DiscoveredProject, discoverProjects, reasonOf } from './discovery';
import { databaseFingerprint } from './fingerprint';
import type { HistoryCache } from './history-cache';
import { buildIssueDetail, buildIssues } from './issues';

export class ProjectNotFoundError extends Error {
  constructor(readonly projectId: string) {
    super(`Projet inconnu : ${projectId}`);
    this.name = 'ProjectNotFoundError';
  }

  get detail(): Extract<ApiErrorDetail, { code: 'project-not-found' }> {
    return { code: 'project-not-found', params: { project: this.projectId } };
  }
}

export class IssueNotFoundError extends Error {
  constructor(
    readonly projectId: string,
    readonly issueId: string,
  ) {
    super(`Ticket inconnu dans ${projectId} : ${issueId}`);
    this.name = 'IssueNotFoundError';
  }

  get detail(): Extract<ApiErrorDetail, { code: 'issue-not-found' }> {
    return { code: 'issue-not-found', params: { project: this.projectId, issue: this.issueId } };
  }
}

/**
 * Le Projet existe mais sa base ne peut pas être lue ; `reason` dit pourquoi, en français, et `reasonDetail` le dit par sa cause codée (bdesk-ewr.8),
 * quand le serveur l'a codée.
 */
export class ProjectUnreadableError extends Error {
  constructor(
    readonly projectId: string,
    readonly reason: string,
    readonly reasonDetail?: ProjectReasonDetail,
  ) {
    super(`Projet illisible : ${projectId} (${reason})`);
    this.name = 'ProjectUnreadableError';
  }

  /** Le code et les paramètres du 503 : la raison française, et sa cause codée quand elle l'est. */
  get detail(): Extract<ApiErrorDetail, { code: 'project-unreadable' }> {
    const { reason, reasonDetail } = this;
    return { code: 'project-unreadable', params: reasonDetail === undefined ? { reason } : { reason, reasonDetail } };
  }
}

/** Comment une lecture d'un Projet est menée. */
export interface ReadOptions {
  /**
   * Abandon du demandeur (le client HTTP est parti, bdesk-38k.20) : la lecture rejette aussitôt par une `ReadAborted` (jamais
   * par un Projet illisible), ses lectures Dolt encore en file en sortent, et celles dont le processus est lancé vont au bout
   * (jamais tuées : ADR 0003), leur résultat est jeté si personne d'autre ne l'attend.
   */
  signal?: AbortSignal;
}

/** À côté des tickets, comme les statuts déclarés sur ProjectHistory. Seule l'analyse demande cette lecture. */
type ProjectIssues = Issue[] & Pick<IssueBase, 'decisions'>;
type IssueOptions = ReadOptions & { withDecisions?: boolean };

export interface ProjectService {
  /** Rescanne les racines et renvoie les Projets (lisibles ou non) et les dossiers ignorés. */
  list(): Promise<ProjectsResponse>;
  /**
   * Le kanban du Projet (`GET /api/projects/:projectId/issues`) : ses tickets, et les statuts personnalisés qu'il déclare, lus dans le même
   * processus et le même état de la base (`readIssueBase`).
   */
  board(projectId: string, options?: ReadOptions): Promise<IssuesResponse>;
  /** Les tickets du kanban, sans les statuts déclarés : ce que lisent les métriques et la Chronologie. Même lecture que `board`. */
  issues(projectId: string, options?: IssueOptions): Promise<ProjectIssues>;
  issue(projectId: string, issueId: string, options?: ReadOptions): Promise<IssueDetail>;
  /** Apprentissage du Projet pour le Bilan et le Brief, sur la voie des analyses (ADR 0013 et 0015). */
  projectLearning(projectId: string, options?: ReadOptions & { withOrigin?: boolean }): Promise<BriefLearning & ProjectLearningResponse>;
  /** Apprentissage d'une Epic, vérifications comprises (ADR 0012). */
  learning(projectId: string, issueId: string, options?: ReadOptions): Promise<LearningResponse['learning']>;
  /** Suivi des Outcomes visés du Projet, à la demande (ADR 0019). */
  outcomes(projectId: string, options?: ReadOptions): Promise<ProjectOutcomesResponse>;
  /**
   * Historique complet des tickets, pour `analyzeFlow`, avec les statuts que le Projet déclare, lus dans le même processus (`ProjectHistory`).
   *
   * `head` : le Dernier commit que l'appelant vient de lire (par `head`, plus bas), celui sous lequel il garde son analyse. Avec lui, et un cache de l'historique
   * (`ProjectServiceOptions.historyCache`, ADR 0022), l'historique gardé pour ce commit est rendu sans lancer un seul processus `dolt` ; sinon il
   * est lu, puis gardé pour le lancement suivant. Sans lui, il est toujours lu, et jamais gardé. Ce qui est rendu ne doit pas être modifié.
   */
  histories(projectId: string, options?: ReadOptions & { head?: string }): Promise<ProjectHistory>;
  /**
   * Hash du dernier commit Dolt du Projet : change à chaque commit, donc clé d'invalidation des calculs. Lecture de la voie `light`, qui ne fait pas la
   * queue derrière les autres (voir `QueryOptions.lane`) : quelques dizaines de millisecondes. Un demandeur qui part (`options.signal`) est libéré aussitôt
   * (`ReadAborted`) ; sa lecture quitte la file de la voie si elle n'est pas partie, et si elle l'est elle va au bout, sans être tuée (ADR 0003,
   * bdesk-38k.42). Sans signal (le sondage du direct), elle n'est jamais retirée.
   */
  head(projectId: string, options?: ReadOptions): Promise<string>;
}

export interface ProjectServiceOptions {
  /**
   * Le client Dolt (défaut : `createCheckedDoltClient`, qui refuse de lire une base dont une vue ou une colonne générée serait exécutée à la lecture : bdesk-38k.69). Un
   * client sans cette vérification ne protège pas des bases venues d'un remote partagé : seuls les essais lui en substituent un.
   */
  dolt?: DoltClient;
  /**
   * Délai minimal entre deux scans provoqués par un Projet inconnu ou illisible (défaut : 5 s), et plafond du délai qui suit un scan
   * qui échoue. Sans lui, chaque requête vers un identifiant qui n'existe pas relancerait un scan complet : un processus dolt par
   * Projet ; et, tant que les scans échouent, chaque requête, celle du sondage du HEAD comprise, en lancerait un autre (bdesk-38k.47).
   * Un scan qui échoue n'est relancé qu'après 500 ms, puis après le double à chaque échec consécutif (1 s, 2 s, 4 s…), au plus
   * `rescanIntervalMs` ; un scan réussi remet le délai à 500 ms. Pendant ce délai, ce qui attend un scan reçoit l'erreur du scan qui a
   * échoué. 0 : aucun délai.
   */
  rescanIntervalMs?: number;
  /**
   * Où garder l'historique des Projets d'un lancement à l'autre (ADR 0022). Absent (le défaut) : rien n'est gardé ni relu, chaque
   * `histories` lit Dolt. Seule la CLI en donne un (`cli.ts`) : un service construit ailleurs, un essai par exemple, n'écrit rien chez l'utilisateur.
   */
  historyCache?: HistoryCache;
}

/** Les rescans rapprochés partagent le même résultat : chacun lance un processus dolt par Projet. */
const LIST_MAX_AGE_MS = 2_000;
const LOOKUP_MAX_AGE_MS = 30_000;
const RESCAN_MIN_INTERVAL_MS = 5_000;
/**
 * Le délai qui suit le premier échec d'un scan, doublé à chaque échec consécutif jusqu'à `rescanIntervalMs` (bdesk-38k.47). Assez court pour
 * que la nouvelle tentative automatique du client (`shouldRetry`, une seconde après une 500) relance un scan et rattrape un échec passager ;
 * assez croissant pour qu'un échec durable ne coûte, passé le début, qu'un scan par `rescanIntervalMs`.
 */
const FIRST_RETRY_AFTER_FAILURE_MS = 500;

/**
 * Un scan des Projets. `at` : l'instant où il a fini, celui où il a commencé tant qu'il dure. Une fenêtre (`maxAgeMs`) se compte depuis la FIN d'un scan :
 * un scan plus long qu'elle serait sinon périmé à l'instant où il rend son résultat. `failed` : il a échoué ; on le garde, avec son erreur, jusqu'à ce que
 * `retryAfterMs` se soit écoulé depuis sa fin (bdesk-38k.47).
 */
interface Scan {
  at: number;
  settled: boolean;
  failed: boolean;
  /** Pour un scan qui a échoué : le délai, depuis sa fin, avant que le suivant soit permis (`failures` plus bas). */
  retryAfterMs: number;
  discovery: Promise<Discovery>;
}

export function createProjectService(
  config: Config,
  { dolt = createCheckedDoltClient(), rescanIntervalMs = RESCAN_MIN_INTERVAL_MS, historyCache }: ProjectServiceOptions = {},
): ProjectService {
  /** Le dernier scan lancé, achevé ou non, qu'il ait réussi ou échoué (voir `discover`). */
  let latest: Scan | undefined;
  /**
   * Le dernier scan achevé, même périmé ou remplacé par un scan en cours : de quoi servir un Projet connu pendant qu'un scan le revérifie, et de quoi
   * repartir : le scan suivant n'en relit que ce qui a changé (`previous`, bdesk-38k.43). Un scan qui échoue ne le remplace pas.
   */
  let known: Discovery | undefined;
  /** Le nombre de scans qui ont échoué à la suite, jusqu'au dernier scan réussi : il fait croître le délai de `Scan.retryAfterMs`. */
  let failures = 0;

  /**
   * Un scan achevé est dû quand il a plus de `maxAgeMs`, un scan qui a échoué quand son `retryAfterMs` s'est écoulé depuis sa fin, quel que soit
   * `maxAgeMs`. Un écart négatif (l'horloge murale a reculé : synchronisation, changement à la main) ne dit rien de l'âge du scan, et le garderait
   * jusqu'à ce que l'horloge rattrape l'instant où il a fini, son erreur comprise : le scan est dû, et celui qui le remplace se date de l'horloge d'à présent.
   */
  const isDue = (scan: Scan, maxAgeMs: number) => {
    if (!scan.settled) return false;
    const elapsed = Date.now() - scan.at;
    return elapsed < 0 || (scan.failed ? elapsed >= scan.retryAfterMs : elapsed > maxAgeMs);
  };

  /**
   * Le dernier scan s'il a moins de `maxAgeMs`, s'il est encore en cours (tous les appelants le partagent) ou s'il a échoué il y a moins de
   * son `retryAfterMs` : il rend alors son erreur, au lieu de relancer un scan à chaque demande tant que l'échec dure (bdesk-38k.47).
   */
  function discover(maxAgeMs: number): Promise<Discovery> {
    if (!latest || isDue(latest, maxAgeMs)) {
      // Un scan repart du dernier scan achevé : il ne relit que le préfixe des Projets nouveaux, illisibles ou dont la base a changé (bdesk-38k.43),
      // ce qui le ramène de l'ordre de 3 s à quelques dizaines de millisecondes pour 40 Projets (un processus dolt par Projet relu : 98 % du temps d'un scan).
      const scan: Scan = { at: Date.now(), settled: false, failed: false, retryAfterMs: 0, discovery: discoverProjects(config, { dolt, previous: known }) };
      latest = scan;
      scan.discovery.then(
        (discovery) => {
          scan.settled = true;
          scan.at = Date.now(); // relecture de bdesk-38k.43 : la demande faite aussitôt après un scan de plus de 2 s en lançait un autre
          failures = 0;
          known = discovery;
        },
        () => {
          scan.settled = true;
          scan.failed = true;
          scan.at = Date.now(); // le délai se compte depuis la fin du scan qui échoue : un scan lent qui échoue ne rouvre pas la porte aussitôt
          scan.retryAfterMs = Math.min(FIRST_RETRY_AFTER_FAILURE_MS * 2 ** failures, rescanIntervalMs); // 500 ms, 1 s, 2 s, 4 s… jusqu'à `rescanIntervalMs`
          failures++;
        },
      );
    }
    return latest.discovery;
  }

  /**
   * La base du Projet. Un Projet que le dernier scan achevé connaît et dit lisible est lu aussitôt, sans attendre aucun scan
   * (stale-while-revalidate, bdesk-38k.28) : ni celui qui tourne, que toute demande arrivée pendant ce temps attendait entier (de l'ordre
   * de 2 s pour 40 Projets), ni celui que son âge rend dû (`lookupMaxAgeMs`), qui part alors en arrière-plan. Si ce scan retire le Projet
   * (dossier supprimé, masqué), la lecture réussit tant que sa base existe, ou échoue en Projet illisible ; il devient inconnu (404)
   * quand le scan finit. L'échec d'un scan que personne n'attend ne concerne personne : le suivant réessaie, mais pas avant le délai de `discover`.
   *
   * Un Projet inconnu, ou illisible au dernier scan, attend le scan : c'est lui qui dit s'il a été ajouté ou réparé depuis. Il en lance
   * un s'il n'y en a pas, au plus une fois par `rescanIntervalMs` : le scan qui vient d'avoir lieu fait foi.
   */
  async function open(projectId: string, lookupMaxAgeMs = LOOKUP_MAX_AGE_MS) {
    const stale = known?.projects.find((p) => p.id === projectId);
    if (stale?.status === 'ok' && stale.databasePath) {
      void discover(lookupMaxAgeMs).catch(() => undefined);
      return { db: dolt.open(stale.databasePath), project: stale };
    }
    const find = async (maxAgeMs: number) => (await discover(maxAgeMs)).projects.find((p) => p.id === projectId);
    let project = await find(lookupMaxAgeMs);
    if (project?.status !== 'ok') project = await find(rescanIntervalMs);
    if (!project) throw new ProjectNotFoundError(projectId);
    if (project.status !== 'ok' || !project.databasePath) {
      const { reason, reasonDetail } = project.reason === undefined ? projectReason({ code: 'database-missing', params: {} }) : { ...project, reason: project.reason };
      throw new ProjectUnreadableError(projectId, reason, reasonDetail);
    }
    return { db: dolt.open(project.databasePath), project };
  }

  /**
   * Une base qui échoue à répondre rend le Projet illisible, avec le message de dolt pour raison. Un abandon (`signal`) n'est pas
   * une panne : il passe tel quel. `task` reçoit une base dont toutes les lectures portent le signal.
   */
  async function read<T>(
    projectId: string,
    task: (db: DoltDatabase, project: DiscoveredProject) => Promise<T>,
    { signal, lookupMaxAgeMs }: ReadOptions & { lookupMaxAgeMs?: number } = {},
  ): Promise<T> {
    if (signal?.aborted) throw new ReadAborted();
    const { db, project } = await open(projectId, lookupMaxAgeMs);
    if (signal?.aborted) throw new ReadAborted(); // parti pendant la recherche du Projet (un scan, qui ne s'interrompt pas)
    try {
      return await task(signal ? withOptions(db, { signal }) : db, project);
    } catch (err) {
      if (err instanceof DoltNotFoundError || err instanceof DoltQueryError) {
        const { reason, reasonDetail } = reasonOf(err);
        throw new ProjectUnreadableError(projectId, reason, reasonDetail);
      }
      throw err;
    }
  }

  const board = async (projectId: string, { signal, withDecisions }: IssueOptions = {}) => {
    const { summaries, dependencies, labels, declaredStatuses, decisions } = await read(projectId, (db) => readIssueBase(db, { withDecisions }), { signal });
    const issues: ProjectIssues = buildIssues(summaries, dependencies, labels);
    if (decisions) issues.decisions = decisions;
    return { issues, declaredStatuses };
  };

  return {
    async list() {
      const { projects, ignored } = await discover(LIST_MAX_AGE_MS);
      return { projects: projects.map(toPublic), ignored };
    },

    board,

    issues: async (projectId, options) => (await board(projectId, options)).issues,

    issue: (projectId, issueId, { signal } = {}) =>
      read(
        projectId,
        async (db) => {
          // Aucun ticket n'a d'octet nul dans son identifiant, et dolt ne pourrait pas recevoir la requête : inutile de l'envoyer.
          if (issueId.includes('\0')) throw new IssueNotFoundError(projectId, issueId);
          // Deux processus en parallèle : le ticket avec ses étiquettes et ses commentaires, et ce que tous les tickets du Projet
          // partagent (résumés et dépendances), que les fiches demandées ensemble lisent ensemble (voir `DoltDatabase`).
          const [{ record, labels, comments }, base] = await Promise.all([readIssueParts(db, issueId), readIssueBase(db)]);
          const { summaries, dependencies } = base;
          const all = buildIssues(summaries, dependencies, base.labels);
          const issue = record && all.find((i) => i.id === record.id);
          if (!record || !issue) throw new IssueNotFoundError(projectId, issueId);
          return buildIssueDetail(issue, record, dependencies, labels, comments, new Map(all.map((i) => [i.id, i])));
        },
        { signal },
      ),

    // Seul le Bilan associe des contributions aux faits. La base au chemin choisi par open peut avoir été remplacée
    // depuis le scan, ou même pendant la lecture. Une incertitude retire l'origine, jamais les faits (ADR 0017).
    projectLearning: (projectId, options) => read(projectId, async (db, project) => {
      const { prefixRead } = project;
      if (!options?.withOrigin || !prefixRead?.prefix) return readProjectLearning(db);
      const before = await databaseFingerprint(db.dir);
      if (!before) return readProjectLearning(db);
      const changed = before !== prefixRead.fingerprint;
      const { prefixAtHead, ...facts } = await readProjectLearning(db, Date.now(), changed);
      if (changed && prefixAtHead !== prefixRead.prefix) return facts;
      if (await databaseFingerprint(db.dir) !== before) return facts;
      return { ...facts, projectOrigin: projectOrigin(project) };
    }, options),

    outcomes: (projectId, options) => read(projectId, (db) => readProjectOutcomes(db), options),

    learning: (projectId, issueId, options) =>
      read(projectId, async (db) => {
        const learning = issueId.includes('\0') ? undefined : await readLearning(db, issueId);
        if (learning === undefined) throw new IssueNotFoundError(projectId, issueId);
        return learning;
      }, options),

    // L'historique est lu par la voie des analyses : il se partage entre toutes les requêtes du Projet (cache par HEAD) et ne doit
    // pas faire la queue derrière les fiches (voir `QueryOptions.lane`).
    histories: (projectId, { signal, head } = {}) =>
      read(
        projectId,
        async (db) => {
          // Gardé pour cette base à ce Dernier commit (ADR 0022) : aucun processus dolt. Rien n'est lu dans la base, donc rien de ce qu'elle porte n'est
          // exécuté ; rien n'y est vérifié non plus (le HEAD de l'appelant ne lit aucune table) : c'est la lecture suivante d'une table qui le sera.
          const kept = head === undefined ? undefined : await historyCache?.read(db.dir, head);
          if (signal?.aborted) throw new ReadAborted(); // parti pendant la lecture du fichier, qui ne s'interrompt pas
          if (kept) return kept;
          const analysis = withOptions(db, { lane: 'analysis' });
          if (!historyCache || head === undefined) return (await readHistory(analysis)).history;
          // L'historique se lit avec les colonnes du working set, que le Dernier commit ne dit pas (`UNCOMMITTED_HISTORY_SCHEMA_SQL`) : une lecture faite pendant
          // qu'elles ne sont pas les siennes ne se garde pas sous lui. Elles sont relevées avant la lecture, qui ne part qu'une fois ce relevé rendu, puis après elle
          // (`isStillAt`). Lancé en même temps qu'elle, le relevé pourrait attendre sa place pendant que la lecture part sans une colonne, et ne voir que le
          // schéma revenu : il la précède donc, au prix d'une lecture légère avant une lecture qui coûte des secondes. Il prend la voie de l'historique, dont il
          // est la première lecture : sur la voie `light`, les relevés de tous les Projets feraient la queue devant leurs historiques, avec les lectures du HEAD.
          // Un échec de ce relevé ne dit rien : rien ne sera gardé, et l'historique est lu quand même. Sauf pour un demandeur parti pendant qu'il durait, que
          // le relevé ait échoué par son départ ou par autre chose : l'abandon l'emporte, et l'historique n'est pas lu pour lui.
          const committedBefore = await analysis.query(UNCOMMITTED_HISTORY_SCHEMA_SQL).then(hasCommittedHistorySchema).catch(() => false);
          if (signal?.aborted) throw new ReadAborted();
          const { history, boundToReadTime, latestCommitAt } = await readHistory(analysis);
          const keepable = committedBefore && latestCommitAt && !boundToReadTime;
          if (keepable && (await isStillAt(db, head))) historyCache.write(db.dir, head, history, latestCommitAt);
          return history;
        },
        { signal },
      ),

    // Le sondage du direct (bdesk-38k.8) lit le HEAD de chaque Projet suivi toutes les quelques secondes : un Projet que le
    // dernier scan connaît et dit lisible n'est pas redécouvert à cause de l'âge du scan (ce serait un processus dolt par
    // Projet, tous les Projets lus pour sonder un seul). Un Projet inconnu ou illisible est cherché comme pour toute lecture.
    head: (projectId, { signal } = {}) => read(projectId, readHead, { signal, lookupMaxAgeMs: Number.POSITIVE_INFINITY }),
  };
}

/**
 * Le Dernier commit de la base est-il encore `head`, une fois l'historique lu ? L'historique se lit en plusieurs processus, chacun dans l'état de la
 * base à son départ : un commit arrivé depuis que l'appelant a lu `head` a pu entrer dans l'un et pas dans l'autre. En mémoire, l'erreur ne dure
 * pas (la demande suivante lit un autre HEAD et relit tout) ; gardé sur disque sous `head`, cet historique serait resservi tel quel le jour où la
 * base revient à ce commit (un `reset`, une sauvegarde restaurée). On ne garde donc que ce qui a été lu entre deux lectures du même HEAD : une
 * lecture légère de plus (voie `light`), après une lecture qui a coûté des secondes.
 *
 * Dans le même processus, le schéma que l'historique lit dans le working set : il doit être encore celui du Dernier commit, comme avant la
 * lecture (`UNCOMMITTED_HISTORY_SCHEMA_SQL`, `histories`). Un changement de schéma arrivé pendant la lecture n'a pas pu entrer dans une partie
 * de l'historique sans être vu ici ; seul un schéma changé puis remis tel quel entre les deux relevés leur échappe.
 *
 * Un échec de cette lecture ne dit rien : rien n'est gardé, et l'historique lu est rendu quand même. Seul un abandon du demandeur passe
 * (`ReadAborted`), comme partout.
 */
async function isStillAt(db: DoltDatabase, head: string): Promise<boolean> {
  try {
    const [heads = [], schema = []] = await queryAll(db, [HEAD_SQL, UNCOMMITTED_HISTORY_SCHEMA_SQL], { lane: 'light' });
    return asText(heads[0]?.head) === head && hasCommittedHistorySchema(schema);
  } catch (err) {
    if (err instanceof ReadAborted) throw err;
    return false;
  }
}

/** Le Projet tel que l'API l'expose : sans l'emplacement interne de la base. */
function toPublic(project: DiscoveredProject): Project {
  const { id, name, path, prefix, mode, status, reason, reasonDetail } = project;
  if (reason === undefined) return { id, name, path, prefix, mode, status };
  return reasonDetail === undefined ? { id, name, path, prefix, mode, status, reason } : { id, name, path, prefix, mode, status, reason, reasonDetail };
}
