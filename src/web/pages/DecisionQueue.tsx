import { ArrowRight, Clock, FileText, GitMerge, MessageSquareText, RefreshCw, RotateCcw, TriangleAlert } from 'lucide-react';
import { type MouseEvent, useEffect, useId, useRef } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router';
import { ticketTitle } from '../data/helpers';
import type { DecisionLoad, DecisionQueue, DecisionQueueItem, Project, SignalsResponse } from '../data/types';
import { typeMeta } from '../design/issue-palette';
import { useFormat, useLanguage } from '../i18n';
import { cx } from '../lib/cx';
import { useVisits } from '../issue/HistoryTrail';
import { focusContainer, focusElement, focusIsAdrift } from '../lib/focus';
import { titleOf, watchContent, zoneOf } from '../lib/zoneFocus';
import { MetricHelp } from '../metrics/MetricHelp';
import { SpokenText } from '../metrics/SpokenText';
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

/**
 * La ligne d'où l'on est parti vers le Panneau d'un ticket, écrite dans l'état de l'entrée d'historique de la page qu'on quitte (comme `openedFromCard` l'est dans
 * celle qu'ouvre une carte) : au retour sur cette entrée (« Retour » du navigateur, ou la fermeture du Panneau, qui revient d'autant d'entrées : un `POP`), le
 * focus revient sur le lien de cette ligne, ou sur le titre de la file si elle a disparu entre-temps. Le navigateur garde l'état d'une entrée d'un rechargement à
 * l'autre, et le rend à chaque retour sur elle (« Retour », « Suivant », « Retour ») ; une page chargée à neuf (adresse tapée, favori, onglet ouvert à côté) a une
 * entrée à elle, sans état : rien n'y revient. L'état d'une entrée vient du navigateur : on ne se fie pas à sa forme.
 */
const leftFromRow = (state: unknown, row: string) => ({ ...(typeof state === 'object' && state !== null ? state : {}), leftFromQueueRow: row });

/** La ligne que l'état de l'entrée dit avoir quittée (voir `leftFromRow`), ou `null`. */
function rowLeftFrom(state: unknown): string | null {
  const row = typeof state === 'object' && state !== null && 'leftFromQueueRow' in state ? state.leftFromQueueRow : null;
  return typeof row === 'string' ? row : null;
}

/** Un clic principal sans touche de modification : celui qui ouvre le Panneau dans l'onglet (les autres ouvrent un autre onglet ou une autre fenêtre). */
const opensHere = (event: MouseEvent<HTMLAnchorElement>) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

const rowKey = ({ project, ticket }: Pick<DecisionQueueItem, 'project' | 'ticket'>) => `${project}/${ticket.id}`;

/** Lors d'un Retour, le navigateur peut encore rétablir le défilement après le changement de focus. Respecter un focus déplacé entre-temps. */
function revealOnReturn(target: Element, block: ScrollLogicalPosition) {
  const focused = document.activeElement;
  target.scrollIntoView?.({ block });
  requestAnimationFrame(() => {
    if (document.activeElement === focused && target.isConnected) target.scrollIntoView?.({ block });
  });
}

/** Le lien de la carte ou de la ligne rend le focus à la demande entière, même quand elle a changé de place. */
function focusRequest(slot: HTMLElement | null, row: string) {
  const request = slot?.querySelector(`[data-queue-row="${CSS.escape(row)}"]`);
  if (!request || !focusElement(request.querySelector('a'))) return false;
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
  const { key, state } = useLocation();
  const navigation = useNavigationType();
  const visits = useVisits();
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

  // Le retour à sa place, quand la page revient sur l'entrée d'où l'on était parti vers un ticket (voir `leftFromRow`), une fois par arrivée sur elle. Après le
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
    const row = rowLeftFrom(state);
    if (row === null || navigation !== 'POP' || (visits?.size ?? 0) < 2) return;
    const main = document.querySelector('main');
    if (!focusIsAdrift() && document.activeElement !== main) return;
    const slot = slotRef.current;
    if (slot && !focusRequest(slot, row)) focusHeading(slot, titleRef.current);
  }, [key, state, navigation, visits]);

  const local = project !== undefined;
  if (!queue || (!local && (shown !== 'shown' || queue.items.length === 0))) return <div ref={slotRef} className="contents" />;
  const { brief } = t.shell;
  const title = local ? text.title : brief.title;

  return (
    <div ref={slotRef} className="contents">
      <section aria-labelledby={titleId} data-decision-queue="" className="flex flex-col gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div ref={titleRef} className="flex min-w-0 items-center gap-0.5">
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
      'inline-flex items-center gap-1 rounded-full border px-2 text-xs font-medium',
      state === 'over' ? 'border-danger/40 text-danger' : 'border-line-strong text-ink-2',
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
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const only = !local && queue.items.length === 1;
  const Wrapper = only ? 'div' : 'ol';
  const Row = only ? 'article' : 'li';
  if (!queue.items.length) return null;

  function openRequest(event: MouseEvent<HTMLAnchorElement>, item: DecisionQueueItem) {
    if (!opensHere(event)) return;
    // L'entrée qu'on quitte garde sa ligne, puis le Panneau s'ouvre dans l'entrée suivante : deux navigations, l'une après l'autre (lancée pendant la
    // première, la seconde l'interromprait, et l'entrée ne garderait rien).
    event.preventDefault();
    void (async () => {
      await navigate({ pathname, search, hash }, { replace: true, state: leftFromRow(state, rowKey(item)) });
      await navigate(paths.issue(item.project, item.ticket.id));
    })();
  }

  return (
    <Wrapper
      aria-label={only ? undefined : text.list}
      className={cx('flex min-w-0 flex-col divide-y divide-line border border-line bg-panel', local ? 'rounded-lg border-l-4 border-l-accent' : 'rounded-xl')}
    >
      {queue.items.map((item, index) => {
        const featured = !local && index === 0;
        return (
          <Row
            key={featured ? `featured:${rowKey(item)}` : rowKey(item)}
            data-queue-row={rowKey(item)}
            data-featured={featured ? '' : undefined}
            className={cx(
              // Au retour, garder la demande au-dessous du bandeau collant et, sur téléphone, au-dessus de la barre des onglets.
              'flex min-w-0 scroll-mt-14 scroll-mb-[calc(4rem+env(safe-area-inset-bottom))] flex-col md:scroll-mb-2',
              featured ? 'gap-2 p-3 sm:gap-3 sm:p-5' : 'gap-1 px-3 py-2.5',
            )}
          >
            <Request item={item} projects={projects} featured={featured} onOpen={(event) => openRequest(event, item)} />
          </Row>
        );
      })}
    </Wrapper>
  );
}

