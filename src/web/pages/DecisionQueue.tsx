import { Clock, RefreshCw, TriangleAlert } from 'lucide-react';
import { type MouseEvent, useEffect, useId, useRef } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router';
import { ticketTitle } from '../data/helpers';
import type { DecisionLoad, DecisionQueue, DecisionQueueItem, Project, SignalsResponse } from '../data/types';
import { typeMeta } from '../design/issue-palette';
import { useFormat, useLanguage } from '../i18n';
import { cx } from '../lib/cx';
import { focusContainer, focusElement, focusIsAdrift } from '../lib/focus';
import { titleOf, watchContent, zoneOf } from '../lib/zoneFocus';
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
 * - aucun compte n'a pu être établi, d'aucun Projet : la file est indisponible, et rien ne dit zéro ;
 * - sur l'accueil, la file dès qu'un Projet en a une, qu'un compte manque (l'état est alors inconnu, et la page ne le tait pas) ou que des demandes sont
 *   comptées sans ligne ; sinon pas de file, la page d'avant ;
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
interface Refresh {
  refetch: () => unknown;
  isFetching: boolean;
  isRefetchError: boolean;
}

/**
 * La ligne d'où l'on est parti vers le Panneau d'un ticket, et l'entrée d'historique de la page qui la montrait : au retour sur cette entrée (« Retour » du
 * navigateur, ou la fermeture du Panneau, qui revient d'autant d'entrées : un `POP`), le focus revient sur le lien de cette ligne, ou sur le titre de la file si
 * elle a disparu entre-temps. Une seule à la fois, dans le stockage de la session de l'onglet : un rechargement pendant le Panneau ne l'efface pas, et l'entrée
 * d'historique garde sa clé d'un rechargement à l'autre. Ce qu'on y relit vient du navigateur : on ne se fie pas à sa forme.
 */
const LEFT_FROM = 'throughline.decisionQueue.leftFrom';

function rememberRow(key: string, row: string): void {
  try {
    sessionStorage.setItem(LEFT_FROM, JSON.stringify({ key, row }));
  } catch {
    // Stockage refusé : le retour ne retrouvera pas la ligne, et le focus reste où le Panneau le rend.
  }
}

/** La ligne d'où l'on était parti de l'entrée `key`, retirée du stockage : un retour ne la sert qu'une fois. `null` sans ligne, ou pour une autre entrée. */
function takeRow(key: string): string | null {
  let stored: unknown;
  try {
    stored = JSON.parse(sessionStorage.getItem(LEFT_FROM) ?? 'null');
  } catch {
    return null;
  }
  if (typeof stored !== 'object' || stored === null || !('key' in stored) || !('row' in stored) || stored.key !== key) return null;
  try {
    sessionStorage.removeItem(LEFT_FROM);
  } catch {
    // Rien à oublier : le stockage est refusé.
  }
  return typeof stored.row === 'string' ? stored.row : null;
}

