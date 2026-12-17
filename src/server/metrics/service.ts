import { briefOf } from '../../domain/brief';
import { type PeriodSpec, resolvePeriod } from '../../domain/calendar';
import { computeCycleTimeBreakdown } from '../../domain/cycleTimeBreakdown';
import { awaitingValidationCount, awaitingValidationCountOf, type DecisionQuestion, type DecisionRequest, decisionLoadState, decisionQuestionsOf, decisionQueueOf, DEFAULT_DECISION_CAPACITY, hasDecisionQueue } from '../../domain/decisionQueue';
import { computeDecisions } from '../../domain/decisions';
import { computeHealth } from '../../domain/health';
import { compareHumanGates, humanGatesOf } from '../../domain/humanGates';
import { longTrendOf } from '../../domain/longTrend';
import { analyzeProject, computeMetrics, type MetricsInput, type ProjectAnalysis } from '../../domain/metrics';
import { type Signal, signalsOf, type ValidationWait } from '../../domain/signals';
import { computeReview } from '../../domain/review';
import { lastVisitWindow, type SinceGroup, sinceLastVisit } from '../../domain/sinceLastVisit';
import { NO_DECLARED_STATUSES } from '../../domain/statuses';
import type {
  ApiSignal,
  DecisionQueue,
  DecisionQueueGate,
  DecisionQueueItem,
  HumanGate,
  MetricsResponse,
  MetricsUnreadableProject,
  Project,
  SignalsResponse,
  SinceLastVisitGroup,
  SinceLastVisitResponse,
} from '../../shared/api';
import type { ProjectReasonDetail } from '../../shared/errors';
import { projectReason } from '../../shared/project-reasons';
import { isAbortError, ReadAborted } from '../abort';
import type { ProjectHistory } from '../dolt/history';
import { ANALYSIS_GRACE_MS, Flight } from '../flight';
import { createHeadReader } from '../projects/head-reader';
import { ProjectNotFoundError, type ProjectService, ProjectUnreadableError, type ReadOptions } from '../projects/service';
import { resolveMetricsTimeZone } from './time-zone';

export interface MetricsQuery {
  /** Identifiants des Projets à mesurer ; vide pour la Vue globale (tous les Projets lisibles). */
  projects: string[];
  period: PeriodSpec;
  /**
   * Le fuseau IANA qui découpe les jours de cette requête : celui du navigateur qui la pose (bdesk-38k.48), pour que « aujourd'hui » soit le
   * même jour pour la page et pour le serveur. Absent, celui du service (`MetricsServiceOptions.timeZone`) : la requête n'en demandait pas, ou
   * demandait un fuseau que ce serveur ne connaît pas (`parseMetricsQuery` l'écarte), et la réponse nomme celui qui a servi et dit qu'elle n'a pas honoré
   * le fuseau demandé (`MetricsResponse.timeZoneHonoured`, bdesk-38k.71). Sous le nom que le moteur lui donne (`canonicalTimeZone`), que `Intl` connaît :
   * le domaine lève une `RangeError` sur un autre.
   */
  timeZone?: string;
}

export interface MetricsService {
  /**
   * Les métriques des Projets demandés. Un Projet que la liste des Projets ne connaît pas lève `ProjectNotFoundError`,
   * une période invalide `InvalidPeriodError` ; un Projet illisible, ou qui disparaît entre la liste et sa lecture, est
   * listé dans la réponse sans faire échouer le reste. Un demandeur qui part (`options.signal`) est libéré aussitôt par une
   * `ReadAborted` ; les lectures qu'il attendait ne sont abandonnées que si personne d'autre ne les attend : celles du HEAD et des tickets
   * aussitôt, celle de l'historique après le délai de grâce (un processus déjà lancé va au bout, son résultat est jeté).
   */
  compute(query: MetricsQuery, options?: ReadOptions): Promise<MetricsResponse>;
  /**
   * Les Signaux des Projets demandés à l'instant présent, tirés de la même analyse que les métriques (même cache, par HEAD), et leurs Barrières humaines
   * ouvertes (« Questions bloquantes »), tirées des tickets que cette analyse lit. Mêmes règles que `compute` pour un Projet inconnu (`ProjectNotFoundError`),
   * illisible ou disparu (listé dans la réponse) et pour un demandeur qui part.
   *
   * Avec `decisionQueue`, la File de décisions (bdesk-3e9.6, ADR 0011) : les demandes des Projets demandés, tirées de leur analyse sans autre lecture, et le
   * compte de tous les Projets suivis contre la Capacité de décision. Chaque Projet s'y compte par la même règle, quelle que soit la page : son analyse au HEAD
   * courant quand elle est là (lue par la requête, ou en cache), sinon un résumé léger de son état courant (ses tickets au Dernier commit, gardés par HEAD),
   * jamais son historique. Un Projet dont ni l'un ni l'autre ne se lit rend le compte incomplet (« au moins »), pas la réponse en échec.
   */
  signals(query: SignalsQuery, options?: ReadOptions): Promise<SignalsResponse>;
  /**
   * Ce qui s'est passé dans tous les Projets lisibles depuis la Dernière visite (24 heures sans elle), jusqu'à l'instant présent, tiré de la même analyse
   * que les métriques et les Signaux (même cache, par HEAD). Un Projet illisible ou disparu est listé dans la réponse ; un demandeur qui part, comme `compute`.
   */
  sinceLastVisit(query: SinceLastVisitQuery, options?: ReadOptions): Promise<SinceLastVisitResponse>;
}

