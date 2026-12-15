import { ArrowUpRight, ListChecks, ScanEye, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router';
import type { BriefActions as Actions } from '../../domain/brief';
import { useFormat, useT } from '../i18n';
import { useVisits } from '../issue/HistoryTrail';
import { epicName } from '../kanban/epics';
import { focusContainer, focusElement, focusIsAdrift, revealOnReturn } from '../lib/focus';
import { watchContent } from '../lib/zoneFocus';
import { briefRow } from '../paths';
import { episodePath } from '../weekly/WeeklyLink';
import { useOpenFromSignals } from './DecisionQueue';
import { type NamedProject, ProjectName } from './ProjectName';

type Item = Actions['apply'][number] | Actions['effects'][number];
const rowOf = (item: Item) => briefRow(item.project, item.epic.id, item.episodeId, 'arbitrationId' in item ? item.arbitrationId : undefined);

function restore(slot: Element, target?: string) {
  const link = target && Array.from(slot.querySelectorAll<HTMLElement>('[data-brief-link]')).find((row) => row.dataset.briefLink === target);
  if (link) {
    const list = link.closest('details');
    if (list) list.open = true;
    if (focusElement(link)) return revealOnReturn(link, 'center');
  }
  const title = slot.closest('main')?.querySelector('h1');
  if (title && focusContainer(title)) revealOnReturn(title, 'center');
}

/** L’emplacement demeure pendant les chargements et en cas d’échec. Une actualisation peut déplacer la ligne ou la retirer. */
function useBriefFocus(loading: boolean, failed: boolean) {
  const slot = useRef<HTMLDivElement>(null);
  const served = useRef<{ key: string; failed: boolean } | null>(null);
  const { key, state } = useLocation();
  const visits = useVisits();
  const navigation = useNavigationType();
  // Lien de l'épisode ou retour sur une entrée de l'onglet. Le chargement initial ne demande aucun retour.
  const returning = navigation === 'PUSH' || (navigation === 'POP' && (visits?.size ?? 0) > 1);
  const target = returning ? state?.briefTarget : undefined;
  useEffect(() => {
    const area = slot.current;
    if (!area) return;
    return watchContent(area, (from, gone) => {
      restore(from, gone?.getAttribute('data-brief-link') ?? undefined);
      return true;
    });
  }, []);
  useEffect(() => {
    if (typeof target !== 'string' || loading || !slot.current) return;
    const previous = served.current?.key === key ? served.current : undefined;
    if (previous && !previous.failed) return;
    served.current = { key, failed };
    // Après un échec, « Réessayer » rend le focus au contenu principal. S'il en est parti, respecter ce choix.
    if (document.activeElement === document.querySelector('main') || (!previous && focusIsAdrift())) restore(slot.current, target);
  }, [key, loading, failed, target]);
  return slot;
}

function Action({ item, projects }: { item: Item; projects: NamedProject[] }) {
  const t = useT();
  const words = t.shell.brief.actions;
  const { formatDuration, spokenDuration } = useFormat();
  const plan = 'arbitrationId' in item;
  const params = plan ? new URLSearchParams({ brief: 'apply', arbitration: item.arbitrationId }) : new URLSearchParams({ brief: 'effect' });
  const to = episodePath(item.project, item.epic.id, item.episodeId, params);
  const target = rowOf(item);
  const open = useOpenFromSignals();
  const status = plan ? words.declared : item.status === 'both' ? words.both : t.epics.learning.state[item.status];
  return (
    <Link
      to={to}
      onClick={(event) => open(event, to, { briefTarget: target })}
      data-brief-link={target}
      className="group flex min-h-11 min-w-0 scroll-mt-16 scroll-mb-20 items-start gap-2 rounded-lg px-3 py-2 wrap-anywhere text-ink hover:bg-hover"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-baseline gap-1.5 text-xs text-ink-2">
          <span className="line-clamp-1 min-w-0 max-w-1/2 font-semibold"><ProjectName id={item.project} projects={projects} /></span>
          <span aria-hidden="true">·</span>
          <span className="line-clamp-1 min-w-0">{epicName(item.epic)}</span>
        </span>
        <span className="line-clamp-2 text-ui font-semibold leading-5 underline-offset-2 group-hover:underline">
          {!plan && item.subject !== 'question' ? <span className="font-normal text-ink-2">{words[item.subject]} · </span> : null}
          {plan ? item.planAfter : item.text}
        </span>
        <span className="tnum text-xs text-ink-2">
          {status} · <span aria-hidden="true">{words.ago(formatDuration(item.ageMs))}</span>
          <span className="sr-only">{words.ago(spokenDuration(item.ageMs))}</span>
        </span>
        {!plan && (item.invalid || item.pendingPlan) ? (
          <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold text-ink">
            {item.invalid ? <span>{words.invalid}</span> : null}
            {item.pendingPlan ? <span>{words.pending}</span> : null}
          </span>
        ) : null}
        <span className="sr-only">{t.metrics.weekly.see(item.episodeId, item.epic.id)}</span>
      </span>
      <ArrowUpRight size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
    </Link>
  );
}

function Group({ items, partial, projects }: { items: Item[]; partial: boolean; projects: NamedProject[] }) {
  const heading = useId();
  const count = useId();
  const words = useT().shell.brief.actions;
  const { formatCount } = useFormat();
  const [first, ...rest] = items;
  if (!first) return null;
  const plan = 'arbitrationId' in first;
  const Icon = plan ? ListChecks : ScanEye;
  return (
    <section aria-labelledby={heading} aria-describedby={count} className="min-w-0 basis-72 grow rounded-xl border border-line bg-panel pt-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 wrap-anywhere">
        <Icon size={16} className="shrink-0 text-accent" aria-hidden="true" />
        <h2 id={heading} className="text-ui font-bold text-ink">{plan ? words.apply : words.effect}</h2>
        <span id={count} className="tnum rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
          {words.count(formatCount(items.length), partial)}
        </span>
      </div>
      <Action key={rowOf(first)} item={first} projects={projects} />
      {rest.length ? (
        <details className="border-t border-line">
          <summary className="min-h-11 cursor-pointer rounded-b-xl px-3 py-3 wrap-anywhere text-ui font-medium leading-5 text-accent hover:underline">
            {plan ? words.morePlans : words.moreEffects}
          </summary>
          <ol className="divide-y divide-line">
            {rest.map((item) => <li key={rowOf(item)}><Action item={item} projects={projects} /></li>)}
          </ol>
        </details>
      ) : null}
    </section>
  );
}

/** Un aperçu par geste, avant la File de décisions. Sur une page sans apprentissage, rien à réserver. */
export function BriefActions({ actions, projects, loading, failed = false }: { actions?: Actions; projects: NamedProject[]; loading: boolean; failed?: boolean }) {
  const slot = useBriefFocus(loading, failed);
  const words = useT().shell.brief.actions;
  return (
    <div ref={slot} className="contents">
      {actions && (actions.apply.length || actions.effects.length || actions.partial) ? (
        <div className="flex min-w-0 flex-wrap items-start gap-3">
          <Group items={actions.apply} partial={actions.partial} projects={projects} />
          <Group items={actions.effects} partial={actions.partial} projects={projects} />
          {actions.partial ? (
            <p className="flex min-w-0 basis-full items-start gap-2 wrap-anywhere text-ui text-ink-2">
              <TriangleAlert size={14} aria-hidden="true" className="mt-1 shrink-0 text-danger" />
              {words.partial}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
