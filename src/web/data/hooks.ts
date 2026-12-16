import { type Query, QueryClient, queryOptions, replaceEqualDeep, useQuery } from '@tanstack/react-query';
import { outcomeClosure, type Outcome, type OutcomeRow } from '../../domain/outcomes';
import { NO_DECLARED_STATUSES } from '../../domain/statuses';
import { ApiError, apiGet } from './client';
import { useLanguage, type Language } from '../i18n';
import { browserTimeZone } from '../lib/instant';
import { namedProjects } from './projectNames';
import type {
  ApiSignal,
  DeclaredStatuses,
  Issue,
  IssueChronologyResponse,
  IssueResponse,
  IssuesResponse,
  LearningResponse,
  ProjectLearningResponse,
  ProjectOutcomesResponse,
  NamedProjectsResponse,
  ProjectsResponse,
  SignalsResponse,
  SinceLastVisitResponse,
} from './types';

type SignalsInclude = 'decisionQueue' | 'decisionQueueAndBrief';

export const queryKeys = {
  projects: ['projects'] as const,
  issues: (projectId: string) => ['projects', projectId, 'issues'] as const,
  /** Rangé sous la liste des tickets du Projet : invalider la liste invalide aussi les fiches. */
  issue: (projectId: string, issueId: string) => ['projects', projectId, 'issues', issueId] as const,
  projectLearning: (projectId: string) => ['projects', projectId, 'issues', { learning: true }] as const,
  outcomes: (projectId: string) => ['projects', projectId, 'issues', { outcomes: true }] as const,
  /** Un nouveau commit peut changer la preuve d'application ou l'Epic elle-même. */
  learning: (projectId: string, issueId: string) => ['projects', projectId, 'issues', issueId, 'learning'] as const,
  /** Rangée sous la fiche : la relire avec la liste des tickets du Projet relit aussi la chronologie. */
  chronology: (projectId: string, issueId: string) => ['projects', projectId, 'issues', issueId, 'chronology'] as const,
  /**
   * Les Signaux d'un Projet, rangés sous la liste de ses tickets : un commit, qui relit la liste, les relit aussi (`refreshProject`). Le dernier élément
   * est un objet, que l'identifiant d'aucun ticket (`queryKeys.issue`) ne peut égaler. Ceux de la Vue globale (sans Projet) ont leur propre clé : comme
   * les métriques, ils ne sont pas relus en direct. Avec la File de décisions (`decisionQueue`), une autre clé : le kanban, qui ne la demande pas, garde la sienne.
   */
  signals: (projectId: string | undefined, timeZone: string, include?: SignalsInclude) =>
    projectId === undefined
      ? include
        ? (['signals', timeZone, include] as const)
        : (['signals', timeZone] as const)
      : (['projects', projectId, 'issues', { signals: true, timeZone, ...(include ? { decisionQueue: true } : {}) }] as const),
  /** « Depuis votre dernière visite », par Dernière visite (`null` : les dernières 24 heures). Tous Projets confondus : pas relu en direct, comme les métriques. */
  sinceLastVisit: (since: string | null) => ['since-last-visit', since] as const,
};

/**
 * Requête dont la page affiche elle-même un 404 (« Ticket introuvable ») : quand un rafraîchissement le reçoit, la page
 * le dit à la place des données périmées, et le bandeau « actualisation impossible » (`RefreshFailedBanner`) s'en abstient.
 */
export const HANDLES_NOT_FOUND = { handlesNotFound: true } as const;

export function projectsQuery() {
  return queryOptions({
    queryKey: queryKeys.projects,
    queryFn: ({ signal }) => apiGet<ProjectsResponse>('/api/projects', signal),
    staleTime: 30_000,
  });
}

/** Sans clé, seule une attente sans bilan sur une autre cible est possible. */
function needsLearning(row: Outcome) {
  return row.assessment.state !== 'pending' || row.unmatched.different > 0 || row.unmatched.unspecified > 0;
}

function agreesWithIssue(issue: Issue | undefined, learning: LearningResponse['learning']) {
  if (issue?.type !== 'epic' || !!issue.hasLearning !== !!learning) return false;
  // Un apprentissage lisible fournit outcome pour toute cible, même quand le bilan est en attente.
  if (!learning || (learning.invalid && !learning.episodes.length)) return true;
  const { outcome } = learning;
  if (!outcome) return issue.targetOutcome === undefined;
  return outcome.targetOutcome === issue.targetOutcome && outcome.closed === outcomeClosure(issue.status);
}

