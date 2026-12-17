import { ArrowRight, ArrowUpRight, ChevronDown, ChevronRight, Clock, ClockAlert, FileText, GitMerge, Hourglass, MessageSquareText, RefreshCw, RotateCcw, TriangleAlert } from 'lucide-react';
import { type MouseEvent, useEffect, useId, useRef } from 'react';
import { Link, type LinkProps, useLocation, useNavigate, useNavigationType } from 'react-router';
import { ticketTitle } from '../data/helpers';
import type { DecisionLoad, DecisionQueue, DecisionQueueItem, Project, SignalsResponse } from '../data/types';
import { typeMeta } from '../design/issue-palette';
import { useFormat, useLanguage } from '../i18n';
import { cx } from '../lib/cx';
import { browserTimeZone } from '../lib/instant';
import { useVisits } from '../issue/HistoryTrail';
import { focusContainer, focusElement, focusIsAdrift, revealOnReturn } from '../lib/focus';
import { titleOf, watchContent, zoneOf } from '../lib/zoneFocus';
import { dayInZone } from '../metrics/format';
import { MetricHelp } from '../metrics/MetricHelp';
import { SpokenText } from '../metrics/SpokenText';
import { paths } from '../paths';
import { Button } from '../ui/Button';
import { PriorityBadge, TypeGlyph } from '../ui/IssueBadges';
import { DecisionQuestion } from './DecisionQuestion';
import { SectionTitle } from './Page';
import { type NamedProject, ProjectName } from './ProjectName';

/**
 * La File de décisions (bdesk-3e9.6, CONTEXT.md, ADR 0011), en tête de « À regarder » : les tickets À valider, du plus ancien au plus récent, chacun avec son
 * attente et ses preuves, et en tête le compte de tous les Projets suivis contre la Capacité de décision. Sur l'accueil, toutes les demandes ; sur la page d'un
 * Projet, les siennes, et à côté de leur compte celui de tous les Projets, nommé comme tel (jamais « 2 / 5 », comme si la capacité valait pour ce Projet seul).
 *
 * Ce que la page montre selon la réponse (`queueShown`) :
 * - aucun compte n'a pu être établi, d'aucun Projet : la file est indisponible, et rien ne dit zéro ;
 * - sur l'accueil, la phrase du Brief dit le compte ou ce qui manque ; la section ne vient qu'avec ses demandes détaillées ;
 * - sur la page d'un Projet qui n'a pas pu être lu, la file dit qu'il ne l'a pas été, avec le compte de tous les Projets ; d'un Projet lu qui n'a pas À valider, pas
 *   de file, la page d'avant (la Porte humaine saturée établie, même ailleurs, se lit alors parmi les Signaux) ;
 * - sinon la file, même vide (« Aucune validation en attente », seulement quand tout a été lu : une lecture partielle dit « au moins »).
 */

/** Ce que la page fait de la file : la montrer, dire qu'elle est indisponible, ou s'en passer (aucun Projet de la page n'a À valider). */
export type QueueShown = 'shown' | 'unavailable' | 'hidden';

export function queueShown(response: SignalsResponse, project: Project | undefined): QueueShown {
  const queue = response.decisionQueue;
  if (!queue) return 'hidden';
  if (queue.global.counted === 0 && queue.global.unreadable > 0) return 'unavailable';
  if (project !== undefined) return unreadHere(response, project) || queue.eligible.includes(project.id) ? 'shown' : 'hidden';
  return queue.eligible.length > 0 || queue.global.unreadable > 0 || queue.undetailed > 0 ? 'shown' : 'hidden';
}

/** Le Projet de la page n'a pas pu être lu : ni ses lignes ni ses Signaux ne sont là. */
const unreadHere = (response: SignalsResponse, project: Project) => response.unreadable.some(({ id }) => id === project.id);

/**
 * Un compte manque, ou un Projet de la page n'a pas pu être lu : rien de ce qui manque ne peut se dire absent. « Rien à regarder » serait un verdict rassurant (voir
 * `SignalGroups`).
 */