interface RequestProps {
  item: DecisionQueueItem;
  projects: NamedProject[];
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/** La carte du Brief et les lignes de la file décrivent la même demande, à deux niveaux de lecture. */
function Request({ item, projects, onOpen, featured }: RequestProps & { featured: boolean }) {
  const { language, t } = useLanguage();
  const format = useFormat();
  const { decisionQueue: text, brief } = t.shell;
  const { ticket, sendBacks } = item;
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
  const waiting = featured && item.waitingValidation ? brief.overdue : text.waiting;
  const age = <SpokenText written={waiting(format.formatDuration(item.duration))} spoken={waiting(format.spokenDuration(item.duration))} />;
  if (featured) {
    const icons = [FileText, MessageSquareText, RotateCcw, GitMerge];
    return (
      <>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-medium text-ink-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <TypeGlyph type={ticket.type} size={16} />
            <span className="min-w-0 wrap-anywhere font-bold text-accent">
              <ProjectName id={item.project} projects={projects} />
            </span>
            <span className="min-w-0 wrap-anywhere font-mono">{ticket.id}</span>
            <PriorityBadge priority={ticket.priority} className="text-xs" />
          </div>
          <time
            dateTime={item.since}
            title={format.formatDateTime(item.since)}
            className={cx('inline-flex min-w-0 items-center gap-1 rounded-md px-2 py-1 wrap-anywhere', item.waitingValidation ? 'bg-danger-soft text-danger' : 'bg-well')}
          >
            <Clock size={14} aria-hidden="true" className="shrink-0" />
            {age}
          </time>
        </div>
        <div>
          <h3 id={titleId} className="wrap-anywhere text-lg font-bold leading-tight tracking-tight text-ink sm:text-xl">
            <span className="sr-only">{typeMeta(ticket.type, language).label} </span>
            {ticketTitle(ticket, language)}
          </h3>
          <p className="mt-1 text-ui text-ink-2">{brief.questionMissing}</p>
        </div>
        <ul aria-label={brief.evidence} className="order-last flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2 sm:order-none">
          {evidence.map((piece, i) => {
            const Icon = icons[i]!;
            return (
              <li key={i} className="inline-flex min-w-0 items-start gap-1.5 wrap-anywhere">
                <Icon size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-3" />
                {piece}
              </li>
            );
          })}
        </ul>
        {other ? <p className="order-last wrap-anywhere text-xs sm:order-none">{other}</p> : null}
        <Link
          to={paths.issue(item.project, ticket.id)}
          onClick={onOpen}
          aria-describedby={titleId}
          className="inline-flex min-h-11 max-w-full items-center gap-2 self-start rounded-lg bg-accent px-4 py-2 text-ui font-semibold text-accent-ink hover:underline sm:min-h-9"
        >
          {brief.open}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </>
    );
  }
  return (
    <>
      {/* Le pictogramme hors du flux du texte, dans le retrait du paragraphe, en face de sa première ligne : il y reste quelle que soit la longueur du titre, même
          quand celui-ci commence par un mot plus long que la ligne (un chemin, une adresse), qu'un pictogramme dans le flux laissait seul sur la sienne. */}
      <p className="relative min-w-0 wrap-anywhere pl-[22px]">
        <TypeGlyph type={ticket.type} size={14} className="absolute left-0 top-[calc(0.5lh-7px)]" />
        <span className="sr-only">{typeMeta(ticket.type, language).label} </span>
        <Link to={paths.issue(item.project, ticket.id)} onClick={onOpen} className="mr-2 font-medium text-ink hover:underline">
          {ticketTitle(ticket, language)}
        </Link>
        <span className="mr-2 font-mono text-xs text-ink-3">{ticket.id}</span>
        <PriorityBadge priority={ticket.priority} className="text-xs" />
      </p>
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
        <span className="wrap-anywhere">
          <ProjectName id={item.project} projects={projects} />
        </span>
        <span aria-hidden="true">·</span>
        <time dateTime={item.since} title={format.formatDateTime(item.since)} className="inline-flex items-center gap-1">
          <Clock size={12} aria-hidden="true" className="shrink-0" />
          {age}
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
        {other ? <> · {other}</> : null}
      </p>
    </>
  );
}