export interface SinceLastVisitQuery {
  /** La Dernière visite (ms epoch) ; absente, le service remonte 24 heures. */
  since?: number;
}

export interface SignalsQuery {
  /** Identifiants des Projets ; vide pour la Vue globale. */
  projects: string[];
  /** Le fuseau de l'Âge calendaire des Prêts, comme `MetricsQuery.timeZone`. */
  timeZone?: string;
  /** Rendre aussi la File de décisions (`include=decisionQueue`) ; sans lui, la réponse et son coût sont ceux d'avant. */
  decisionQueue?: boolean;
  /** Avec la file de l’accueil, les suites des Épisodes d’apprentissage de tous les Projets. */
  brief?: boolean;
}

export interface MetricsServiceOptions {
  /** L'heure, pour les tests (défaut : l'horloge du système). */
  now?: () => Date;
  /**
   * Fuseau IANA qui découpe les jours des requêtes qui n'en demandent pas (`MetricsQuery.timeZone` : la page envoie celui du navigateur) ;
   * défaut : le fuseau local du serveur. Un nom que `Intl` ne reconnaît pas (le moteur rend `Etc/Unknown` pour un TZ vide, et rien pour un
   * TZ qu'il ne sait pas nommer) ne fait jamais échouer une requête : le service le remplace dès sa création par le fuseau du système, à
   * défaut par UTC, et le dit à `warn` (voir `resolveMetricsTimeZone`).
   */
  timeZone?: string;
  /** Où lire le fuseau du système quand `timeZone` n'est pas reconnu (défaut : ce que désigne `/etc/localtime`, lien ou chaîne de liens). */
  systemTimeZone?: () => string | undefined;
  /** Où le service dit, une seule fois et à sa création, qu'il a dû remplacer le fuseau (défaut : nulle part). */
  warn?: (message: string) => void;
  /**
   * Délai de grâce de la lecture de l'historique d'un Projet (défaut : `ANALYSIS_GRACE_MS`) : quand son dernier demandeur part, elle
   * n'est abandonnée que si personne ne la redemande dans ce délai. La lecture des tickets, elle, n'en a pas : elle quitte la file aussitôt.
   */
  graceMs?: number;
  /** La Capacité de décision (`decisionCapacity` de la configuration ; défaut : `DEFAULT_DECISION_CAPACITY`, 5). */
  decisionCapacity?: number;
}

/**
 * L'analyse d'un Projet à un HEAD, et ses Barrières humaines ouvertes (`humanGatesOf`), tirées des tickets qu'elle lit : « Questions bloquantes » ne coûte ainsi aucune
 * lecture de plus, et se garde avec l'analyse, par HEAD, puisqu'elle ne dépend que de l'état du Dernier commit.
 */
interface Analyzed {
  analysis: ProjectAnalysis;
  humanGates: HumanGate[];
  questions: ReadonlyMap<string, DecisionQuestion>;
  /** Seule la présence de la clé est gardée par HEAD. Les suites du Brief vieillissent même sans nouveau commit. */
  hasLearning: boolean;
}