export const readsPartially = (response: SignalsResponse): boolean => response.unreadable.length > 0 || (response.decisionQueue?.global.unreadable ?? 0) > 0;

/** La file montrée porte un Signal : une Validation qui attend, marquée sur sa ligne, ou la Porte humaine saturée, dite dans son en-tête. */
export const queueCarriesSignal = (response: SignalsResponse, shown: QueueShown): boolean =>
  shown === 'shown' && Boolean(response.decisionQueue && (response.decisionQueue.global.state === 'over' || response.decisionQueue.items.some((item) => item.waitingValidation)));

/** La requête des Signaux, telle que l'en-tête de la file la lit : de quoi actualiser, et si la dernière relecture a échoué. */
export interface Refresh {
  refetch: () => unknown;
  isFetching: boolean;
  isRefetchError: boolean;
}

type SignalsLinkProps = Pick<LinkProps, 'to' | 'className' | 'children' | 'aria-describedby'> & {
  row?: { leftFromQueueRow: string } | { briefTarget: string };
};

/**
 * L’entrée des Signaux garde la ligne à retrouver par « Précédent », même après un rechargement sur le ticket
 * ou l’épisode. Un départ par une autre section efface cette ligne dans la même entrée. Sans ligne à inscrire
 * ni à effacer, le lien suit son cours normal.
 */
export function SignalsLink({ to, row, ...props }: SignalsLinkProps) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const open = async (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || !opensHere(event)) return;
    if (!row && typeof state?.briefTarget !== 'string' && typeof state?.leftFromQueueRow !== 'string') return;
    event.preventDefault();
    const kept = typeof state === 'object' && state !== null ? state : {};
    const from = { ...kept, leftFromQueueRow: undefined, briefTarget: undefined, ...row };
    await navigate({ pathname, search, hash }, { replace: true, state: from });
    await navigate(to, row ? { state: { returnTarget: from.briefTarget ?? from.leftFromQueueRow } } : undefined);
  };
  return <Link to={to} onClick={open} {...props} />;
}

/** Un départ connu depuis une autre section annule le précédent. Après un rechargement sur le ticket
 * ou l’épisode, ou par « Suivant » sans départ connu, seul l’état de l’entrée permet de retrouver la ligne. */
export function useSignalsReturn(field: 'leftFromQueueRow' | 'briefTarget') {
  const { key, state } = useLocation();
  const navigation = useNavigationType();
  const visits = useVisits();
  const last = visits?.get(key)?.returnTarget;
  const row: unknown = state?.[field];
  const back = navigation === 'POP' && (visits?.size ?? 0) > 1 && (last === undefined || last === row);
  const direct = navigation === 'PUSH' && field === 'briefTarget';
  return { key, target: (back || direct) && typeof row === 'string' ? row : undefined };
}

/** Seul un clic principal sans touche de modification quitte la page dans cet onglet. */
const opensHere = (event: MouseEvent<HTMLAnchorElement>) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

const rowKey = ({ project, ticket }: Pick<DecisionQueueItem, 'project' | 'ticket'>) => `${project}/${ticket.id}`;

/**
 * Le lien du ticket de la carte (« Ouvrir le ticket ») ou de la ligne (son titre) rend le focus à la demande entière, même quand elle a changé de place. Ce lien,
 * marqué `data-request-ticket`, et pas le premier de la demande : celui de la Barrière d'où part l'attente le précède.
 */
function focusRequest(slot: HTMLElement | null, row: string) {
  const request = slot?.querySelector(`[data-queue-row="${CSS.escape(row)}"]`);
  if (!request) return false;
  // Un retour vers les demandes suivantes doit rouvrir la liste avant d'y déplacer le focus.
  const list = request.closest('details');
  if (list) list.open = true;
  if (!focusElement(request.querySelector('a[data-request-ticket]'))) return false;
  revealOnReturn(request, 'nearest');
  return true;
}

