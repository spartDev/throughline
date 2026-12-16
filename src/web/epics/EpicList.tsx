import { ChevronRight, Zap } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { epicChildren, epicOf, epicProgress, type EpicProgress } from '../../domain/epics';
import { isMeasured } from '../../domain/measured';
import type { Issue } from '../data/types';
import { isEpic, ticketTitle } from '../data/helpers';
import { useFormat, useT } from '../i18n';
import { epicChoices, epicName, indexById } from '../kanban/epics';
import { paths } from '../paths';
import { TypeGlyph } from '../ui/IssueBadges';
import { Notice } from '../ui/states';
import { closedUndelivered } from './closedUndelivered';
import { progressSentence } from './ProgressSection';
import { ProgressBar } from './ProgressBar';

/** Une Epic de la liste : son titre, son identifiant, son Outcome visé si elle en a un, et son avancement, le tout un lien vers sa page. */
function EpicItem({ projectId, epic, progress }: { projectId: string; epic: Issue; progress: EpicProgress }) {
  const t = useT();
  const format = useFormat();
  const { list, progress: words } = t.epics;
  return (
    <Link
      to={paths.epics(projectId, epic.id)}
      className="group flex h-full min-w-0 flex-col gap-3 rounded-2xl border border-line bg-panel p-4 shadow-panel transition-colors hover:border-accent sm:p-5"
    >
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="grid size-7 place-items-center rounded-lg bg-[var(--lavender)]"><TypeGlyph type="epic" /></span>
        <span className="sr-only">{list.epic}</span>
        {/* Entier tant que la ligne le porte, coupé où il le faut au-delà, plafonné à sa largeur : voir Relations.tsx (bdesk-38k.90). */}
        <span className="max-w-full shrink-0 wrap-anywhere font-mono text-xs text-ink-3">{epic.id}</span>
        {epic.status === 'closed' ? <span className="shrink-0 rounded-md bg-well px-1.5 text-xs leading-5 text-ink-2">{list.closed}</span> : null}
        <ChevronRight size={16} aria-hidden="true" className="ml-auto shrink-0 text-ink-3 group-hover:text-accent" />
      </span>
      <span className="wrap-anywhere text-[1.125rem] leading-tight font-semibold tracking-[-0.025em] text-ink group-hover:text-accent">{ticketTitle(epic)}</span>
      {/* L'Outcome visé (ADR 0009) sur une ligne, coupé d'une ellipse : la phrase entière est sur la page de l'Epic. Sans lui, rien : les Epics d'avant n'en ont
          pas, et une mention sur chacune noierait la liste ; sa page dit qu'il manque. */}
      {epic.targetOutcome !== undefined ? (
        <span className="truncate text-ui text-ink-2">
          <span className="text-ink-3">{t.epics.targetOutcome.listLabel}</span> {epic.targetOutcome}
        </span>
      ) : null}
      {progress.total === 0 ? (
        <span className="mt-auto text-xs text-ink-3">
          {progress.children === 0
            ? words.noChildren
            : list.nothingToDeliver(closedUndelivered(progress, t, format))}
        </span>
      ) : (
        <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          <ProgressBar delivered={progress.delivered} total={progress.total} label={list.progressOf(epicName(epic))}
            valueText={progressSentence(progress, t, format)} className="min-w-14 flex-1" />
          <span className="tnum text-xs font-medium text-ink-2">
            {words.deliveredOf(format.formatCount(progress.delivered), format.formatCount(progress.total))}
            <span className="sr-only"> {words.deliveriesSpoken}</span>
            <span className="font-semibold text-accent"> · {format.formatPercent(progress.ratio)}</span>
          </span>
        </span>
      )}
    </Link>
  );
}

/** Comme la pastille du kanban, ce résumé compte une seule fois chaque ticket mesuré qui a une Epic parmi ses ancêtres. */
export function EpicSummary({ issues }: { issues: readonly Issue[] }) {
  const { formatCount } = useFormat();
  const { list, counted } = useT().epics;
  const epics = issues.filter(isEpic).length;
  const grouped = useMemo(() => {
    const byId = indexById(issues);
    return issues.filter((issue) => isMeasured(issue) && epicOf(issue, byId) !== null).length;
  }, [issues]);
  if (!epics) return null;
  return (
    <p className="tnum text-ui font-medium text-ink-2">
      {list.summary(counted.epics(epics, formatCount(epics)), counted.children(grouped, formatCount(grouped)))}
    </p>
  );
}

/** Une carte par Epic et son avancement, les ouvertes avant les fermées. */
export function EpicList({ projectId, issues }: { projectId: string; issues: readonly Issue[] }) {
  const { list } = useT().epics;
  const { formatCount } = useFormat();
  const choices = useMemo(() => epicChoices(issues), [issues]);
  const progressById = useMemo(
    () => new Map([...choices.open, ...choices.closed].map((epic) => [epic.id, epicProgress(epicChildren(epic.id, issues).children)])),
    [choices, issues],
  );
  const epics = choices.open.length + choices.closed.length;

  if (epics === 0) {
    return (
      <Notice icon={Zap} title={list.empty}>
        {list.emptyHint}
      </Notice>
    );
  }

  const section = (label: string, items: Issue[]) =>
    items.length === 0 ? null : (
      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="flex items-center gap-2 text-lg leading-tight font-semibold tracking-[-0.03em] text-ink">
          {label}
          <span className="tnum inline-grid min-w-5 place-items-center rounded-[7px] bg-accent-soft px-1.5 text-xs leading-5 text-accent">{formatCount(items.length)}</span>
        </h2>
        <ul aria-label={label} className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((epic) => (
            <li key={epic.id} className="min-w-0">
              <EpicItem projectId={projectId} epic={epic} progress={progressById.get(epic.id) ?? epicProgress([])} />
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {section(list.open, choices.open)}
      {section(list.closedEpics, choices.closed)}
    </div>
  );
}