/**
 * Calcul à la demande, avec cache : l'analyse d'un Projet (historique, Livraisons, Bugs d'origine, Blocage) est lourde
 * et ne dépend que de son historique, donc d'un commit Dolt à l'autre. Clé : Projet + hash du HEAD Dolt, relu à chaque
 * requête (une seule requête légère par Projet). L'agrégation sur la période, elle, se refait à chaque fois : bon
 * marché, et elle dépend de l'heure (jour en cours, WIP actuel, âge des tickets), que le cache ne doit pas figer.
 */
export function createMetricsService(
  projects: ProjectService,
  {
    now = () => new Date(),
    timeZone: requested = localTimeZone(),
    systemTimeZone,
    warn,
    graceMs = ANALYSIS_GRACE_MS,
    decisionCapacity = DEFAULT_DECISION_CAPACITY,
  }: MetricsServiceOptions = {},
): MetricsService {
  // Le fuseau se choisit ici, une fois : c'est le seul endroit où le nom d'un fuseau entre dans le calcul des jours, avec ce que le moteur
  // en dit (bdesk-38k.38). Tout ce qui suit, `compute` et la réponse, ne voit qu'un nom que `Intl` construit.
  const { timeZone, warning } = resolveMetricsTimeZone(requested, systemTimeZone);
  if (warning !== undefined) warn?.(warning);

  /**
   * Une analyse par Projet : celle du HEAD le plus récent vu. Elle sert aussi les requêtes simultanées, qui l'attendent ensemble :
   * elle est abandonnée dès que la dernière part (voir `Flight`), et une analyse abandonnée n'est pas gardée. `analyzed` : son résultat, une fois là ; le
   * compte de la File de décisions le lit sans attendre une analyse en cours, tant que le résumé du Projet se lit (`countOf`).
   */
  const cache = new Map<string, { head: string; analysis: Flight<Analyzed>; analyzed?: Analyzed }>();

  /**
   * La lecture de l'historique du Projet à son HEAD, que les analyses qui se succèdent se partagent. Elle seule a le délai de grâce :
   * lourde (voie `analysis`), elle est redemandée presque aussitôt par la requête qui suit un abandon. La lecture des tickets (voie
   * `normal`) appartient à l'analyse et part avec son dernier demandeur : retenue pendant le délai, elle serait lue pour personne
   * devant la fiche que l'utilisateur ouvre en quittant la Vue globale (bdesk-38k.33). Une lecture achevée pendant le délai, que
   * personne n'a recueillie, reste là pour la requête qui arrive ensuite ; celle qui échoue ou qu'on abandonne n'est pas gardée, ni
   * celle d'une analyse achevée (son résultat suffit).
   */
  const historyReads = new Map<string, { head: string; read: Flight<ProjectHistory> }>();

  function historyOf(projectId: string, head: string): Flight<ProjectHistory> {
    const known = historyReads.get(projectId);
    if (known?.head === head && !known.read.abandoned) return known.read;
    // `head` : le HEAD que la requête vient de lire, sous lequel l'historique se garde d'un lancement à l'autre (ADR 0022).
    const entry = { head, read: new Flight((flightSignal) => projects.histories(projectId, { signal: flightSignal, head }), { graceMs }) };
    historyReads.set(projectId, entry);
    entry.read.start();
    entry.read.done.catch(() => {
      if (historyReads.get(projectId) === entry) historyReads.delete(projectId); // un échec n'est pas un résultat, ni une lecture abandonnée
    });
    return entry.read;
  }

  async function analyze(projectId: string, head: string, signal: AbortSignal): Promise<Analyzed> {
    // Prise ici, dans l'instant où l'analyse est lancée (`Flight.start`) : le délai de grâce de la lecture ne peut pas expirer entre-temps.
    // Et l'analyse ne la retient pas : sa fonction de lancement, que le cache garde, ne cite que le Projet et le HEAD.
    const history = historyOf(projectId, head);
    const [issues, rows] = await Promise.all([projects.issues(projectId, { signal, withDecisions: true }), history.join(signal)]);
    if (historyReads.get(projectId)?.read === history) historyReads.delete(projectId); // l'historique est recueilli : seul le résultat de l'analyse reste en cache
    const current = new Map(issues.map((issue) => [issue.id, issue]));
    const analysis = analyzeProject(
      // Ce que l'historique ne dit pas vient du tableau, au Dernier commit : titre et priorité, le parent et l'Outcome visé d'où se tire la part des Epics
      // démarrées qui en ont un, et ce qu'attend une Barrière, d'où se tirent les maintiens par une Barrière humaine (`TrackedTicket.humanGateHolds`).
      rows.flatMap((row) => {
        const issue = current.get(row.id);
        if (!issue) return [];
        const { title, priority, parentId, targetOutcome, gate } = issue;
        return [{ ...row, title, priority, parentId, ...(targetOutcome === undefined ? {} : { targetOutcome }), ...(gate === undefined ? {} : { awaits: gate.awaits }) }];
      }),
      // Lus avec l'historique, dans le même état : les tickets du tableau (`issues`) ne donnent que ce qui est joint plus haut. Absents : le Projet n'en déclare aucun.
      rows.declaredStatuses ?? NO_DECLARED_STATUSES,
    );
    const hasLearning = issues.some((issue) => issue.type === 'epic' && issue.hasLearning);
    const questions = decisionQuestionsOf(analysis, current, rows, issues.decisions);
    return { analysis, humanGates: humanGatesOf(projectId, issues), hasLearning, questions };
  }

  /**
   * HEAD du Projet, lu à chaque demande (c'est lui qui invalide le cache) mais jamais en parallèle : un processus dolt
   * par demande saturerait vite la file des lectures quand des requêtes arrivent ensemble (voir `createHeadReader`).
   */
  const readHead = createHeadReader(projects);

  /**
   * L'analyse du Projet à son HEAD actuel (`head`, que l'appelant vient de lire), avec ses Barrières humaines ouvertes : relue seulement si HEAD a changé depuis la
   * dernière. Le HEAD se lit avant toute autre lecture : le cache ne peut être qu'en retard sur la base, jamais en avance.
   */
  async function analysisOf(projectId: string, head: string, signal: AbortSignal | undefined): Promise<Analyzed> {
    const cached = cache.get(projectId);
    if (cached?.head === head && !cached.analysis.abandoned) return cached.analysis.join(signal);
    if (signal?.aborted) throw new ReadAborted(); // parti pendant la lecture du HEAD : inutile de lire l'historique pour personne
    const entry: { head: string; analysis: Flight<Analyzed>; analyzed?: Analyzed } = { head, analysis: new Flight((flightSignal) => analyze(projectId, head, flightSignal)) };
    cache.set(projectId, entry);
    entry.analysis.start();
    entry.analysis.done.then(
      (analyzed) => void (entry.analyzed = analyzed),
      () => {
        if (cache.get(projectId) === entry) cache.delete(projectId); // un échec n'est pas un résultat, ni une analyse abandonnée
      },
    );
    return entry.analysis.join(signal);
  }

  /**
   * Le résumé léger d'un Projet pour le compte tous Projets de la File de décisions : son nombre de tickets À valider, lu dans ses tickets au Dernier commit (la
   * lecture du tableau, un processus de la voie `normal`), jamais dans son historique (ADR 0011). Gardé par HEAD comme les analyses, et partagé par les requêtes
   * simultanées (`Flight`, sans délai de grâce : il part avec son dernier demandeur, comme la liste des tickets d'une analyse).
   */
  const summaries = new Map<string, { head: string; read: Flight<number> }>();

  function summaryOf(projectId: string, head: string, signal: AbortSignal | undefined): Promise<number> {
    const cached = summaries.get(projectId);
    if (cached?.head === head && !cached.read.abandoned) return cached.read.join(signal);
    if (signal?.aborted) return Promise.reject(new ReadAborted());
    const entry = { head, read: new Flight(async (flightSignal) => awaitingValidationCountOf(await projects.issues(projectId, { signal: flightSignal }))) };
    summaries.set(projectId, entry);
    entry.read.start();
    entry.read.done.catch(() => {
      if (summaries.get(projectId) === entry) summaries.delete(projectId); // un échec n'est pas un résultat, ni un résumé abandonné
    });
    return entry.read.join(signal);
  }

  /**
   * Le compte À valider d'un Projet que la requête n'a pas analysé (hors de la requête, ou dont l'analyse vient d'échouer), par la règle de tous les comptes
   * (ADR 0011) : celui de son analyse au HEAD courant quand elle est en cache, sinon celui de son résumé léger. Une analyse en cours n'est pas attendue tant que le
   * résumé se lit (elle lit l'historique, et le résumé, au même HEAD, donne le même compte) ; quand le résumé échoue, elle l'est, et son compte sert : c'est celui
   * que la requête qui l'a lancée rendra, et le compte d'un Projet ne manque pas ici quand il est là ailleurs. `null` quand rien ne se lit (illisible à la liste,
   * lecture qui échoue, Projet disparu entre la liste et sa lecture). `head` : le HEAD que la requête a déjà lu pour ce Projet (une lecture par requête), s'il y en a
   * un. Un demandeur qui part l'est aussitôt (`ReadAborted`).
   */
  async function countOf(project: Project, signal: AbortSignal | undefined, head?: string): Promise<number | null> {
    if (project.status !== 'ok') return null;
    try {
      const at = head ?? (await readHead(project.id, signal));
      const cached = cache.get(project.id);
      if (cached?.head === at && cached.analyzed) return awaitingValidationCount(cached.analyzed.analysis);
      try {
        return await summaryOf(project.id, at, signal);
      } catch (err) {
        const running = cache.get(project.id);
        if (!(err instanceof ProjectUnreadableError) || running?.head !== at || running.analysis.abandoned) throw err;
        return awaitingValidationCount((await running.analysis.join(signal)).analysis);
      }
    } catch (err) {
      if (err instanceof ProjectUnreadableError || err instanceof ProjectNotFoundError) return null;
      throw err;
    }
  }

  /**
   * Les analyses des Projets demandés (tous pour une liste vide), dans l'ordre de la liste des Projets, et ceux qu'on n'a pas pu lire. Un Projet que la
   * liste ne connaît pas lève `ProjectNotFoundError` ; un Projet illisible, ou qui disparaît entre la liste et sa lecture, est rangé dans `unreadable`.
   * `known` : la liste des Projets, quand l'appelant l'a déjà lue. `heads` : le HEAD lu pour chaque Projet demandé, même quand son analyse échoue ensuite (son
   * compte de la File de décisions se prend au même HEAD, sans le relire).
   */
  async function measure(ids: string[], signal: AbortSignal | undefined, known?: Project[]) {
    known ??= (await projects.list()).projects;
    for (const id of new Set([...cache.keys(), ...historyReads.keys(), ...summaries.keys()])) {
      if (!known.some((project) => project.id === id)) {
        cache.delete(id);
        historyReads.delete(id);
        summaries.delete(id);
      }
    }
    for (const id of ids) if (!known.some((project) => project.id === id)) throw new ProjectNotFoundError(id);
    const selected = ids.length === 0 ? known : known.filter((project) => ids.includes(project.id));
    const listed = known;

    const unreadable: MetricsUnreadableProject[] = [];
    const measured: Array<MetricsInput & Analyzed> = [];
    const heads = new Map<string, string>();
    await Promise.all(
      selected.map(async (project) => {
        if (project.status !== 'ok') return void unreadable.push(unreadableProject(project, project));
        try {
          const head = await readHead(project.id, signal);
          heads.set(project.id, head);
          measured.push({ id: project.id, name: project.name, ...(await analysisOf(project.id, head, signal)) });
        } catch (err) {
          // La liste le connaissait il y a un instant : s'il n'est plus là à la lecture, il a disparu entre-temps (dossier
          // supprimé, déplacé, masqué). Ce n'est pas un identifiant inconnu (404), mais un Projet qu'on ne peut plus lire.
          if (err instanceof ProjectNotFoundError) return void unreadable.push(unreadableProject(project, VANISHED));
          if (!(err instanceof ProjectUnreadableError)) throw err;
          unreadable.push(unreadableProject(project, err));
        }
      }),
    );
    // Les lectures aboutissent dans le désordre : on remet les Projets dans l'ordre de la liste.
    const byList = (a: { id: string }, b: { id: string }) => position(listed, a.id) - position(listed, b.id);
    measured.sort(byList);
    unreadable.sort(byList);
    return { measured, unreadable, heads };
  }

  /** Une lecture groupée par Projet, jamais par Epic. Son échec ne prive ni des Signaux ni des autres rappels. */
  async function learningOf(id: string, signal: AbortSignal | undefined) {
    if (signal?.aborted) throw new ReadAborted();
    try {
      const learning = await projects.projectLearning(id, { signal });
      return { id, learning };
    } catch (error) {
      if (isAbortError(error)) throw error;
      if (signal?.aborted) throw new ReadAborted();
      return { id, learning: null };
    }
  }

  return {
    async signals({ projects: ids, timeZone: asked, decisionQueue: withQueue = false, brief = false }, { signal } = {}) {
      if (signal?.aborted) throw new ReadAborted();
      const at = now();
      const zone = asked ?? timeZone;
      // La file compte tous les Projets suivis, chacun par la même règle, quelle que soit la page (ADR 0011) : son analyse, celle que la requête lit ou celle du
      // cache ; sinon son résumé léger. Ceux hors de la requête se comptent en même temps que l'analyse des Projets demandés ; sur l'accueil (aucun Projet
      // demandé : tous le sont), il n'y en a pas, et la file ne coûte aucune lecture de plus tant que les analyses aboutissent.
      const known = withQueue ? (await projects.list()).projects : undefined;
      // Un Projet inconnu est un 404 avant toute lecture, celles des autres Projets comprises.
      for (const id of ids) if (known && !known.some((project) => project.id === id)) throw new ProjectNotFoundError(id);
      const others = ids.length === 0 ? [] : (known?.filter((project) => !ids.includes(project.id)) ?? []);
      const [{ measured, unreadable, heads }, outside] = await Promise.all([measure(ids, signal, known), Promise.all(others.map((project) => countOf(project, signal)))]);
      const signals = signalsOf(measured, { now: at.getTime(), timeZone: zone });
      const response: SignalsResponse = {
        generatedAt: at.toISOString(),
        timeZone: zone,
        timeZoneHonoured: asked !== undefined,
        projects: measured.map(({ id, name }) => ({ id, name })),
        unreadable,
        signals: signals.map(toApiSignal),
        humanGates: measured.flatMap((project) => project.humanGates).sort(compareHumanGates),
      };
      if (!withQueue || !known) return response;
      // Un Projet demandé dont l'analyse a échoué se compte par son résumé, comme partout ailleurs, au HEAD que l'analyse a lu : ses demandes sont comptées sans
      // ligne (`undetailed`).
      const home = brief && ids.length === 0;
      const [unanalyzed, sources] = await Promise.all([
        Promise.all(known.filter((project) => unreadable.some(({ id }) => id === project.id)).map((project) => countOf(project, signal, heads.get(project.id)))),
        Promise.all(home ? measured.filter((project) => project.hasLearning).map(({ id }) => learningOf(id, signal)) : []),
      ]);
      if (signal?.aborted) throw new ReadAborted();
      const counts = [...measured.map((project) => awaitingValidationCount(project.analysis)), ...outside, ...unanalyzed];
      const read = counts.filter((count) => count !== null);
      const observed = read.reduce((total, count) => total + count, 0);
      const missing = counts.length - read.length;
      const decisionQueue: DecisionQueue = {
        items: decisionQueueOf(measured, signals, at.getTime()).map(toApiRequest),
        undetailed: unanalyzed.reduce<number>((total, count) => total + (count ?? 0), 0),
        eligible: measured.filter((project) => hasDecisionQueue(project.analysis)).map((project) => project.id),
        global: { observed, capacity: decisionCapacity, state: decisionLoadState(observed, decisionCapacity, missing === 0), counted: read.length, unreadable: missing },
      };
      if (home) {
        const missingSources = unreadable.map(({ id }) => ({ id, learning: null }));
        response.brief = briefOf([...sources, ...missingSources], at.getTime());
      }
      return { ...response, decisionQueue };
    },
    async sinceLastVisit({ since }, { signal } = {}) {
      if (signal?.aborted) throw new ReadAborted();
      // L'instant des données est pris avant de lire les HEAD : un commit postérieur porte une date d'après lui (hors de la fenêtre, qui l'exclut) et sera
      // compté dans la suivante, qui commencera là quand l'utilisateur dira avoir tout vu. Pour la même raison, cette requête ne rejoint pas une lecture du HEAD
      // lancée avant elle (celle des Signaux, que l'accueil demande en même temps) : `createHeadReader` en lance une après son arrivée. Seul le HEAD est relu,
      // une lecture légère ; l'analyse, elle, est partagée par HEAD.
      const window = lastVisitWindow(since, now().getTime());
      const { measured, unreadable } = await measure([], signal);
      return {
        since: new Date(window.start).toISOString(),
        asOf: new Date(window.end).toISOString(),
        projects: measured.map(({ id, name }) => ({ id, name })),
        unreadable,
        groups: sinceLastVisit(measured, window).map(toApiGroup),
      };
    },
    async compute({ projects: ids, period, timeZone: asked }, { signal } = {}) {
      if (signal?.aborted) throw new ReadAborted();
      const at = now();
      // Les jours se comptent dans le fuseau de la requête, puis dans celui du service : l'analyse d'un Projet, elle, n'en dépend pas (ce sont des
      // instants), et un fuseau de plus ne coûte ni une lecture ni une entrée du cache.
      const zone = asked ?? timeZone;
      resolvePeriod(period, at.getTime(), zone); // une période invalide échoue avant de lancer le moindre processus dolt

      const { measured, unreadable } = await measure(ids, signal);

      return {
        generatedAt: at.toISOString(),
        timeZone: zone,
        // Honoré : la requête demandait un fuseau, `parseMetricsQuery` ne l'a gardé que s'il est reconnu, et c'est lui qui a servi. Le serveur sait ce qu'il a fait de la demande ; la page
        // n'a pas à le deviner en comparant le nom qu'elle a envoyé à celui de la réponse (bdesk-38k.71).
        timeZoneHonoured: asked !== undefined,
        projects: measured.map(({ id, name }) => ({ id, name })),
        unreadable,
        ...computeMetrics(measured, { period, now: at, timeZone: zone }),
        health: computeHealth(measured, { period, now: at, timeZone: zone }),
        review: computeReview(measured, { period, now: at, timeZone: zone }),
        cycleTimeBreakdown: computeCycleTimeBreakdown(measured, { period, now: at, timeZone: zone }),
        longTrend: longTrendOf(measured, { now: at, timeZone: zone }),
        decisions: computeDecisions(measured, { period, now: at, timeZone: zone }),
      };
    },
  };
}