function focusHeading(slot: Element, section: HTMLElement | null) {
  const zone = zoneOf(slot);
  const heading = section?.querySelector('h2') ?? (zone && titleOf(zone));
  if (!focusContainer(heading)) return focusContainer(zone);
  if (heading) revealOnReturn(heading, 'center');
  return true;
}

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
  // L'emplacement de la file, qui reste là qu'elle soit montrée ou non (`contents` : il ne dessine aucune boîte).
  const slotRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const shown = queueShown(response, project);
  const queue = shown === 'hidden' ? undefined : response.decisionQueue;
  const { key, target } = useSignalsReturn('leftFromQueueRow');
  // Le retour a été servi sur cette arrivée : une relecture des données qui remontre la file ne le sert pas de nouveau. Remis à zéro à chaque entrée.
  const served = useRef(false);

  // Ce qui a le focus dans la file et qu'une relecture retire ne le laisse jamais au corps de la page. Une ligne qui part (sa Décision est prise, ou la file devient
  // indisponible) le rend au titre de la file : c'est aussi ce que trouve le retour d'un Panneau quand la ligne d'où l'on venait, encore là dans le cache, disparaît à
  // l'arrivée des données fraîches. La file qui part tout entière (plus aucun Projet n'en a), avec « Actualiser » ou une ligne, le rend au titre de la page. La veille
  // porte sur l'emplacement, qui reste : la page qui part avec lui (un ticket qu'on ouvre, une autre page) n'est pas un retrait, et rien n'est rendu (`watchContent`).
  useEffect(() => {
    const slot = slotRef.current;
    if (slot === null) return undefined;
    return watchContent(slot, (from, gone) => {
      // Quand une ligne devient la carte ou l'inverse, son lien change mais la demande reste.
      const row = gone?.closest('[data-queue-row]')?.getAttribute('data-queue-row');
      return Boolean(row && focusRequest(slot, row)) || focusHeading(from, titleRef.current);
    });
  }, []);

  // Le retour à sa place, quand la page revient sur l'entrée d'où l'on était parti vers un ticket (voir `SignalsLink`), une fois par arrivée sur elle. Après le
  // Panneau, qui rend le focus en se fermant (au contenu principal : sa carte d'origine n'est pas là) : un effet qui suit le sien. Un retour vient d'une autre
  // entrée de ce document : la page rechargée sur cette entrée même (la première que l'application voit) n'y revient pas, elle est chargée à neuf. Le focus que
  // l'utilisateur a mis ailleurs n'est pas déplacé.
  useEffect(
    () => () => {
      served.current = false;
    },
    [key],
  );
  useEffect(() => {
    if (served.current) return;
    served.current = true;
    if (target === undefined) return;
    const main = document.querySelector('main');
    if (!focusIsAdrift() && document.activeElement !== main) return;
    const slot = slotRef.current;
    if (slot && !focusRequest(slot, target)) focusHeading(slot, titleRef.current);
  }, [key, target]);

  const local = project !== undefined;
  if (!queue || (!local && (shown !== 'shown' || queue.items.length === 0))) return <div ref={slotRef} className="contents" />;
  const { brief } = t.shell;
  const title = local ? text.title : brief.title;

  return (
    <div ref={slotRef} className={local ? 'contents' : 'brief-pair'}>
      <section aria-labelledby={titleId} data-decision-queue="" className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div ref={titleRef} className="flex min-h-6 min-w-0 flex-wrap items-center gap-1">
            <SectionTitle id={titleId}>{title}</SectionTitle>
            {!local ? (
              <span className="ml-2 wrap-anywhere rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
                {brief.requests(format.formatCount(queue.global.observed), queue.global.observed, queue.global.unreadable > 0)}
              </span>
            ) : null}
            <MetricHelp title={title} help={local ? text.help : `${text.title}. ${text.help}`} />
          </div>
          {local ? (
            <>
              {shown === 'unavailable' ? (
                <p className="wrap-anywhere text-ink-2">{text.unavailable}</p>
              ) : (
                <>
                  <LocalLoad queue={queue} unread={unreadHere(response, project)} />
                  <GlobalLoad load={queue.global} />
                </>
              )}
              <Freshness generatedAt={response.generatedAt} refresh={refresh} />
            </>
          ) : null}
        </div>
        {shown === 'shown' ? <Requests queue={queue} projects={projects} local={local} /> : null}
      </section>
      {!local && <QueueInsight queue={queue} />}
    </div>
  );
}