function agreesWithRow(row: OutcomeRow | undefined, learning: LearningResponse['learning']) {
  if (!learning) return !row || !needsLearning(row);
  // Une clé illisible ne fournit ni cible ni statut dans la réponse de la fiche.
  if (learning.invalid && !learning.episodes.length) return !row || row.assessment.state === 'partial';
  if (!row || !learning.outcome) return !row && !learning.outcome;
  const { targetOutcome, closed, unmatched, assessment } = row;
  return replaceEqualDeep(learning.outcome, { targetOutcome, closed, unmatched, assessment }) === learning.outcome;
}

/** Au retour, relire toute réponse contredite, sans corriger ses lignes à partir d’une autre lecture.
 * Une page ouverte conserve ses données et sa lecture en cours. Aucune requête ne part ici. */
function checkOutcomeCache(client: QueryClient, projectId: string, fresh: IssuesResponse | ProjectOutcomesResponse | (LearningResponse & { id: string })) {
  const cache = client.getQueryCache();
  function expire<T>(query: Query<T>) {
    if (query.getObserversCount() || query.state.fetchStatus !== 'idle') query.invalidate();
    else cache.remove(query);
  }
  const list = cache.find<IssuesResponse>({ queryKey: queryKeys.issues(projectId) });
  const report = cache.find<ProjectOutcomesResponse>({ queryKey: queryKeys.outcomes(projectId) });
  if ('learning' in fresh) {
    if (list?.state.data && !agreesWithIssue(list.state.data.issues.find((issue) => issue.id === fresh.id), fresh.learning)) expire(list);
    if (report?.state.data && !agreesWithRow(report.state.data.rows.find((row) => row.id === fresh.id), fresh.learning)) expire(report);
    return;
  }

  const details = cache.findAll({ queryKey: queryKeys.issues(projectId), predicate: (q) => q.queryKey[4] === 'learning' });
  const grouped = 'rows' in fresh;
  const rows = grouped ? fresh.rows : report?.state.data?.rows;
  if (!rows && !details.length) return;
  const issues = grouped ? list?.state.data?.issues : fresh.issues;
  const byId = new Map(rows?.map((row) => [row.id, row]));
  const epics = issues?.filter((issue) => issue.type === 'epic');
  if (epics && rows) {
    const targets = epics.filter((issue) => issue.targetOutcome);
    const conflict = targets.length !== rows.length || targets.some((issue) => {
      const row = byId.get(issue.id);
      return !row || row.title !== issue.title || row.targetOutcome !== issue.targetOutcome
        || row.closed !== outcomeClosure(issue.status) || (!issue.hasLearning && needsLearning(row));
    });
    if (conflict) {
      if (grouped && list) expire(list);
      if (!grouped && report) expire(report);
    }
  }
  for (const query of details) {
    const id = query.queryKey[3];
    const data = query.state.data as LearningResponse | undefined;
    if (!data || typeof id !== 'string') continue;
    if (grouped ? !agreesWithRow(byId.get(id), data.learning) : !agreesWithIssue(epics?.find((issue) => issue.id === id), data.learning)) expire(query);
  }
}

export function issuesQuery(projectId: string) {
  return queryOptions({
    queryKey: queryKeys.issues(projectId),
    queryFn: async ({ client, signal }) => {
      const response = await apiGet<IssuesResponse>(`/api/projects/${encodeURIComponent(projectId)}/issues`, signal);
      if (!signal.aborted) checkOutcomeCache(client, projectId, response);
      return response;
    },
    staleTime: 15_000,
  });
}

export function issueQuery(projectId: string, issueId: string) {
  return queryOptions({
    queryKey: queryKeys.issue(projectId, issueId),
    queryFn: ({ signal }) =>
      apiGet<IssueResponse>(
        `/api/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}`,
        signal,
      ),
    staleTime: 15_000,
    meta: HANDLES_NOT_FOUND,
  });
}

/** Un changement de semaine recalcule les récits, seul un changement de commit exige de relire leurs sources. */
export function useProjectLearning(projectId: string) {
  return useQuery({
    queryKey: queryKeys.projectLearning(projectId),
    queryFn: ({ signal }) => apiGet<ProjectLearningResponse>(`/api/projects/${encodeURIComponent(projectId)}/learning`, signal),
    staleTime: 15_000,
  });
}

