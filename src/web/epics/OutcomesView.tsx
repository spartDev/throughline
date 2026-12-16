import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, ChevronRight, Target } from 'lucide-react';
import { type MouseEvent, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router';
import { summarizeOutcomes, type OutcomeRow } from '../../domain/outcomes';
import { ticketTitle } from '../data/helpers';
import { queryKeys, useOutcomes } from '../data/hooks';
import type { Project, ProjectOutcomesResponse } from '../data/types';
import { useFormat, useLanguage, useT } from '../i18n';
import { useVisits } from '../issue/HistoryTrail';
import { focusContainer, focusElement, focusIsAdrift, revealOnReturn } from '../lib/focus';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useRetryFocus } from '../lib/useRetryFocus';
import { keepFocusInContent } from '../lib/zoneFocus';
import { Page, SectionTitle } from '../pages/Page';
import { outcomeLink, paths } from '../paths';
import { ErrorNotice, Notice, Skeleton } from '../ui/states';
import { OutcomeAssessment } from './OutcomeAssessment';
import { BackFromOutcomes } from './OutcomesLink';

function Coverage({ summary }: { summary: ReturnType<typeof summarizeOutcomes> }) {
  const { outcomes: words, learning } = useT().epics;
  const { formatCount } = useFormat();
  const { closed, waiting, assessed, verdicts } = summary;
  if (!closed) return <p className="rounded-xl bg-well p-4 font-medium">{summary.unknown.length ? words.noKnownClosed : words.noClosed}</p>;
  const counts = [
    [learning.followUp.pending, waiting.length],
    [words.verdicts.achieved, verdicts.achieved],
    [words.verdicts.missed, verdicts.missed],
    [words.verdicts.inconclusive, verdicts.inconclusive],
  ] as const;
  return (
    <section aria-labelledby="outcome-coverage" className="tnum grid min-w-0 items-center gap-5 rounded-2xl bg-forest p-5 text-faint sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
      <div>
        <h2 className="text-ui font-semibold" id="outcome-coverage">{words.coverage}</h2>
        <p className="mt-1 font-book text-4xl tracking-tight text-seed">{words.ratio(formatCount(assessed.length), formatCount(closed))}</p>
        <p className="mt-2 max-w-[46ch] text-ui">{words.basis}</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-4 border-t border-faint/30 pt-4 sm:grid-cols-4 lg:border-t-0 lg:pt-0">
        {counts.map(([label, count]) => (
          <div key={label} className="flex min-w-0 flex-col-reverse justify-end gap-1 border-l border-faint/30 pl-3 text-ui">
            <dt>{label}</dt>
            <dd className="text-2xl font-semibold text-white">{formatCount(count)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Row({ row, projectId }: { row: OutcomeRow; projectId: string }) {
  const [params] = useSearchParams();
  const { t, language } = useLanguage();
  const { assessment, id } = row;
  const client = useQueryClient();
  // La liste peut encore ignorer le premier bilan, ou l’apprentissage contenir l’ancien.
  // À l’ouverture dans cet onglet, écarter seulement ces réponses si elles précèdent le suivi.
  function openEpic(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const report = client.getQueryState(queryKeys.outcomes(projectId));
    if (!report) return;
    for (const queryKey of [queryKeys.issues(projectId), queryKeys.learning(projectId, id)]) {
      client.removeQueries({
        queryKey, exact: true,
        predicate: (query) => query.getObserversCount() === 0 && query.state.dataUpdatedAt < report.dataUpdatedAt,
      });
    }
  }
  function link(episode?: string) {
    const search = new URLSearchParams(params);
    search.set('epic', id);
    if (episode) search.set('episode', episode);
    else search.delete('episode');
    const returnTarget = outcomeLink(id, episode);
    return { to: { pathname: paths.epics(projectId), search: search.toString() }, state: { returnTarget }, onClick: openEpic, 'data-outcome-link': returnTarget };
  }
  return (
    <li className="grid min-w-0 grid-cols-1 items-start gap-3 px-4 py-4 sm:px-5 md:grid-cols-2 md:gap-6">
      <div className="min-w-0">
        <h3>
          <Link {...link()} className="group flex min-h-11 w-fit max-w-full items-center gap-1 rounded-md font-semibold text-accent hover:underline">
            <span className="min-w-0">
              <span className="block font-mono text-xs font-normal text-ink-2">{id}</span>{' '}
              {ticketTitle(row, language)}
            </span>
            <ChevronRight size={16} aria-hidden="true" className="shrink-0" />
          </Link>
        </h3>
        <p className="mt-1 whitespace-pre-line text-ui text-ink">
          <span className="sr-only">{t.epics.targetOutcome.listLabel} </span>{row.targetOutcome}
        </p>
      </div>
      <div className="min-w-0">
        <OutcomeAssessment outcome={row} />
        {assessment.state === 'observed' ? (
          <Link key={assessment.episodeId} {...link(assessment.episodeId)} className="mt-1 inline-flex min-h-11 max-w-full items-center gap-1 rounded-md text-ui font-semibold text-accent underline-offset-4 hover:underline">
            <span className="min-w-0">{t.metrics.weekly.see(assessment.episodeId, id)}</span>
            <ArrowUpRight size={15} aria-hidden="true" className="shrink-0" />
          </Link>
        ) : null}
      </div>
    </li>
  );
}

/** Même repli à l’arrivée et si le direct remonte la ligne dans un autre groupe. */
function focusOutcome(target: string | null | undefined) {
  const find = (key: string) => document.querySelector<HTMLElement>(`[data-outcome-link="${CSS.escape(key)}"]`);
  let link = typeof target === 'string' && find(target);
  if (!link && typeof target === 'string') {
    try {
      const pair: unknown = JSON.parse(target);
      if (Array.isArray(pair) && typeof pair[0] === 'string') link = find(outcomeLink(pair[0]));
    } catch { /* Une entrée de l’historique sans cible lisible ramène au titre. */ }
  }
  if (link && focusElement(link)) {
    revealOnReturn(link, 'center');
    return true;
  }
  const title = document.querySelector('main h1');
  if (!title || !focusContainer(title)) return false;
  revealOnReturn(title, 'start');
  return true;
}

const keepFocus = keepFocusInContent((_, gone) => !!gone && focusOutcome(gone.getAttribute('data-outcome-link')));

function Results({ projectId, report }: { projectId: string; report: ProjectOutcomesResponse }) {
  const words = useT().epics.outcomes;
  const { formatCount } = useFormat();
  const summary = summarizeOutcomes(report.rows);
  return (
    <div ref={keepFocus} className="flex min-w-0 flex-col gap-5 wrap-anywhere">
      {report.historyUnavailable ? <p role="status" className="text-ui text-warn">{words.history}</p> : null}
      {report.rows.length ? <>
        <Coverage summary={summary} />
        {(['waiting', 'assessed', 'open', 'unknown'] as const).map((group) => summary[group].length ? (
          <section key={group} aria-labelledby={`outcomes-${group}`} className="flex min-w-0 flex-col gap-2">
            <SectionTitle id={`outcomes-${group}`}>{words[group]} · {formatCount(summary[group].length)}</SectionTitle>
            <ul className="min-w-0 divide-y divide-line rounded-2xl border border-line bg-panel shadow-panel">
              {summary[group].map((row) => <Row key={row.id} row={row} projectId={projectId} />)}
            </ul>
          </section>
        ) : null)}
        <p className="text-ui text-ink-2">{words.rule}</p>
      </> : <Notice icon={Target} title={words.empty}>{words.emptyHint}</Notice>}
    </div>
  );
}

/** Précédent et lien de retour retrouvent le même contrôle, même après le chargement de la liste. */
function useArrival(ready: boolean) {
  const { key, state } = useLocation();
  const visit = useVisits()?.get(key);
  const target = useNavigationType() === 'POP' && visit?.returnTarget !== undefined ? visit.returnTarget : state?.outcomeTarget;
  const served = useRef<string | null>(null);
  useEffect(() => {
    if (served.current === key) return;
    // Un premier échec laisse la demande ouverte. Le titre du réessai cède la place à la ligne.
    if (!target || ready) served.current = key;
    const active = document.activeElement;
    if (!focusIsAdrift() && active !== document.querySelector('main') && active !== document.querySelector('main h1')) return;
    focusOutcome(ready ? target : null);
  }, [key, target, ready]);
}

export function OutcomesView({ project }: { project: Project }) {
  const { epics: { outcomes: words }, metrics: { weekly } } = useT();
  const query = useOutcomes(project.id);
  const retry = useRetryFocus(query);
  useDocumentTitle(words.title, project.name);
  useArrival(!!query.data);
  return (
    <Page
      title={words.title}
      description={words.description}
      eyebrow={
        <div className="-my-2 flex flex-wrap items-center justify-between gap-x-3">
          <BackFromOutcomes projectId={project.id} />
          <span className="wrap-anywhere text-ink-2">{project.name}</span>
        </div>
      }
    >
      {query.data ? <>
        {query.isRefetchError ? <p role="status" className="text-ui text-warn">{weekly.stale}</p> : null}
        <Results projectId={project.id} report={query.data} />
      </> : query.isError ? <ErrorNotice error={query.error} title={words.error} onRetry={retry} /> : (
        <div role="status" aria-busy="true" aria-label={words.loading}><Skeleton className="h-44 w-full" /></div>
      )}
    </Page>
  );
}