/**
 * Le compte du seul Projet de la page, à côté de celui de tous les Projets ; quand il n'a pas pu être lu, ce qu'on en sait : ses demandes comptées sans ligne, ou
 * qu'il n'a pas pu être lu en entier.
 */
function LocalLoad({ queue, unread }: { queue: DecisionQueue; unread: boolean }) {
  const { t } = useLanguage();
  const format = useFormat();
  const text = t.shell.decisionQueue;
  if (!unread) return <p className="wrap-anywhere font-medium text-ink">{text.local(format.formatCount(queue.items.length), queue.items.length)}</p>;
  return (
    <p className="wrap-anywhere font-medium text-ink">
      {queue.undetailed > 0 ? text.undetailed(format.formatCount(queue.undetailed), queue.undetailed) : text.unreadHere}
    </p>
  );
}

/** Le compte de tous les Projets suivis contre la capacité, dit en toutes lettres, avec ce qu'il dit de la porte et les Projets qui manquent. */
function GlobalLoad({ load }: { load: DecisionLoad }) {
  const { t } = useLanguage();
  const format = useFormat();
  const text = t.shell.decisionQueue;
  const partial = load.unreadable > 0;
  const observed = format.formatCount(load.observed);
  const capacity = format.formatCount(load.capacity);
  // Rien vu dans une lecture partielle : ce qui a été lu, pas « au moins 0 ».
  const count = !partial ? text.load(observed, load.observed, capacity) : load.observed === 0 ? text.noneRead(capacity) : text.loadAtLeast(observed, load.observed, capacity);
  return (
    <p data-decision-load={load.state} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-ink-2">
      <span className="wrap-anywhere">
        <span className="font-semibold text-ink">{text.allProjects}</span>
        {t.shell.signalsPage.separator}
        {count}
      </span>
      <LoadBadge state={load.state} />
      {partial ? <span className="wrap-anywhere">{text.unreadable(format.formatCount(load.unreadable), load.unreadable)}</span> : null}
    </p>
  );
}

export function LoadBadge({ state }: { state: DecisionLoad['state'] }) {
  const { t } = useLanguage();
  return (
    <span data-decision-load={state} className={cx(
      'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium',
      state === 'over' ? 'bg-(--peach) text-(--warn)' : 'bg-accent-soft text-accent',
    )}>
      {state === 'over' ? <TriangleAlert size={12} aria-hidden="true" /> : null}
      {t.shell.decisionQueue.states[state]}
    </span>
  );
}

/**
 * L'instant du calcul et de quoi actualiser ; si la dernière relecture a échoué, ce qui est affiché est le calcul d'avant, et la ligne le dit. Sans région d'annonce :
 * le bandeau de l'échec (`RefreshFailedBanner`) l'annonce déjà, une seconde voix le dirait deux fois.
 */
export function Freshness({ generatedAt, refresh, computed }: { generatedAt: string; refresh: Refresh; computed?: string }) {
  const { t } = useLanguage();
  const format = useFormat();
  const text = t.shell.decisionQueue;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
      <time dateTime={generatedAt}>{computed ?? text.computedAt(format.formatInstant(generatedAt))}</time>
      {refresh.isRefetchError ? (
        <p className="inline-flex items-center gap-1 wrap-anywhere text-ink">
          <TriangleAlert size={12} aria-hidden="true" className="shrink-0 text-danger" />
          {text.stale}
        </p>
      ) : null}
      {/* Pendant une relecture, le bouton ne la relance pas : il l'annulerait pour en lancer une autre. */}
      <Button variant="ghost" onClick={() => (refresh.isFetching ? undefined : void refresh.refetch())} aria-disabled={refresh.isFetching ? true : undefined} title={computed ? text.refresh : undefined} className="-ml-2 h-11 px-2 text-xs sm:h-8">
        <RefreshCw size={14} aria-hidden="true" className={cx(refresh.isFetching && 'motion-safe:animate-spin')} />
        <span className={computed ? 'sr-only' : undefined}>{text.refresh}</span>
      </Button>
    </div>
  );
}