/** Seul le suivi demande les bilans du Projet. Le direct les invalide avec les tickets. */
export function useOutcomes(projectId: string) {
  return useQuery({
    queryKey: queryKeys.outcomes(projectId),
    queryFn: async ({ client, signal }) => {
      const response = await apiGet<ProjectOutcomesResponse>(`/api/projects/${encodeURIComponent(projectId)}/outcomes`, signal);
      if (!signal.aborted) checkOutcomeCache(client, projectId, response);
      return response;
    },
    staleTime: 15_000,
  });
}

/** La page Epic demande son apprentissage si le tableau y a vu sa clé. */
export function useLearning(projectId: string, issueId: string, enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: queryKeys.learning(projectId, issueId),
    queryFn: async ({ client, signal }) => {
      const response = await apiGet<LearningResponse>(`/api/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}/learning`, signal);
      if (!signal.aborted) checkOutcomeCache(client, projectId, { id: issueId, ...response });
      return response;
    },
    staleTime: 15_000,
    select: (data) => data.learning,
  });
}

export function chronologyQuery(projectId: string, issueId: string) {
  return queryOptions({
    queryKey: queryKeys.chronology(projectId, issueId),
    queryFn: ({ signal }) =>
      apiGet<IssueChronologyResponse>(
        `/api/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}/chronology`,
        signal,
      ),
    staleTime: 15_000,
    meta: HANDLES_NOT_FOUND,
  });
}

/**
 * Les Signaux d'un Projet, ou de tous (Vue globale) sans `projectId`, comptés dans le fuseau `timeZone` (l'Âge calendaire des Prêts). `decisionQueue` : avec la
 * File de décisions (`include=decisionQueue`), que demandent les pages « À regarder » et le Rapport de rétrospective, et jamais le kanban : sur la page d'un
 * Projet, elle fait lire l'état courant des autres Projets. Seul l'accueil ajoute le Brief, avec sa propre clé de cache.
 */
export function signalsQuery(projectId: string | undefined, timeZone: string, { decisionQueue, brief }: { decisionQueue?: boolean; brief?: boolean } = {}) {
  const include = brief && projectId === undefined ? 'decisionQueueAndBrief' : decisionQueue ? 'decisionQueue' : undefined;
  const params = new URLSearchParams([
    ...(projectId === undefined ? [] : [['project', projectId]]),
    ['timeZone', timeZone],
    ...(include ? [['include', include]] : []),
  ]);
  return queryOptions({
    queryKey: queryKeys.signals(projectId, timeZone, include),
    queryFn: ({ signal }) => apiGet<SignalsResponse>(`/api/signals?${params.toString()}`, signal),
    staleTime: 15_000,
  });
}

/** Ce qui s'est passé dans tous les Projets depuis la Dernière visite `since` ; sans elle (`null`), le serveur remonte 24 heures. */
export function sinceLastVisitQuery(since: string | null) {
  const query = since === null ? '' : `?${new URLSearchParams([['since', since]]).toString()}`;
  return queryOptions({
    queryKey: queryKeys.sinceLastVisit(since),
    queryFn: ({ signal }) => apiGet<SinceLastVisitResponse>(`/api/since-last-visit${query}`, signal),
    staleTime: 15_000,
  });
}

/** « Depuis votre dernière visite », de la Dernière visite `since` (24 heures sans elle) à l'instant des données. */
export function useSinceLastVisit(since: string | null) {
  return useQuery(sinceLastVisitQuery(since));
}

/**
 * Projets suivis (lisibles ou non) et dossiers ignorés. Le nom d'un Projet dont le dossier n'a pas de nom qu'on voie y est « Sans titre » (`namedProjects`) : aucun écran n'a à le réécrire, et
 * le fil d'Ariane, la barre latérale, l'onglet et le titre de sa page disent la même chose. Le Projet porte alors `unnamed` (bdesk-38k.73) : « Sans titre » est un repli, dont la pastille, les phrases
 * (`projectInSentence`, `projectList`) et la couleur ne tirent rien.
 */
export function useProjects() {
  const { language } = useLanguage();
  // Un `select` par langue, créé une fois : TanStack Query ne relit les noms que quand la langue change.
  return useQuery({ ...projectsQuery(), select: NAMED_PROJECTS[language] });
}

const NAMED_PROJECTS: Record<Language, (response: ProjectsResponse) => NamedProjectsResponse> = {
  fr: (response) => namedProjects(response, 'fr'),
  en: (response) => namedProjects(response, 'en'),
};