const VANISHED = projectReason({ code: 'project-vanished', params: {} });

const position = (known: Project[], id: string) => known.findIndex((project) => project.id === id);

/** Un Projet qu'on n'a pas pu lire, avec sa raison et sa cause codée quand elle l'est ; « Projet illisible. » sans raison. */
const unreadableProject = (project: Project, { reason, reasonDetail }: { reason?: string; reasonDetail?: ProjectReasonDetail }): MetricsUnreadableProject => {
  if (reason === undefined) return { id: project.id, name: project.name, ...projectReason({ code: 'unreadable', params: {} }) };
  return reasonDetail === undefined ? { id: project.id, name: project.name, reason } : { id: project.id, name: project.name, reason, reasonDetail };
};

/** Le fuseau local d'après le moteur. Typé `string`, il vaut `undefined` quand le moteur ne sait pas le nommer : d'où le type ici. */
const localTimeZone = (): string | undefined => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Un Signal du domaine tel que l'API l'envoie : ses instants en ISO. */
function toApiSignal(signal: Signal): ApiSignal {
  switch (signal.kind) {
    case 'longBlockage':
    case 'stagnantReady':
    case 'stalledFlow':
    case 'risingStock':
      return { ...signal, since: new Date(signal.since).toISOString() };
    case 'waitingValidation': {
      const { gate, ...waiting } = signal;
      return { ...waiting, since: new Date(signal.since).toISOString(), ...toApiGate(gate) };
    }
    default:
      return signal;
  }
}

/** La Barrière d'où part une attente (`ValidationWait.gate`) telle que l'API l'envoie, ses instants en ISO ; rien quand l'attente part de l'entrée À valider. */
const toApiGate = (gate: ValidationWait['gate']): { gate?: DecisionQueueGate } =>
  gate === undefined
    ? {}
    : { gate: { id: gate.id, askedAt: new Date(gate.askedAt).toISOString(), validationSince: new Date(gate.validationSince).toISOString() } };

/** Une demande de la File de décisions telle que l'API l'envoie : ses instants en ISO. */
const toApiRequest = ({ gate, ...request }: DecisionRequest): DecisionQueueItem => ({ ...request, since: new Date(request.since).toISOString(), ...toApiGate(gate) });

/** Un genre du domaine tel que l'API l'envoie : les instants en ISO. */
function toApiGroup(group: SinceGroup): SinceLastVisitGroup {
  const dated = <T extends { at: number }>(ticket: T): Omit<T, 'at'> & { at: string } => ({ ...ticket, at: new Date(ticket.at).toISOString() });
  return group.kind === 'escapedBugs' ? { kind: group.kind, tickets: group.tickets.map(dated) } : { kind: group.kind, tickets: group.tickets.map(dated) };
}