/** Seules les demandes détaillées disent combien de temps elles attendent. Le total global peut en compter davantage. */
function QueueInsight({ queue }: { queue: DecisionQueue }) {
  const { t } = useLanguage();
  const words = t.shell.brief.attention;
  const { formatCount, formatPercent, formatDuration, spokenDuration } = useFormat();
  const heading = useId();
  const total = queue.items.length;
  const first = queue.items[0];
  if (!first) return null;
  const late = queue.items.filter((item) => item.waitingValidation).length;
  const share = late / total;
  const partial = queue.undetailed > 0 || queue.global.unreadable > 0;
  return (
    <section aria-labelledby={heading} className="flex min-w-0 flex-col gap-3">
      <div className="flex min-h-6 items-center">
        <SectionTitle id={heading}>{words.title}</SectionTitle>
      </div>
      <article className="brief-insight">
        <div>
          <p className="flex items-center gap-2 text-xs font-medium text-(--seed)">
            <Hourglass size={15} aria-hidden="true" />
            {words.source}
          </p>
          <h3>{words.question}</h3>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-4">
          <div className="brief-ring tnum">
            <svg aria-hidden="true" viewBox="0 0 110 110" fill="none" stroke="currentColor" strokeWidth="8" className="absolute inset-0 size-full -rotate-90">
              <circle cx="55" cy="55" r="49" opacity=".18" />
              {late > 0 && <circle cx="55" cy="55" r="49" strokeLinecap="round" pathLength="100" strokeDasharray={`${share * 100} 100`} />}
            </svg>
            {formatPercent(share, { precise: share > 0 && share < 1 })}
          </div>
          <p className="min-w-0 flex-1 basis-28 text-ui leading-relaxed text-(--faint)">
            <strong className="block font-semibold text-(--seed)">{words.count(formatCount(late), formatCount(total), late)}</strong>
            <SpokenText written={words.oldest(formatDuration(first.duration))} spoken={words.oldest(spokenDuration(first.duration))} />
            {partial && <span className="mt-1 block text-xs">{words.scope}</span>}
          </p>
        </div>
        <SignalsLink to={paths.global()} className="flex min-h-11 items-center justify-between gap-2 border-t border-white/20 pt-2 text-ui font-semibold text-(--seed) hover:underline">
          {words.explore}
          <ArrowUpRight size={17} aria-hidden="true" />
        </SignalsLink>
      </article>
    </section>
  );
}

