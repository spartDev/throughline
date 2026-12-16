import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { useProjects, useSignals } from '../data/hooks';
import { projectInSentence } from '../data/projectNames';
import { UnreadableProjects } from '../metrics/Notices';
import { MetricHelp } from '../metrics/MetricHelp';
import type { ApiSignal, DecisionLoad, Project, SignalsResponse } from '../data/types';
import { useEvening } from '../evening/Evening';
import { useFormat, useLanguage, useT } from '../i18n';
import { isInvisibleText } from '../lib/invisibleText';
import { signalKinds, signalSentence } from '../lib/signals';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useRetryFocus } from '../lib/useRetryFocus';
import { paths } from '../paths';
import { ErrorNotice, Notice, Skeleton } from '../ui/states';
import { Brief } from './Brief';
import { BriefActions } from './BriefActions';
import { DecisionQueueSection, queueCarriesSignal, type QueueShown, queueShown, readsPartially, SignalsLink } from './DecisionQueue';
import { NoProjects } from './GlobalPage';
import { HumanGates } from './HumanGates';
import { Page } from './Page';
import { type NamedProject, ProjectName, useProjectNamer } from './ProjectName';
import { useProject } from './ProjectGate';
import { SinceLastVisit } from './SinceLastVisit';

/**
 * L'accueil : « À regarder » tous Projets confondus. En tête, le Brief du matin et la File de décisions (`DecisionQueueSection`), puis les
 * Barrières humaines ouvertes (« Questions bloquantes » : `HumanGates`) ; puis « Depuis votre dernière visite » (là seulement : la Dernière visite est unique) ; puis
 * les Signaux de tous les Projets suivis (bdesk-3e9.6). Sans aucun Projet suivi, rien de cela : des zéros et « Rien à regarder » tairaient qu'il n'y a rien à suivre,
 * et l'accueil dit plutôt comment en faire suivre (`NoProjects`, l'avis de la Vue globale). Le Brief du soir reste disponible dans tous les cas.
 */
export function GlobalSignalsPage() {
  const t = useT();
  const projects = useProjects();
  useDocumentTitle(t.shell.sections.signals);
  const query = useSignals(undefined, projects.data?.projects.length !== 0);
  const evening = useEvening(projects.data?.projects, query.data);
  return (
    <>
      {projects.data?.projects.length === 0 ? (
        <Page title={t.shell.sections.signals} description={t.shell.signalsPage.globalDescription}>
          {evening.trigger()}
          {evening.reminder()}
          <BriefActions projects={[]} loading={false} />
          <NoProjects />
        </Page>
      ) : (
        <SignalsView query={query} description={t.shell.signalsPage.globalDescription} lead={<SinceLastVisit />} evening={evening} />
      )}
      {evening.dialog}
    </>
  );
}

/**
 * La page « À regarder » d'un Projet : sa File de décisions, avec le compte de tous les Projets à côté du sien, s'il a À valider ; ses Barrières humaines ouvertes
 * (`HumanGates`) ; puis ses Signaux, et la Porte humaine saturée quand elle est établie, même ailleurs.
 */
export function ProjectSignalsPage() {
  const project = useProject();
  const query = useSignals(project.id);
  const { language, t } = useLanguage();
  const text = t.shell.signalsPage;
  useDocumentTitle(t.shell.sections.signals, project.name);
  return <SignalsView query={query} project={project} description={text.projectDescription(projectInSentence(project, language))} />;
}

/**
 * La File de décisions et les Barrières humaines ouvertes (« Questions bloquantes », `HumanGates`), puis `lead` (« Depuis votre dernière visite », sur l'accueil), puis
 * les Signaux, groupés par sorte (l'ordre du serveur : Dérive, Blocage long, Prêt qui stagne, WIP inhabituel, Flux à l'arrêt, Stock en hausse, Boucle de Retours, le
 * plus en excès d'abord) : la même réponse porte la file, les Barrières et les Signaux. Un Signal vit tant que sa condition est vraie : il n'y a rien à écarter, la
 * page se relit avec les données ; l'accueil n'est pas relu en direct (`queryKeys.signals`), d'où l'instant du calcul et « Actualiser » dans le Brief ou l'en-tête de la file du Projet.
 */
interface SignalsViewProps {
  query: ReturnType<typeof useSignals>;
  project?: Project;
  description: string;
  lead?: ReactNode;
  evening?: ReturnType<typeof useEvening>;
}

