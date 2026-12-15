import { Clock, RefreshCw, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router';
import { ticketTitle } from '../data/helpers';
import type { DecisionLoad, DecisionQueue, DecisionQueueItem, Project, SignalsResponse } from '../data/types';
import { useFormat, useLanguage } from '../i18n';
import { cx } from '../lib/cx';
import { focusContainer, focusElement, focusIsAdrift } from '../lib/focus';
import { watchContent } from '../lib/zoneFocus';
import { MetricHelp } from '../metrics/MetricHelp';
import { paths } from '../paths';
import { Button } from '../ui/Button';
import { PriorityBadge, TypeGlyph } from '../ui/IssueBadges';
import { SectionTitle } from './Page';
import { type NamedProject, ProjectName } from './ProjectName';

/**
 * La File de décisions (bdesk-3e9.6, CONTEXT.md, ADR 0011), en tête de « À regarder » : les tickets À valider, du plus ancien au plus récent, chacun avec son
 * attente et ses preuves, et en tête le compte de tous les Projets suivis contre la Capacité de décision. Sur l'accueil, toutes les demandes ; sur la page d'un
 * Projet, les siennes, et à côté de leur compte celui de tous les Projets, nommé comme tel (jamais « 2 / 5 », comme si la capacité valait pour ce Projet seul).
 *
 * Ce que la page montre selon la réponse (`queueShown`) :
 * - aucun Projet n'a pu être lu : la file est indisponible, et rien ne dit zéro ;
 * - aucun Projet de la page n'a À valider : pas de file, la page d'avant (la Porte humaine saturée établie ailleurs se lit alors parmi les Signaux) ;
 * - sinon la file, même vide (« Aucune validation en attente », seulement quand tout a été lu : une lecture partielle dit « au moins »).
 */

/** Ce que la page fait de la file : la montrer, dire qu'elle est indisponible, ou s'en passer (aucun Projet de la page n'a À valider). */
export type QueueShown = 'shown' | 'unavailable' | 'hidden';

export function queueShown(response: SignalsResponse, project: Project | undefined): QueueShown {
  const queue = response.decisionQueue;
  if (!queue) return 'hidden';
  if (response.projects.length === 0 && response.unreadable.length > 0) return 'unavailable';
  if (project === undefined ? queue.eligible.length === 0 : !queue.eligible.includes(project.id)) return 'hidden';
  return 'shown';
}

/** La requête des Signaux, telle que l'en-tête de la file la lit : de quoi actualiser, et si la dernière relecture a échoué. */
interface Refresh {
  refetch: () => unknown;
  isFetching: boolean;
  isRefetchError: boolean;
}

/**
 * La ligne d'où l'on est parti vers le Panneau d'un ticket, et l'entrée d'historique de la page qui la montrait : au retour sur cette entrée (« Retour » du
 * navigateur, ou la fermeture du Panneau, qui revient d'autant d'entrées : un `POP`), le focus revient sur le lien de cette ligne, ou sur le titre de la file si
 * elle a disparu entre-temps. Une seule à la fois, gardée le temps de la session de la page (un rechargement l'oublie, et ce n'est pas un retour).
 */
let leftFrom: { key: string; row: string } | null = null;

const rowKey = ({ project, ticket }: Pick<DecisionQueueItem, 'project' | 'ticket'>) => `${project}/${ticket.id}`;

export function DecisionQueueSection({
  response,
  project,
  projects,
  refresh,
}: {
  response: SignalsResponse;
  /** Le Projet de la page ; absent sur l'accueil. */
  project?: Project;
  projects: NamedProject[];
  refresh: Refresh;
}) {
  const { t } = useLanguage();
  const format = useFormat();
  const text = t.shell.decisionQueue;
  const titleId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const shown = queueShown(response, project);
  const { key } = useLocation();
  const navigation = useNavigationType();

  // Une ligne qui a le focus et que la relecture retire (sa Décision est prise) le rend au titre de la file, pas au corps de la page : c'est aussi ce que trouve
  // le retour d'un Panneau quand la ligne d'où l'on venait, encore là dans le cache, disparaît à l'arrivée des données fraîches.
  useEffect(() => {
    const section = sectionRef.current;
    if (shown !== 'shown' || section === null) return undefined;
    return watchContent(section, () => focusContainer(titleRef.current?.querySelector('h2') ?? null));
  }, [shown]);

  // Le retour à sa place, quand la page revient sur l'entrée d'où l'on était parti vers un ticket (voir `leftFrom`). Après le Panneau, qui rend le focus en se
  // fermant (au contenu principal : sa carte d'origine n'est pas là) : un effet qui suit le sien. Le focus que l'utilisateur a mis ailleurs n'est pas déplacé.
  useEffect(() => {
    if (shown !== 'shown' || leftFrom?.key !== key) return;
    const { row } = leftFrom;
    leftFrom = null;
    if (navigation !== 'POP') return;
    const main = document.querySelector('main');
    if (!focusIsAdrift() && document.activeElement !== main) return;
    const link = sectionRef.current?.querySelector(`[data-queue-row="${CSS.escape(row)}"] a`) ?? null;
    if (focusElement(link)) link?.scrollIntoView?.({ block: 'nearest' });
    else focusContainer(titleRef.current?.querySelector('h2') ?? null);
  }, [shown, key, navigation]);

  if (shown === 'hidden' || !response.decisionQueue) return null;
  const queue = response.decisionQueue;
  const local = project !== undefined;

  return (
    <section ref={sectionRef} aria-labelledby={titleId} data-decision-queue="" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <div ref={titleRef} className="flex min-w-0 items-center gap-0.5">
          <SectionTitle id={titleId}>{text.title}</SectionTitle>
          <MetricHelp title={text.title} help={text.help} />
        </div>
        {shown === 'unavailable' ? (
          <p className="wrap-anywhere text-ink-2">{text.unavailable}</p>
        ) : (
          <>
            {local ? (
              <p className="wrap-anywhere font-medium text-ink">{text.local(format.formatCount(queue.items.length), queue.items.length)}</p>
            ) : null}
            <GlobalLoad load={queue.global} />
          </>
        )}
        <Freshness generatedAt={response.generatedAt} refresh={refresh} />
      </div>
      {shown === 'shown' ? <Requests queue={queue} projects={projects} local={local} /> : null}
    </section>
  );
}

/** Le compte de tous les Projets suivis contre la capacité, dit en toutes lettres, avec ce qu'il dit de la porte et les Projets qui manquent. */
function GlobalLoad({ load }: { load: DecisionLoad }) {
  const { t } = useLanguage();
  const format = useFormat();
  const text = t.shell.decisionQueue;
  const partial = load.unreadable > 0;
  const count = (partial ? text.loadAtLeast : text.load)(format.formatCount(load.observed), load.observed, format.formatCount(load.capacity));
  return (
    <p data-decision-load={load.state} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-ink-2">
      <span className="wrap-anywhere">
        <span className="font-semibold text-ink">{text.allProjects}</span>
        {t.shell.signalsPage.separator}
        {count}
      </span>
      <span
        className={cx(
          'inline-flex items-center gap-1 rounded-full border px-2 text-xs font-medium',
          // Posée sur le fond de la page : le texte d'alerte y garde son contraste AA (`design/contrast.test.ts`), sans aplat.
          load.state === 'over' ? 'border-danger/40 text-danger' : 'border-line-strong text-ink-2',
        )}
      >
        {load.state === 'over' ? <TriangleAlert size={12} aria-hidden="true" /> : null}
        {text.states[load.state]}
      </span>
      {partial ? <span className="wrap-anywhere">{text.unreadable(format.formatCount(load.unreadable), load.unreadable)}</span> : null}
    </p>
  );
}

/** L'instant du calcul et de quoi actualiser ; si la dernière relecture a échoué, ce qui est affiché est le calcul d'avant, et la ligne le dit. */
function Freshness({ generatedAt, refresh }: { generatedAt: string; refresh: Refresh }) {
  const { t } = useLanguage();
  const format = useFormat();
  const text = t.shell.decisionQueue;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
      <time dateTime={generatedAt}>{text.computedAt(format.formatInstant(generatedAt))}</time>
      <p role="status" aria-label={text.freshness} className={cx('wrap-anywhere', refresh.isRefetchError ? 'inline-flex items-center gap-1 text-ink' : 'sr-only')}>
        {refresh.isRefetchError ? (
          <>
            <TriangleAlert size={12} aria-hidden="true" className="shrink-0 text-danger" />
            {text.stale}
          </>
        ) : null}
      </p>
      {/* Pendant une relecture, le bouton ne la relance pas : il l'annulerait pour en lancer une autre. */}
      <Button variant="ghost" onClick={() => (refresh.isFetching ? undefined : void refresh.refetch())} aria-disabled={refresh.isFetching ? true : undefined} className="-ml-2 h-11 px-2 text-xs sm:h-8">
        <RefreshCw size={12} aria-hidden="true" className={cx(refresh.isFetching && 'motion-safe:animate-spin')} />
        {text.refresh}
      </Button>
    </div>
  );
}