function Requests({ queue, projects, local }: { queue: DecisionQueue; projects: NamedProject[]; local: boolean }) {
  const { t } = useLanguage();
  const { formatCount } = useFormat();
  const { brief, decisionQueue: text } = t.shell;
  const only = !local && queue.items.length === 1;
  const Wrapper = only ? 'div' : 'ol';
  const Row = only ? 'article' : 'li';
  if (!queue.items.length) return null;
  const initial = local ? queue.items : queue.items.slice(0, 2);
  const rest = local ? [] : queue.items.slice(2);

  function row(item: DecisionQueueItem, index: number) {
    const featured = !local && index === 0;
    return (
      <Row
        key={featured ? `featured:${rowKey(item)}` : rowKey(item)}
        data-queue-row={rowKey(item)}
        data-featured={featured ? '' : undefined}
        className={cx(
          'flex min-w-0 scroll-mt-20 scroll-mb-[calc(4rem+env(safe-area-inset-bottom))] flex-col md:scroll-mb-2',
          featured ? 'flex-1 justify-center gap-3 p-4 sm:p-5' : 'gap-1 px-4 py-3 sm:px-5',
        )}
      >
        <Request item={item} projects={projects} featured={featured} />
      </Row>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col rounded-2xl border border-line bg-panel shadow-panel">
      <Wrapper aria-label={only ? undefined : text.list} className="flex min-w-0 flex-1 flex-col divide-y divide-line">
        {initial.map(row)}
      </Wrapper>
      {rest.length > 0 && (
        <details className="group border-t border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 text-ui font-medium text-accent hover:underline sm:px-5">
            {brief.more(formatCount(rest.length), rest.length)}
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
          </summary>
          <ol start={initial.length + 1} className="divide-y divide-line border-t border-line">
            {rest.map((item, index) => row(item, index + initial.length))}
          </ol>
        </details>
      )}
    </div>
  );
}

interface RequestProps {
  item: DecisionQueueItem;
  projects: NamedProject[];
  featured: boolean;
}

/** La carte du Brief et les lignes de la file décrivent la même demande, à deux niveaux de lecture. */
function Request({ item, projects, featured }: RequestProps) {
  const { language, t } = useLanguage();
  const format = useFormat();
  const { decisionQueue: text, brief } = t.shell;
  const { ticket, sendBacks, decision } = item;
  const hasQuestion = decision && decision.source !== 'invalid';
  // Le lien du ticket, celui de la carte comme celui de la ligne : le retour sur la demande le retrouve par sa marque (`focusRequest`).
  const link = { to: paths.issue(item.project, ticket.id), row: { leftFromQueueRow: rowKey(item) }, 'data-request-ticket': '' };
  const titleId = useId();
  const origins = (['review', 'integration', 'validation'] as const).filter((origin) => sendBacks[origin] > 0);
  const evidence = [
    (featured ? brief : text).writtenIntent[item.writtenIntent],
    text.rounds(format.formatCount(item.reviewRounds), item.reviewRounds),
    text.sendBacks(origins.map((origin) => text.sendBackOrigin[origin](format.formatCount(sendBacks[origin])))),
    item.integrationObserved ? text.integration.observed : text.integration.notObserved,
  ];
  const states = [...(item.blocked ? [text.blocked] : []), ...item.signals.map((kind) => t.shell.signals.kinds[kind])];
  const other = states.length > 0 ? (
    <span className="font-medium text-ink">
      {text.otherSignals}
      {states.join(', ')}
    </span>
  ) : null;
  // Une seule étiquette pour l'âge et le dépassement, distingué aussi par le pictogramme et l'intitulé. Quand une Barrière humaine posait déjà la question au
  // passage À valider (`gate`, ADR 0011), l'attente part de la question et se dit « Vous attend » : « À valider depuis » dirait un séjour plus long que le vrai.
  const { gate } = item;
  const AgeIcon = item.waitingValidation ? ClockAlert : Clock;
  const instant = format.formatDateTime(item.since);
  const waiting = gate ? text.waitingSinceQuestion : text.waiting;
  const age = (
    <time
      dateTime={item.since}
      title={item.waitingValidation ? `${gate ? text.overdueSinceQuestion : text.overdue} · ${instant}` : instant}
      className={cx(
        // Dans une ligne, l'âge et la priorité gardent leur infobulle au-dessus du lien étendu.
        'relative z-1 inline-flex min-w-0 items-center gap-1 rounded-md wrap-anywhere',
        item.waitingValidation && 'bg-(--peach) text-(--warn)',
        featured ? 'px-2 py-1' : item.waitingValidation && 'px-2 py-0.5',
      )}
    >
      <AgeIcon size={featured ? 14 : 12} aria-hidden="true" className="shrink-0" />
      <span>
        <SpokenText written={waiting(format.formatDuration(item.duration))} spoken={waiting(format.spokenDuration(item.duration))} />
        {item.waitingValidation && <span className="sr-only">{brief.overdueSuffix}</span>}
      </span>
    </time>
  );
  // Le jour de la question (`askedAt`, celui de la Barrière, même quand l'attente est bornée plus tard), celui du passage À valider, et la Barrière, qui ouvre
  // son panneau comme sous « Questions bloquantes ». Dans une ligne, au-dessus du lien étendu, comme l'âge : ses dates gardent leur infobulle.
  const day = (iso: string) => format.formatDay(dayInZone(iso, browserTimeZone()));
  const question = gate ? (
    <span className="relative z-1 wrap-anywhere">
      <time dateTime={gate.askedAt} title={format.formatDateTime(gate.askedAt)}>
        {text.asked(day(gate.askedAt))}
      </time>
      {' · '}
      <time dateTime={gate.validationSince} title={format.formatDateTime(gate.validationSince)}>
        {text.validationSince(day(gate.validationSince))}
      </time>
      {' · '}
      <SignalsLink to={paths.issue(item.project, gate.id)} className="font-mono text-ink-3 hover:text-ink hover:underline">
        <span className="sr-only">{text.questionLink}</span> {gate.id}
      </SignalsLink>
    </span>
  ) : null;
  if (featured) {
    const icons = [FileText, MessageSquareText, RotateCcw, GitMerge];
    return (
      <>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-medium text-ink-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-accent-soft">
              <TypeGlyph type={ticket.type} size={16} />
            </span>
            <span className="min-w-0 wrap-anywhere text-ui font-semibold text-ink-2">
              <ProjectName id={item.project} projects={projects} />
            </span>
            <span className="min-w-0 wrap-anywhere font-mono">{ticket.id}</span>
            <PriorityBadge priority={ticket.priority} className="text-xs" />
          </div>
          {age}
        </div>
        {question ? <p className="text-xs text-ink-2">{question}</p> : null}
        <div>
          <h3 id={titleId} className={cx('wrap-anywhere font-semibold', hasQuestion
            ? 'text-ui text-ink-2'
            : 'max-w-[36ch] text-balance text-[clamp(1.125rem,2.23vw,1.4375rem)] leading-tight tracking-[-.035em] text-ink')}>
            <span className="sr-only">{typeMeta(ticket.type, language).label} </span>
            {ticketTitle(ticket, language)}
          </h3>
        </div>
        <DecisionQuestion item={item} featured />
        <ul aria-label={brief.evidence} className="order-last flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2 sm:order-none">
          {evidence.map((piece, i) => {
            const Icon = icons[i]!;
            return (
              <li key={i} className="inline-flex min-w-0 items-start gap-1.5 wrap-anywhere">
                <Icon size={14} aria-hidden="true" className={cx('mt-0.5 shrink-0', i === 0 && item.writtenIntent === 'present' ? 'text-(--green)' : 'text-ink-2')} />
                {piece}
              </li>
            );
          })}
        </ul>
        {other ? <p className="order-last wrap-anywhere text-xs sm:order-none">{other}</p> : null}
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
          <SignalsLink
            {...link}
            aria-describedby={titleId}
            className="inline-flex min-h-11 max-w-full items-center gap-2.5 self-start rounded-[.5625rem] bg-accent px-4 py-2 text-ui font-semibold text-accent-ink hover:underline sm:min-h-10"
          >
            {brief.open}
            <ArrowRight size={16} aria-hidden="true" />
          </SignalsLink>
        </div>
      </>
    );
  }
  return (
    <div className="relative flex min-w-0 items-center gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-(--lavender)">
        <TypeGlyph type={ticket.type} size={15} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
          <span className="wrap-anywhere">
            <ProjectName id={item.project} projects={projects} />
          </span>
          <span aria-hidden="true">·</span>
          {age}
          {question ? (
            <>
              <span aria-hidden="true">·</span>
              {question}
            </>
          ) : null}
        </p>
        <p className="min-w-0 wrap-anywhere">
          <span className="sr-only">{typeMeta(ticket.type, language).label} </span>
          <SignalsLink {...link} className="mr-2 text-sm font-semibold tracking-[-.02em] text-ink after:absolute after:inset-0 hover:underline">
            {ticketTitle(ticket, language)}
          </SignalsLink>
          <span className="mr-2 inline-block max-w-full align-baseline font-mono text-xs text-ink-3">{ticket.id}</span>
          <PriorityBadge priority={ticket.priority} className="relative z-1 text-xs" />
        </p>
        <DecisionQuestion item={item} />
        <p className="wrap-anywhere text-xs text-ink-2">
          {evidence.join(' · ')}
          {other ? <> · {other}</> : null}
        </p>
      </div>
      <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-ink-2" />
    </div>
  );
}
