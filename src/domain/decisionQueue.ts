import type { DecisionLoadState, Issue, MetricsSendBackOrigin, WrittenIntentState } from '../shared/api';
import type { DecisionDeclaration } from './decision-input';
import { sinceLastReopening } from './decisions';
import { recordedTransitions, type StatusSnapshot, type TicketHistory } from './flow';
import type { MetricsInput, ProjectAnalysis, TrackedTicket } from './metrics';
import { isMeasured } from './measured';
import { reviewOf } from './review';
import { HUMAN_GATE_TOLERANCE, type Signal, type SignalTicket, type ValidationWait, validationWaitOf, WAITING_VALIDATION_AFTER } from './signals';

/**
 * File de décisions, Capacité de décision et Porte humaine saturée (bdesk-3e9.6, CONTEXT.md, ADR 0011). Du code pur : le service des Signaux le compose avec
 * les analyses des Projets de la requête (les lignes) et avec un résumé de l'état courant des autres (leur seul compte, `awaitingValidationCountOf`).
 */

/** La Capacité de décision quand l'utilisateur n'en fixe pas (CONTEXT.md) : elle ne se tire pas de l'historique. */
export const DEFAULT_DECISION_CAPACITY = 5;

/** Le statut d'un ticket qui attend l'utilisateur (ADR 0007). */
const AWAITING = 'awaiting_human';

/** Les autres Signaux d'un ticket que sa ligne nomme : ceux qui désignent un ticket, sauf la Validation qui attend, que la ligne marque elle-même. */
export type QueueSignalKind = Exclude<Extract<Signal, { ticket: SignalTicket }>['kind'], 'waitingValidation'>;

/** La dernière question pertinente peut différer de la Barrière qui a fait commencer l’attente (ADR 0020). */
export type DecisionQuestion = DecisionDeclaration | { source: 'barrier'; id: string; question: string; requestedAt: string };
type QueueProject = MetricsInput & { questions?: ReadonlyMap<string, DecisionQuestion> };

/** Une demande de la File de décisions : un ticket À valider, son attente et ses preuves. Instants et durées en ms. */
export interface DecisionRequest {
  project: string;
  ticket: SignalTicket;
  decision?: DecisionQuestion;
  /**
   * Le début de son attente (`validationWaitOf`) : son entrée dans le séjour courant À valider, la date de son statut courant ; ou, quand une Barrière humaine
   * posait déjà la question, le début de ce maintien, borné à la dernière sortie d'À valider et à la dernière Réouverture (`gate`).
   */
  since: number;
  /**
   * La Barrière humaine dont part l'attente, le jour où elle a posé la question (`askedAt`, jamais borné) et l'entrée dans le séjour courant À valider ; absente
   * quand l'attente part de cette entrée.
   */
  gate?: ValidationWait['gate'];
  /** La Durée écoulée continue depuis `since`, à l'instant du calcul ; nulle, jamais négative, pour un début daté après cet instant. */
  duration: number;
  /** Validation qui attend : plus de 24 heures (`WAITING_VALIDATION_AFTER`), 24 heures pile ne suffisent pas. */
  waitingValidation: boolean;
  /** Intention écrite, au premier démarrage (`TrackedTicket.writtenIntent`) : inconnue quand l'historique ne la dit pas, jamais absente pour autant. */
  writtenIntent: WrittenIntentState;
  /** Tours de relecture de la tentative en cours : depuis la dernière Réouverture, ou la création (`sinceLastReopening`). */
  reviewRounds: number;
  /** Retours de la tentative en cours, par origine. */
  sendBacks: Record<MetricsSendBackOrigin, number>;
  /** Un passage En intégration observé dans la tentative en cours. Il ne prouve ni un test réussi ni une CI verte. */
  integrationObserved: boolean;
  /** En Blocage au Dernier commit : il attend aussi une dépendance. */
  blocked: boolean;
  /** Ses autres Signaux, dans l'ordre de la page (`signals` : celui de `signalsOf`). */
  signals: QueueSignalKind[];
}

/** Le statut courant d'un ticket mesuré, au Dernier commit : le dernier de sa chronologie, quelle que soit l'heure du calcul. */
const currentStep = (ticket: TrackedTicket) => ticket.timeline.steps.at(-1);

const isAwaiting = (ticket: TrackedTicket) => currentStep(ticket)?.status === AWAITING;

type Change = Pick<StatusSnapshot, 'at' | 'order'>;
type HumanBarrier = { opened: Change; closed?: Change; reason?: string };

