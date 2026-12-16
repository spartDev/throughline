import { ArrowLeft, Target } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigationType, useParams, useSearchParams } from 'react-router';
import { useT } from '../i18n';
import { useVisits } from '../issue/HistoryTrail';
import { focusElement, focusIsAdrift, revealOnReturn } from '../lib/focus';
import { paths } from '../paths';

type Entry = 'epics' | 'goals' | 'decisions';
const targetOf = (entry: Entry) => `outcomes:${entry}`;

/** Les paramètres d'origine restent ensemble, à l'abri de ceux de l'Epic et de son épisode. */
export function OutcomesLink({ entry }: { entry: Entry }) {
  const { projectId } = useParams();
  return projectId ? <ProjectLink projectId={projectId} entry={entry} /> : null;
}

function ProjectLink({ projectId, entry }: { projectId: string; entry: Entry }) {
  const { key, search, state } = useLocation();
  const visit = useVisits()?.get(key);
  const target = useNavigationType() === 'POP' && visit?.returnTarget !== undefined ? visit.returnTarget : state?.outcomeEntry;
  const link = useRef<HTMLAnchorElement>(null);
  const words = useT().epics.outcomes;
  useEffect(() => {
    const node = link.current;
    if (!node || target !== targetOf(entry) || (!focusIsAdrift() && document.activeElement !== document.querySelector('main'))) return;
    const details = node.closest('details');
    if (details) details.open = true;
    if (focusElement(node)) revealOnReturn(node, 'center');
  }, [key, target, entry]);
  const params = new URLSearchParams({ outcomes: '1' });
  if (entry !== 'epics') params.set('source', entry);
  if (search) params.set('filters', search);
  return (
    <Link
      ref={link}
      to={{ pathname: paths.epics(projectId), search: params.toString() }}
      state={{ returnTarget: targetOf(entry) }}
      className="inline-flex min-h-11 w-fit max-w-full items-center gap-2 rounded-lg border border-line bg-panel px-3 text-ui font-semibold text-accent hover:bg-hover"
    >
      <Target size={16} aria-hidden="true" className="shrink-0" />
      {words.link}
    </Link>
  );
}

export function BackFromOutcomes({ projectId }: { projectId: string }) {
  const [params] = useSearchParams();
  const t = useT();
  const source = params.get('source');
  const entry = source === 'goals' || source === 'decisions' ? source : 'epics';
  const filters = params.get('filters');
  const to = {
    pathname: entry === 'epics' ? paths.epics(projectId) : paths.metrics(projectId),
    search: filters?.startsWith('?') ? filters : '',
  };
  return (
    <Link to={to} state={{ outcomeEntry: targetOf(entry) }} className="inline-flex min-h-11 items-center gap-2 font-medium text-accent hover:underline">
      <ArrowLeft size={16} aria-hidden="true" />
      {entry === 'epics' ? t.epics.page.title : t.metrics.weekly.metrics}
    </Link>
  );
}