/** Tickets d'un Projet. Inactif tant que `projectId` est absent. */
export function useIssues(projectId: string | undefined) {
  return useQuery({
    ...issuesQuery(projectId ?? ''),
    enabled: Boolean(projectId),
    select: (data) => data.issues,
  });
}

/**
 * Les statuts que déclare un Projet (ADR 0007), que le serveur rend avec ses tickets. Le tableau, la page Epic et les Signaux d'un ticket les passent à
 * la règle des colonnes (`columnFor`) et des statuts de travail (`isWork`), comme le CFD : un statut que le Projet déclare de catégorie `wip` y est en
 * cours. Ce hook ne lit rien lui-même (`enabled: false`) : il lit la réponse de `useIssues`, la même requête, que le tableau et la page Epic demandent,
 * et que le tableau tient sous le panneau d'un ticket (le panneau ne relit jamais la liste). Tant qu'elle manque, aucun : `NO_DECLARED_STATUSES`.
 */
export function useDeclaredStatuses(projectId: string | undefined): DeclaredStatuses {
  const declared = useQuery({ ...issuesQuery(projectId ?? ''), enabled: false, select: (data) => data.declaredStatuses });
  return declared.data ?? NO_DECLARED_STATUSES;
}

/** Détail d'un ticket (champs texte, étiquettes, dépendances, commentaires). Inactif tant que le Projet ou le ticket manque. */
export function useIssue(projectId: string | undefined, issueId: string | undefined) {
  return useQuery({
    ...issueQuery(projectId ?? '', issueId ?? ''),
    enabled: Boolean(projectId && issueId),
    select: (data) => data.issue,
  });
}

/**
 * Chronologie d'un ticket : ses Transitions, ses Blocages, Lead Time, Cycle Time et temps bloqué. Lire l'historique du
 * Projet est plus long que lire la fiche (secondes à froid) : une requête à part. Inactif tant que le Projet ou le ticket manque.
 */
export function useChronology(projectId: string | undefined, issueId: string | undefined) {
  return useQuery({
    ...chronologyQuery(projectId ?? '', issueId ?? ''),
    enabled: Boolean(projectId && issueId),
    select: (data) => data.chronology,
  });
}

/** Les Signaux d'un Projet, ou de la Vue globale sans `projectId`, dans le fuseau du navigateur, avec la File de décisions : ceux des pages « À regarder ». */
export function useSignals(projectId?: string, enabled = true) {
  return useQuery({ ...signalsQuery(projectId, browserTimeZone(), { decisionQueue: true, brief: projectId === undefined }), enabled });
}

/** Ce qu'un ticket a de Signaux : sa Dérive et son Blocage long, que sa carte et son Panneau montrent. */
export interface TicketSignals {
  drift?: Extract<ApiSignal, { kind: 'drift' }>;
  longBlockage?: Extract<ApiSignal, { kind: 'longBlockage' }>;
}

/**
 * Les Signaux des tickets d'un Projet, par ticket. Ils se tirent de l'historique du Projet, plus long à lire que ses tickets : une requête à part, que le
 * tableau n'attend pas. Tant qu'ils manquent ou qu'ils sont illisibles, aucune carte n'est marquée. Inactif tant que le Projet manque.
 */
export function useTicketSignals(projectId: string | undefined) {
  return useQuery({
    ...signalsQuery(projectId ?? '', browserTimeZone()),
    enabled: Boolean(projectId),
    select: (data) => {
      const byTicket = new Map<string, TicketSignals>();
      for (const signal of data.signals) {
        if (signal.kind !== 'drift' && signal.kind !== 'longBlockage') continue;
        const known = byTicket.get(signal.ticket.id) ?? {};
        byTicket.set(signal.ticket.id, signal.kind === 'drift' ? { ...known, drift: signal } : { ...known, longBlockage: signal });
      }
      return byTicket;
    },
  });
}

/**
 * Une seule nouvelle tentative, et seulement quand elle peut changer la réponse : une erreur réseau ou
 * serveur (500, 502…) passe parfois d'une seconde à l'autre ; une 4xx (la requête est à revoir) ou un 503
 * (Projet illisible, raison à l'appui) recevrait la même réponse, et ferait seulement attendre l'écran d'erreur.
 */
export function shouldRetry(failureCount: number, error: Error): boolean {
  if (failureCount >= 1) return false;
  if (error instanceof ApiError) return error.status !== 503 && !(error.status >= 400 && error.status < 500);
  return true;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: shouldRetry, refetchOnWindowFocus: true } },
  });
}