const compareChanges = (a: Change, b: Change) => a.at.getTime() - b.at.getTime() || (a.order ?? 0) - (b.order ?? 0);
const later = (a: Change, b: Change) => compareChanges(a, b) < 0 ? b : a;

/** Les déclarations priment, même illisibles. Pour le repli (ADR 0020), deux commits peuvent prouver un maintien
 * sans durée mesurable. On lit donc les changements eux-mêmes, avant leur réduction en intervalles pour l’âge. */
export function decisionQuestionsOf(
  analysis: ProjectAnalysis, current: ReadonlyMap<string, Issue>, history: readonly TicketHistory[], declarations?: ReadonlyMap<string, DecisionDeclaration>,
): ReadonlyMap<string, DecisionQuestion> {
  const questions = new Map<string, DecisionQuestion>(declarations);
  const awaiting = new Map<string, number>();
  for (const ticket of analysis.tickets) {
    const entry = currentStep(ticket);
    if (entry?.status === AWAITING && !questions.has(ticket.id)) awaiting.set(ticket.id, entry.at);
  }
  if (!awaiting.size) return questions;

  const barriers = new Map<string, HumanBarrier>();
  for (const { id, statusSnapshots } of history) {
    const gate = current.get(id)?.gate;
    if (gate?.awaits !== 'human') continue;
    const transitions = recordedTransitions(statusSnapshots);
    const opened = sinceLastReopening(transitions)[0];
    const last = transitions.at(-1);
    if (opened && opened.status !== 'closed') {
      barriers.set(id, { opened, closed: last?.status === 'closed' ? last : undefined, reason: gate.reason });
    }
  }
  if (!barriers.size) return questions;
  for (const ticket of history) {
    const entry = awaiting.get(ticket.id);
    if (entry === undefined || !ticket.dependencies.length) continue;
    const hold = latestHold(ticket, entry, barriers);
    const question = hold && barriers.get(hold.gate)?.reason;
    if (hold && question) questions.set(ticket.id, { source: 'barrier', id: hold.gate, question, requestedAt: hold.from.at.toISOString() });
  }
  return questions;
}

function latestHold(ticket: TicketHistory, entry: number, barriers: ReadonlyMap<string, HumanBarrier>) {
  const steps = recordedTransitions(ticket.statusSnapshots);
  const created = steps[0];
  if (!created) return;
  const boundary = steps.findLast((_, index) => {
    const previous = steps[index - 1]?.status;
    return previous === AWAITING || previous === 'closed';
  });
  let latest: { gate: string; from: Change } | undefined;
  for (const link of ticket.dependencies) {
    if (link.type !== 'blocks') continue;
    const gate = barriers.get(link.target);
    if (!gate) continue;
    const { opened, closed } = gate;
    // Un retrait avant la clôture libère ce ticket sans lever la Barrière pour les autres.
    if (link.removedAt && (!closed || compareChanges({ at: link.removedAt, order: link.removedOrder }, closed) < 0)) continue;
    // Un lien neuf peut rejoindre une Barrière déjà ouverte. Rouvrir le ticket seul ne renouvelle pas un ancien lien.
    const relation = later(opened, { at: link.addedAt, order: link.addedOrder });
    if (boundary && compareChanges(relation, boundary) < 0) continue;
    const from = later(relation, created);
    if (closed && (compareChanges(from, closed) >= 0 || Math.abs(closed.at.getTime() - entry) > HUMAN_GATE_TOLERANCE)) continue;
    if (!latest || (compareChanges(from, latest.from) || byCodeUnits(latest.gate, link.target)) > 0) {
      latest = { gate: link.target, from };
    }
  }
  return latest;
}

/**
 * Un Projet a une File de décisions s'il a À valider, déclaré ou porté par un de ses tickets, à quelque moment de son historique (`ProjectAnalysis.handoff`) :
 * la règle du Coût d'attention et des Livraisons sans Feu vert. Ailleurs, aucun ticket ne peut attendre l'utilisateur, et une file vide ne dirait que cela.
 */
export const hasDecisionQueue = (analysis: ProjectAnalysis): boolean => analysis.handoff.includes(AWAITING);

/** Le nombre de tickets À valider d'un Projet, lu dans son analyse : ses tickets mesurés dont le statut courant est À valider. */
export const awaitingValidationCount = (analysis: ProjectAnalysis): number => analysis.tickets.filter(isAwaiting).length;

