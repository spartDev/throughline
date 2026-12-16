import { FolderSearch, SearchX } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ticketTitle } from '../data/helpers';
import { useDeclaredStatuses, useIssues } from '../data/hooks';
import { projectInSentence } from '../data/projectNames';
import type { Issue, Project } from '../data/types';
import { typeMeta } from '../design/issue-palette';
import { BackToEpics } from '../epics/BackToEpics';
import { EpicList, EpicSummary } from '../epics/EpicList';
import { EpicView } from '../epics/EpicView';
import { OutcomesLink } from '../epics/OutcomesLink';
import { OutcomesView } from '../epics/OutcomesView';
import { EPIC_PARAM } from '../epics/view';
import { useLanguage, useT } from '../i18n';
import { focusContainer, focusIsAdrift, revealOnReturn } from '../lib/focus';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useRetryFocus } from '../lib/useRetryFocus';
import { paths, requestsOutcomes } from '../paths';
import { ErrorNotice, Notice, Skeleton } from '../ui/states';
import { WeeklyLink } from '../weekly/WeeklyLink';
import { Page } from './Page';
import { useProject } from './ProjectGate';

/**
 * La page Epics du Projet (bdesk-38k.10) : sans paramètre, la liste de ses Epics et de leur avancement ; avec `?epic=<id>`,
 * la page de cette Epic (`EpicView`). C'est l'adresse que la pastille Epic des cartes du kanban, la palette ⌘K et le panneau
 * d'un ticket (`paths.epics`) ouvrent. Un rafraîchissement qui échoue garde la page à l'écran : le bandeau du shell le signale,
 * et l'erreur n'a la parole que faute de tickets.
 */
export function EpicsPage() {
  const project = useProject();
  const [params] = useSearchParams();
  const epicId = params.get(EPIC_PARAM);
  if (epicId) return <EpicDetail project={project} epicId={epicId} />;
  return requestsOutcomes(params) ? <OutcomesView project={project} /> : <EpicsOverview project={project} />;
}

function EpicsOverview({ project }: { project: Project }) {
  const issues = useIssues(project.id);
  const retry = useRetryFocus(issues);
  const words = useT().epics.page;
  const { language } = useLanguage();
  useDocumentTitle(words.title, project.name);

  return (
    <Page title={words.title} description={words.description(projectInSentence(project, language))}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        {issues.data ? <EpicSummary issues={issues.data} /> : null}
        <div className="flex min-w-0 flex-wrap gap-2">
          <OutcomesLink entry="epics" />
          <WeeklyLink projectId={project.id} />
        </div>
      </div>
      {issues.data ? (
        <EpicList projectId={project.id} issues={issues.data} />
      ) : issues.isError ? (
        <ErrorNotice error={issues.error} title={words.loadFailed} onRetry={retry} />
      ) : (
        <div role="status" aria-busy="true" aria-label={words.loadingList} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}
    </Page>
  );
}

function EpicDetail({ project, epicId }: { project: Project; epicId: string }) {
  const issues = useIssues(project.id);
  const declared = useDeclaredStatuses(project.id); // la même réponse que les tickets
  const retry = useRetryFocus(issues);
  const words = useT().epics.page;

  const [params] = useSearchParams();
  const tracking = requestsOutcomes(params);
  const epic = issues.data?.find((issue) => issue.id === epicId);
  // Depuis le suivi, garder le focus dans la page en attendant la preuve. Si l’Epic manque,
  // disparaît ou change de type, son titre de remplacement donne un repère et le lien de retour reste juste au-dessus.
  const waiting = issues.isPending || (!!params.get('episode') && epic?.type === 'epic' && !!epic.hasLearning);
  useEffect(() => {
    const main = document.querySelector('main');
    if (!tracking || !main || (!focusIsAdrift() && document.activeElement !== main)) return;
    const title = main.querySelector('h1');
    if (waiting) focusContainer(main);
    else if (title && focusContainer(title)) revealOnReturn(title, 'start');
  }, [tracking, epicId, epic?.type, waiting]);

  if (issues.data) {
    if (!epic) return <NoSuchEpic project={project} epicId={epicId} />;
    if (epic.type !== 'epic') return <NotAnEpic project={project} ticket={epic} />;
    return <EpicView project={project} epic={epic} issues={issues.data} declared={declared} />;
  }
  if (issues.isError) {
    return (
      <Page title={words.unavailable} eyebrow={<BackToEpics projectId={project.id} />}>
        <ErrorNotice error={issues.error} title={words.loadFailed} onRetry={retry} />
      </Page>
    );
  }
  return <EpicSkeleton />;
}

/** La silhouette de la page : un titre, la barre d'avancement, deux cases de chiffres et quelques lignes d'Enfants. */
function EpicSkeleton() {
  const words = useT().epics.page;
  return (
    <Page title={null} loadingWidth="w-2/3">
      <div role="status" aria-busy="true" aria-label={words.loadingEpic} className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-2 w-full" />
          <Skeleton className="h-5 w-72 max-w-full" />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Skeleton className="h-[4.5rem]" />
          <Skeleton className="h-[4.5rem]" />
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
        </div>
      </div>
    </Page>
  );
}

function NoSuchEpic({ project, epicId }: { project: Project; epicId: string }) {
  const words = useT().epics.page;
  const { language } = useLanguage();
  useDocumentTitle(words.notFound, project.name);
  return (
    <Page title={words.notFound} eyebrow={<BackToEpics projectId={project.id} />}>
      <Notice
        icon={SearchX}
        title={words.notFoundTitle(epicId, projectInSentence(project, language))}
        action={
          <Link to={paths.epics(project.id)} className="font-medium text-accent hover:underline">
            {words.seeProjectEpics}
          </Link>
        }
      >
        {words.notFoundHint}
      </Notice>
    </Page>
  );
}

/** `?epic=` nomme un ticket qui n'est pas de type epic : on le dit, et on propose de l'ouvrir. */
function NotAnEpic({ project, ticket }: { project: Project; ticket: Issue }) {
  const t = useT();
  const words = t.epics.page;
  const { language } = useLanguage();
  useDocumentTitle(ticket.id, project.name);
  return (
    <Page title={words.notAnEpic} eyebrow={<BackToEpics projectId={project.id} />}>
      <Notice
        icon={FolderSearch}
        title={words.notAnEpicTitle(ticket.id, typeMeta(ticket.type, language).label)}
        action={
          <Link to={paths.issue(project.id, ticket.id)} className="font-medium text-accent hover:underline">
            {t.epics.epic.openTicket}
          </Link>
        }
      >
        <p>{ticketTitle(ticket)}</p>
        <p>{words.notAnEpicHint}</p>
      </Notice>
    </Page>
  );
}