/** Un clic principal sans touche de modification : celui qui ouvre le Panneau dans l'onglet (les autres ouvrent un autre onglet ou une autre fenêtre). */
const opensHere = (event: MouseEvent<HTMLAnchorElement>) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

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
  // L'emplacement de la file, qui reste là qu'elle soit montrée ou non (`contents` : il ne dessine aucune boîte).
  const slotRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const shown = queueShown(response, project);
  const queue = shown === 'hidden' ? undefined : response.decisionQueue;
  const { key } = useLocation();
  const navigation = useNavigationType();

  // Ce qui a le focus dans la file et qu'une relecture retire ne le laisse jamais au corps de la page. Une ligne qui part (sa Décision est prise, ou la file devient
  // indisponible) le rend au titre de la file : c'est aussi ce que trouve le retour d'un Panneau quand la ligne d'où l'on venait, encore là dans le cache, disparaît à
  // l'arrivée des données fraîches. La file qui part tout entière (plus aucun Projet n'en a), avec « Actualiser » ou une ligne, le rend au titre de la page. La veille
  // porte sur l'emplacement, qui reste : la page qui part avec lui (un ticket qu'on ouvre, une autre page) n'est pas un retrait, et rien n'est rendu (`watchContent`).
  useEffect(() => {
    const slot = slotRef.current;
    if (slot === null) return undefined;
    return watchContent(slot, (from) => {
      const queueTitle = titleRef.current?.querySelector('h2') ?? null;
      if (queueTitle?.isConnected) return focusContainer(queueTitle);
      const zone = zoneOf(from);
      return (zone !== null && focusContainer(titleOf(zone))) || focusContainer(zone);
    });
  }, []);

  // Le retour à sa place, quand la page revient sur l'entrée d'où l'on était parti vers un ticket (voir `LEFT_FROM`). Après le Panneau, qui rend le focus en se
  // fermant (au contenu principal : sa carte d'origine n'est pas là) : un effet qui suit le sien. Le focus que l'utilisateur a mis ailleurs n'est pas déplacé.
  useEffect(() => {
    if (shown !== 'shown') return;
    const row = takeRow(key);
    if (row === null || navigation !== 'POP') return;
    const main = document.querySelector('main');
    if (!focusIsAdrift() && document.activeElement !== main) return;
    const link = slotRef.current?.querySelector(`[data-queue-row="${CSS.escape(row)}"] a`) ?? null;
    // La ligne entière à l'écran, pas seulement son titre : son attente et ses preuves sont ce qu'on revient lire.
    if (focusElement(link)) link?.closest('li')?.scrollIntoView?.({ block: 'nearest' });
    else focusContainer(titleRef.current?.querySelector('h2') ?? null);
  }, [shown, key, navigation]);

  const local = project !== undefined;
  if (!queue) return <div ref={slotRef} className="contents" />;

  return (
    <div ref={slotRef} className="contents">
      <section aria-labelledby={titleId} data-decision-queue="" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <div ref={titleRef} className="flex min-w-0 items-center gap-0.5">
            <SectionTitle id={titleId}>{text.title}</SectionTitle>
            <MetricHelp title={text.title} help={text.help} />
          </div>
          {shown === 'unavailable' ? (
            <p className="wrap-anywhere text-ink-2">{text.unavailable}</p>
          ) : (
            <>
              {local ? <LocalLoad queue={queue} unread={unreadHere(response, project)} /> : null}
              <GlobalLoad load={queue.global} />
              {!local && queue.undetailed > 0 ? <p className="wrap-anywhere text-ink-2">{text.undetailed(format.formatCount(queue.undetailed), queue.undetailed)}</p> : null}
            </>
          )}
          <Freshness generatedAt={response.generatedAt} refresh={refresh} />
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

/**
 * L'instant du calcul et de quoi actualiser ; si la dernière relecture a échoué, ce qui est affiché est le calcul d'avant, et la ligne le dit. Sans région d'annonce :
 * le bandeau de l'échec (`RefreshFailedBanner`) l'annonce déjà, une seconde voix le dirait deux fois.
 */
function Freshness({ generatedAt, refresh }: { generatedAt: string; refresh: Refresh }) {
  const { t } = useLanguage();
  const format = useFormat();
  const text = t.shell.decisionQueue;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
      <time dateTime={generatedAt}>{text.computedAt(format.formatInstant(generatedAt))}</time>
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
  const { key } = useLocation();
  if (queue.items.length === 0) {
    // Vide et mesurée : tout a été lu, et tout ce qui est compté a sa ligne. Une lecture partielle ne dit pas « aucune » (l'en-tête dit « au moins »), ni une
    // file dont des demandes sont comptées sans ligne (l'en-tête le dit) ; la page d'un Projet a dit son propre compte.
    return local || queue.global.unreadable > 0 || queue.undetailed > 0 ? null : <p className="text-ink-2">{text.empty}</p>;
  }
  return (
    <ol aria-label={text.list} className="flex flex-col divide-y divide-line rounded-lg border border-line border-l-4 border-l-accent bg-panel">
      {queue.items.map((item) => (
        <li key={rowKey(item)} data-queue-row={rowKey(item)} className="flex min-w-0 flex-col gap-1 px-3 py-2.5">
          <Request
            item={item}
            projects={projects}
            onOpen={(event) => {
              if (opensHere(event)) rememberRow(key, rowKey(item));
            }}
          />
        </li>
      ))}
    </ol>
  );
}

/** Une demande : son titre (le lien vers son Panneau), son identifiant et sa priorité ; son Projet et son attente ; ses preuves et ses autres états, en toutes lettres. */
function Request({ item, projects, onOpen }: { item: DecisionQueueItem; projects: NamedProject[]; onOpen: (event: MouseEvent<HTMLAnchorElement>) => void }) {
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
      {/* Un seul flux de texte, pas une rangée flexible : le pictogramme reste sur la première ligne du titre, quelle que soit sa longueur. */}
      <p className="min-w-0 wrap-anywhere">
        <TypeGlyph type={ticket.type} size={14} className="mr-2 inline align-[-0.125em]" />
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