/**
 * Le même compte, lu dans les tickets du Projet au Dernier commit (ceux du tableau) : le résumé léger d'un Projet hors de la requête, dont on ne lit pas
 * l'historique. Les deux lectures comptent les mêmes tickets, puisque la chronologie d'un ticket finit sur son statut au Dernier commit.
 */
export const awaitingValidationCountOf = (issues: readonly Pick<Issue, 'type' | 'status'>[]): number =>
  issues.filter((issue) => isMeasured(issue) && issue.status === AWAITING).length;

const WRITTEN_INTENT: Record<'true' | 'false' | 'null', WrittenIntentState> = { true: 'present', false: 'absent', null: 'unknown' };

/**
 * La File de décisions des Projets à `now` : leurs tickets À valider, de l'attente la plus ancienne à la plus récente ; à égalité, par identifiant de Projet puis
 * de ticket (deux Projets peuvent avoir le même), comparés unité par unité (`byCodeUnits`). `signals` : les Signaux de ces Projets au même instant (`signalsOf`),
 * dont chaque ligne nomme ceux de son ticket. L'attente est celle de la Validation qui attend (`validationWaitOf`) : même début, même seuil.
 *
 * Le début d'une attente est toujours connu : un ticket mesuré a au moins son statut de création, et son statut courant est daté. Un statut daté après
 * `now` (un commit tombé pendant le calcul, une horloge qui a reculé) donne une attente nulle, sans remontée à une Barrière humaine : la ligne vient en dernier,
 * sans marque, et le Signal, qui ne voit pas encore ce statut, se tait aussi.
 */
export function decisionQueueOf(projects: readonly QueueProject[], signals: readonly Signal[], now: number): DecisionRequest[] {
  const others = new Map<string, QueueSignalKind[]>();
  for (const signal of signals) {
    if (!('ticket' in signal) || signal.kind === 'waitingValidation') continue;
    const key = `${signal.project}\0${signal.ticket.id}`;
    others.set(key, [...(others.get(key) ?? []), signal.kind]);
  }
  return projects
    .flatMap(({ id: project, analysis, questions }) =>
      analysis.tickets.flatMap((ticket): DecisionRequest[] => {
        // Son statut au Dernier commit, quelle que soit l'heure du calcul : la règle du compte (`isAwaiting`).
        const wait = validationWaitOf(ticket, ticket.timeline.steps, now);
        if (wait === null) return [];
        const duration = Math.max(0, now - wait.since);
        const attempt = sinceLastReopening(ticket.timeline.steps);
        const { rounds, sendBacks } = reviewOf(attempt, analysis.declaredStatuses);
        const decision = questions?.get(ticket.id);
        return [{
          project,
          ticket: { id: ticket.id, title: ticket.title, type: ticket.type, priority: ticket.priority },
          ...(decision ? { decision } : {}),
          ...wait,
          duration,
          waitingValidation: duration > WAITING_VALIDATION_AFTER,
          writtenIntent: WRITTEN_INTENT[String(ticket.writtenIntent) as keyof typeof WRITTEN_INTENT],
          reviewRounds: rounds,
          sendBacks,
          integrationObserved: attempt.some(({ status }) => status === 'in_integration'),
          blocked: ticket.timeline.blockages.some(([, end]) => end === Number.POSITIVE_INFINITY),
          signals: others.get(`${project}\0${ticket.id}`) ?? [],
        }];
      }),
    )
    .sort((a, b) => a.since - b.since || byCodeUnits(a.project, b.project) || byCodeUnits(a.ticket.id, b.ticket.id));
}

/**
 * Deux identifiants comparés unité par unité, comme `bySeverity` (`signals.ts`) : un ordre total, que ni la locale du serveur ni une comparaison « numérique »
 * ne rendent ambigu (`'at-01'` et `'at-1'` y sont égaux) : deux lignes distinctes ont toujours le même ordre.
 */
const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Ce que dit le compte tous Projets contre la Capacité de décision. Plus de tickets À valider que la capacité, c'est la Porte humaine saturée (`over`), certaine
 * même quand un Projet n'a pas pu être lu : le compte vu la dépasse déjà. Sinon, une lecture incomplète ne dit rien (`unknown`) : jamais de verdict rassurant.
 */
export function decisionLoadState(observed: number, capacity: number, complete: boolean): DecisionLoadState {
  if (observed > capacity) return 'over';
  if (!complete) return 'unknown';
  return observed === capacity ? 'at' : 'under';
}