function Requests({ queue, projects, local }: { queue: DecisionQueue; projects: NamedProject[]; local: boolean }) {
  const { t } = useLanguage();
  const text = t.shell.decisionQueue;
  const { key } = useLocation();
  if (queue.items.length === 0) {
    // Vide et mesurée : tout a été lu. Une lecture partielle ne dit pas « aucune » (l'en-tête dit « au moins ») ; la page d'un Projet a dit son propre compte.
    return local || queue.global.unreadable > 0 ? null : <p className="text-ink-2">{text.empty}</p>;
  }
  return (
    <ol aria-label={text.list} className="flex flex-col divide-y divide-line rounded-lg border border-line border-l-4 border-l-accent bg-panel">
      {queue.items.map((item) => (
        <li key={rowKey(item)} data-queue-row={rowKey(item)} className="flex min-w-0 flex-col gap-1 px-3 py-2.5">
          <Request item={item} projects={projects} onOpen={() => (leftFrom = { key, row: rowKey(item) })} />
        </li>
      ))}
    </ol>
  );
}

/** Une demande : son titre (le lien vers son Panneau), son identifiant et sa priorité ; son Projet et son attente ; ses preuves et ses autres états, en toutes lettres. */
function Request({ item, projects, onOpen }: { item: DecisionQueueItem; projects: NamedProject[]; onOpen: () => void }) {
  const { language, t } = useLanguage();
  const format = useFormat();
  const text = t.shell.decisionQueue;
  const { ticket, sendBacks } = item;
  const origins = (['review', 'integration', 'validation'] as const).filter((origin) => sendBacks[origin] > 0);
  const evidence = [
    text.writtenIntent[item.writtenIntent],
    text.rounds(format.formatCount(item.reviewRounds), item.reviewRounds),
    text.sendBacks(origins.map((origin) => text.sendBackOrigin[origin](format.formatCount(sendBacks[origin])))),
    item.integrationObserved ? text.integration.observed : text.integration.notObserved,
  ];
  const states = [...(item.blocked ? [text.blocked] : []), ...item.signals.map((kind) => t.shell.signals.kinds[kind])];
  return (
    <>
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <TypeGlyph type={ticket.type} size={14} />
        <Link to={paths.issue(item.project, ticket.id)} onClick={onOpen} className="min-w-0 wrap-anywhere font-medium text-ink hover:underline">
          {ticketTitle(ticket, language)}
        </Link>
        <span className="wrap-anywhere font-mono text-xs text-ink-3">{ticket.id}</span>
        <PriorityBadge priority={ticket.priority} className="text-xs" />
      </p>
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
        <span className="wrap-anywhere">
          <ProjectName id={item.project} projects={projects} />
        </span>
        <span aria-hidden="true">·</span>
        <time dateTime={item.since} title={format.formatDateTime(item.since)} className="inline-flex items-center gap-1">
          <Clock size={12} aria-hidden="true" className="shrink-0" />
          {text.waiting(format.formatDuration(item.duration))}
        </time>
        {item.waitingValidation ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-danger/40 bg-danger-soft px-2 font-medium text-danger">
            <TriangleAlert size={12} aria-hidden="true" />
            {text.overdue}
          </span>
        ) : null}
      </p>
      <p className="wrap-anywhere text-xs text-ink-2">
        {evidence.join(' · ')}
        {states.length > 0 ? (
          <>
            {' · '}
            <span className="font-medium text-ink">
              {text.otherSignals}
              {states.join(', ')}
            </span>
          </>
        ) : null}
      </p>
    </>
  );
}