function SignalsView({ query, project, description, lead, evening }: SignalsViewProps) {
  const retry = useRetryFocus(query);
  const named = useProjectNamer();
  const t = useT();
  const text = t.shell.signalsPage;
  const response = query.data;
  const projects = response ? response.projects.map(named) : [];
  const summaryId = useId();
  const banner = !project && response?.decisionQueue
    ? {
        summaryId,
        content: <Brief evening={evening?.trigger()} queue={response.decisionQueue} generatedAt={response.generatedAt} missingHistory={response.unreadable.length > 0} refresh={query} summaryId={summaryId} />,
      }
    : undefined;

  return (
    <Page title={t.shell.sections.signals} description={description} banner={banner}>
      {!banner && evening?.trigger()}
      {response && <DecisionQueueSection response={response} project={project} projects={projects} refresh={query} />}
      {evening?.reminder()}
      {!project && (
        <BriefActions actions={response?.brief} projects={projects} loading={query.isPending || query.isFetching}
          failed={query.isLoadingError} projectsMissing={!!response?.unreadable.length} />
      )}
      {response ? (
        <HumanGates gates={response.humanGates} projects={projects} />
      ) : query.isError ? (
        <ErrorNotice error={query.error} title={text.loadFailed} onRetry={retry} />
      ) : (
        <div role="status" aria-busy="true" aria-label={text.loading} className="flex flex-col gap-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}
      {lead}
      {response ? <SignalGroups pending={evening?.pending} response={response} queue={queueShown(response, project)} local={project !== undefined} stale={query.isRefetchError} /> : null}
    </Page>
  );
}

/**
 * Les sortes de Signal qui ne forment pas de groupe sur la page : la Validation qui attend, marquée sur sa ligne de la File de décisions (une demande, une ligne).
 * Elle reste dans la réponse, pour le Rapport de rétrospective.
 */
const NOT_GROUPED: readonly ApiSignal['kind'][] = ['waitingValidation'];

/**
 * Les Signaux, par sorte. La Porte humaine saturée, quand la page ne montre pas de file pour la dire dans son en-tête (la page d'un Projet sans À valider),
 * vient en tête, en groupe à part : un Signal de l'utilisateur, pas d'un Projet. `queue` : ce que la page fait de la File de décisions (`queueShown`) ; `local` :
 * la page d'un Projet.
 *
 * Sans Signal à grouper, le titre de l'avis ne dit que ce qui est sûr : « Rien à regarder » seulement quand tout a été lu et que rien n'attend ; « Aucun Signal »
 * sous des Barrières ou des demandes ; « Aucun autre Signal » sous une file qui en porte déjà un ; et, quand un compte manque ou qu'un Projet de la page n'a pas pu
 * être lu, seulement ce qui a été lu (« … dans les Projets lus », « … dans ce Projet »). L'icône d'alerte accompagne les lectures partielles de l'accueil,
 * y compris quand seul le Brief est incomplet. La page d'un Projet lu en entier garde son icône de réussite.
 */
function SignalGroups({ response, queue, local, stale, pending }: { pending?: boolean; response: SignalsResponse; queue: QueueShown; local: boolean; stale: boolean }) {
  const named = useProjectNamer();
  const { language, t } = useLanguage();
  const projects = response.projects.map(named);
  const saturated = queue === 'hidden' && response.decisionQueue?.global.state === 'over' ? response.decisionQueue.global : null;
  // Rien de rassurant quand un rappel attend, quand l’apprentissage est incomplet ou quand le dernier calcul a échoué.
  const brief = local ? undefined : response.brief;
  const incomplete = !local && (brief?.partial || brief?.effects.some((item) => item.invalid) || stale);
  const awaiting = pending || incomplete || brief?.apply.length || brief?.effects.length || response.humanGates.length > 0
    || (queue === 'shown' && (response.decisionQueue?.items.length ?? 0) > 0);
  const other = queueCarriesSignal(response, queue);
  const scope = readsPartially(response) ? (local ? 'project' : 'read') : 'all';
  const title = awaiting || other || scope !== 'all' ? t.shell.signalsPage.noSignalsTitle(other, scope) : t.shell.signalsPage.nothingTitle;
  const help: Partial<Record<ApiSignal['kind'], string>> = {
    stalledFlow: t.metrics.metricHelp.stalledFlow,
    risingStock: t.metrics.metricHelp.risingStock,
    sendBackLoop: t.metrics.metricHelp.sendBackLoop,
  };
  const groups = signalKinds(language)
    .filter(({ kind }) => !NOT_GROUPED.includes(kind))
    .map(({ kind, label }) => ({ kind, label, signals: response.signals.filter((signal) => signal.kind === kind) }))
    .filter((group) => group.signals.length > 0);

  const unavailable = response.projects.length === 0 && response.unreadable.length > 0;

  return (
    <div className="flex flex-col gap-6">
      {response.unreadable.length > 0 ? <UnreadableProjects projects={response.unreadable.map(named)} /> : null}
      {saturated ? <SaturatedGate load={saturated} /> : null}
      {unavailable ? (
        // Aucun Projet lu : ni « Rien à regarder », ni zéro. L'avis des Projets illisibles, juste au-dessus, dit pourquoi ; l'en-tête de la file, de quoi actualiser.
        <Notice icon={CircleAlert} title={t.shell.signalsPage.unavailableTitle}>
          <p>{local ? t.shell.signalsPage.unavailableHere : t.shell.signalsPage.unavailable}</p>
        </Notice>
      ) : groups.length === 0 && !saturated ? (
        <Notice icon={scope === 'read' || incomplete ? CircleAlert : CircleCheck} title={title}>
          <p>{t.shell.signalsPage.nothing}</p>
        </Notice>
      ) : (
        groups.map((group) => <SignalGroup key={group.kind} label={group.label} help={help[group.kind]} signals={group.signals} projects={projects} />)
      )}
    </div>
  );
}

/** La Porte humaine saturée, en groupe de Signaux : tous Projets confondus, avec la capacité, et « au moins » quand un Projet n'a pas pu être lu ; elle mène à l'accueil, où se lit la file. */
function SaturatedGate({ load }: { load: DecisionLoad }) {
  const headingId = useId();
  const { t } = useLanguage();
  const format = useFormat();
  const label = t.shell.signals.saturatedGate;
  return (
    <section aria-labelledby={headingId} data-signal-group="" className="flex flex-col gap-2">
      <div className="flex min-w-0 items-center gap-0.5">
        <h2 id={headingId} className="text-base font-semibold tracking-tight text-ink">
          {label}
        </h2>
        <MetricHelp title={label} help={t.metrics.metricHelp.saturatedGate} />
      </div>
      <p className="flex min-w-0 items-start gap-2 rounded-2xl border border-line bg-panel shadow-panel px-3 py-2 text-ink-2">
        <TriangleAlert size={14} aria-hidden="true" className="mt-1 shrink-0 text-danger" />
        <span className="wrap-anywhere">
          <SignalsLink to={paths.home()} className="font-medium text-ink hover:underline">
            {t.shell.decisionQueue.allProjects}
          </SignalsLink>
          {t.shell.signalsPage.separator}
          {t.shell.signals.saturatedGateSentence(format.formatCount(load.observed), format.formatCount(load.capacity), load.unreadable > 0)}
        </span>
      </p>
    </section>
  );
}

function SignalGroup({ label, help, signals, projects }: { label: string; help?: string; signals: ApiSignal[]; projects: NamedProject[] }) {
  const headingId = useId();
  const heading = (
    <h2 id={headingId} className="text-base font-semibold tracking-tight text-ink">
      {label}
    </h2>
  );
  return (
    <section aria-labelledby={headingId} data-signal-group className="flex flex-col gap-2">
      {help ? (
        <div className="flex min-w-0 items-center gap-0.5">
          {heading}
          <MetricHelp title={label} help={help} />
        </div>
      ) : (
        heading
      )}
      <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-panel shadow-panel">
        {signals.map((signal) => (
          <li key={'ticket' in signal ? `${signal.project}/${signal.ticket.id}` : signal.project} className="flex min-w-0 flex-col gap-1 px-4 py-3 sm:px-5">
            <SignalRow signal={signal} projects={projects} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SignalRow({ signal, projects }: { signal: ApiSignal; projects: NamedProject[] }) {
  const { language, t } = useLanguage();
  if (!('ticket' in signal)) {
    return (
      <p className="wrap-anywhere text-ink-2">
        <SignalsLink to={paths.kanban(signal.project)} className="font-medium text-ink hover:underline">
          <ProjectName id={signal.project} projects={projects} />
        </SignalsLink>
        {t.shell.signalsPage.separator}
        {signalSentence(signal, language)}
      </p>
    );
  }
  const title = isInvisibleText(signal.ticket.title) ? t.shell.common.untitled : signal.ticket.title;
  return (
    <>
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <SignalsLink to={paths.issue(signal.project, signal.ticket.id)} className="wrap-anywhere font-semibold text-ink hover:text-accent hover:underline">
          {title}
        </SignalsLink>
        <span className="wrap-anywhere font-mono text-xs text-ink-3">{signal.ticket.id}</span>
      </p>
      <p className="wrap-anywhere text-xs text-ink-2">
        <ProjectName id={signal.project} projects={projects} /> · {signalSentence(signal, language)}
      </p>
    </>
  );
}
