import { calendarElapsed } from './calendar';
import { sinceLastReopening } from './decisions';
import { type Drift, driftsOf } from './drift';
import { STAGNANT_READY_AFTER } from './health';
import { type MetricsInput, percentile, type ProjectAnalysis, type TrackedTicket } from './metrics';
import { reviewOf } from './review';
import { risingStockAt } from './risingStock';
import { stalledFlowAt } from './stalledFlow';
import { type HumanGateHold, isWorking, type Step } from './timeline';

const DAY = 86_400_000;

/** Un Blocage dont la phase en cours de travail dure plus que cela est long : plus de 3 jours de Durée écoulée, pas 3 jours pile. */
export const LONG_BLOCKAGE_AFTER = 3 * DAY;
/** Un ticket À valider qui attend depuis plus que cela (`validationWaitOf`) est une Validation qui attend : plus de 24 heures de Durée écoulée, pas 24 heures pile. */
export const WAITING_VALIDATION_AFTER = DAY;
/**
 * L'écart toléré entre deux maintiens par une Barrière humaine qui se relaient, ou entre la levée d'une Barrière et l'entrée À valider qu'elle précède
 * (`validationWaitOf`) : deux commandes d'un même relais, 1,1 s d'écart dans le cas observé. Au-delà, la question a pu recevoir sa réponse et le travail reprendre.
 */
export const HUMAN_GATE_TOLERANCE = 60_000;
/** Un ticket non fermé qui a subi au moins ce nombre de Retours est une Boucle de Retours. */
export const SEND_BACK_LOOP_FROM = 3;
/** Le WIP habituel se lit sur les relevés des 90 derniers jours, un toutes les 24 heures, à la même heure que maintenant. */
const WIP_SAMPLES = 90;
/** Sous ce nombre de relevés, on ne sait pas ce qui est habituel. */
const MIN_WIP_SAMPLES = 14;

/** Le ticket qu'un Signal désigne, tel que la page le nomme. */
export interface SignalTicket {
  id: string;
  title: string;
  type: string;
  priority: number;
}

/** Une situation en cours qui mérite d'être regardée maintenant (voir « Signal » dans CONTEXT.md). Instants et durées en ms. */
export type Signal =
  | ({ kind: 'drift'; project: string; ticket: SignalTicket } & Drift)
  | {
      kind: 'longBlockage';
      project: string;
      ticket: SignalTicket;
      /** Le début de la phase en cours de travail du Blocage. */
      since: number;
      duration: number;
    }
  | {
      kind: 'stagnantReady';
      project: string;
      ticket: SignalTicket;
      /** Depuis quand il est Prêt : création, fin de son Blocage, retour à ouvert ou Réouverture. */
      since: number;
      /** Âge calendaire, dans le fuseau de l'utilisateur. */
      age: number;
    }
  | ({
      kind: 'waitingValidation';
      project: string;
      ticket: SignalTicket;
      duration: number;
    } & ValidationWait)
  | {
      kind: 'sendBackLoop';
      project: string;
      ticket: SignalTicket;
      /** Ses Retours, toutes origines confondues, sur tout son historique (ceux d'avant une Réouverture compris). */
      sendBacks: number;
    }
  | {
      kind: 'unusualWip';
      project: string;
      wip: number;
      /** Le P85 du WIP quotidien des 90 derniers jours, que `wip` dépasse. */
      threshold: number;
    }
  | {
      kind: 'stalledFlow';
      project: string;
      /** Ses Prêts à `now`. */
      ready: number;
      /** Sa dernière Transition, tous tickets confondus. */
      since: number;
      duration: number;
    }
  | {
      kind: 'risingStock';
      project: string;
      /** Son Stock au début de la première des 3 dernières semaines pleines, puis à la fin de chacune. */
      stock: number[];
      /** Le début de la première de ces semaines : minuit du lundi, dans le fuseau de l'utilisateur. */
      since: number;
    };

export interface SignalsOptions {
  now: number;
  /** Fuseau IANA de l'utilisateur : celui de l'Âge calendaire d'un Prêt et des semaines du Stock en hausse. */
  timeZone: string;
}

/** Les Signaux des Projets à l'instant `now`. */
export function signalsOf(projects: MetricsInput[], { now, timeZone }: SignalsOptions): Signal[] {
  const drifts = projects.flatMap((project) => {
    const byId = driftsOf(project.analysis, now);
    return project.analysis.tickets.flatMap((ticket): Signal[] => {
      const drift = byId.get(ticket.id);
      return drift ? [{ kind: 'drift', project: project.id, ticket: named(ticket), ...drift }] : [];
    });
  });
  const longBlockages = projects.flatMap((project) =>
    project.analysis.tickets.flatMap((ticket): Signal[] => {
      const since = workingBlockageSince(ticket, now);
      if (since === null || now - since <= LONG_BLOCKAGE_AFTER) return [];
      return [{ kind: 'longBlockage', project: project.id, ticket: named(ticket), since, duration: now - since }];
    }),
  );
  const stagnantReadies = projects.flatMap((project) =>
    project.analysis.tickets.flatMap((ticket): Signal[] => {
      const segment = currentSegment(ticket, now);
      if (segment?.column !== 'ready') return [];
      const age = calendarElapsed(segment.from, now, timeZone);
      return age > STAGNANT_READY_AFTER ? [{ kind: 'stagnantReady', project: project.id, ticket: named(ticket), since: segment.from, age }] : [];
    }),
  );
  const unusualWips = projects.flatMap((project): Signal[] => {
    const threshold = usualWip(project.analysis, now);
    const wip = wipAt(project.analysis, now);
    return threshold !== null && wip > threshold ? [{ kind: 'unusualWip', project: project.id, wip, threshold }] : [];
  });
  const stalledFlows = projects.flatMap((project): Signal[] => {
    const stalled = stalledFlowAt(project.analysis, now);
    return stalled ? [{ kind: 'stalledFlow', project: project.id, ...stalled, duration: now - stalled.since }] : [];
  });
  const risingStocks = projects.flatMap((project): Signal[] => {
    const rising = risingStockAt(project.analysis, now, timeZone);
    return rising ? [{ kind: 'risingStock', project: project.id, ...rising }] : [];
  });
  const waitingValidations = projects.flatMap((project) =>
    project.analysis.tickets.flatMap((ticket): Signal[] => {
      const wait = validationWaitOf(ticket, stepsUntil(ticket, now), now);
      if (wait === null || now - wait.since <= WAITING_VALIDATION_AFTER) return [];
      return [{ kind: 'waitingValidation', project: project.id, ticket: named(ticket), ...wait, duration: now - wait.since }];
    }),
  );
  // Les Retours se comptent sur tout l'historique (la règle de `reviewOf`) : le glossaire ne borne pas « a subi au moins 3 Retours » à la dernière
  // Réouverture, et un ticket rouvert garde ceux d'avant, comme les mesures de relecture.
  const sendBackLoops = projects.flatMap((project) =>
    project.analysis.tickets.flatMap((ticket): Signal[] => {
      const steps = stepsUntil(ticket, now);
      if (steps.at(-1)?.status === 'closed') return [];
      const { review, integration, validation } = reviewOf(steps, project.analysis.declaredStatuses).sendBacks;
      const sendBacks = review + integration + validation;
      return sendBacks >= SEND_BACK_LOOP_FROM ? [{ kind: 'sendBackLoop', project: project.id, ticket: named(ticket), sendBacks }] : [];
    }),
  );
  return [...drifts, ...longBlockages, ...stagnantReadies, ...unusualWips, ...stalledFlows, ...risingStocks, ...waitingValidations, ...sendBackLoops].sort(bySeverity);
}

/** Les statuts datés du ticket jusqu'à `now` : le Dernier commit, tel que les Signaux le lisent. */
const stepsUntil = (ticket: TrackedTicket, now: number) => ticket.timeline.steps.filter((step) => step.at <= now);

/**
 * L'attente d'un ticket À valider (CONTEXT.md, File de décisions et Validation qui attend, ADR 0011). Instants en ms.
 */
export interface ValidationWait {
  /** Son début : l'entrée dans le séjour courant À valider, ou la question d'une Barrière humaine, bornée (`validationWaitOf`). Celui de sa durée et de l'ordre. */
  since: number;
  /**
   * Présent seulement quand l'attente part d'une Barrière humaine : son identifiant ; `askedAt`, le jour où elle a posé la question à ce ticket, le début de son
   * maintien (`HumanGateHold.from`, postérieur à la création de la Barrière si la dépendance a été posée plus tard ou la Barrière rouverte), jamais borné, et plus ancien que `since` quand l'attente est bornée ; `validationSince`, l'entrée dans le séjour courant À valider.
   */
  gate?: { id: string; askedAt: number; validationSince: number };
}

/**
 * Le début de l'attente à `now` d'un ticket dont le dernier statut de `steps` est À valider ; null sinon. `steps` : ses statuts datés (`TicketTimeline.steps`),
 * jusqu'au Dernier commit qu'on lit : tous pour la File de décisions, ceux d'avant l'instant du calcul pour la Validation qui attend (`stepsUntil`). Le statut seul
 * compte : un ticket À valider en Blocage attend tout autant l'utilisateur.
 *
 * E, l'entrée dans le séjour courant À valider, est la date du dernier statut : deux statuts qui se suivent ne se répètent jamais (`recordedTransitions`).
 * Quand une Barrière humaine posait déjà la question, l'attente part d'elle (bdesk-3e9.12) : parmi les maintiens du ticket (`humanGateHolds`), tant qu'un
 * maintien commence avant le début courant `s` (E d'abord) et dure au moins jusqu'à `s` moins la tolérance (`HUMAN_GATE_TOLERANCE`), `s` recule à son début ;
 * une Barrière encore ouverte compte, une Barrière levée juste avant le passage aussi, et des Barrières qui se relaient font une seule attente. `s` ne recule ni
 * avant la dernière sortie d'À valider qui précède E (une Décision), ni avant le début de la tentative en cours (`sinceLastReopening`). La Barrière nommée est
 * celle du maintien qui donne `s` (à égalité de début, la première par identifiant). Une Barrière posée après E, ou levée plus de la tolérance avant lui, n'y
 * change rien.
 *
 * Rien ne remonte, et l'attente part de E sans Barrière nommée, dans deux cas : E est daté après `now` (un commit tombé pendant le calcul, une horloge qui
 * recule : l'attente est nulle, comme pour la Validation qui attend, qui ne voit pas encore ce statut) ; ou `s` reste à la tolérance au plus avant E (une
 * Barrière posée une seconde avant le passage ne rend pas la question plus ancienne).
 */
export function validationWaitOf(ticket: Pick<TrackedTicket, 'humanGateHolds'>, steps: readonly Step[], now: number): ValidationWait | null {
  const entry = steps.at(-1);
  if (entry?.status !== 'awaiting_human') return null;
  if (entry.at > now) return { since: entry.at };
  const exit = steps.findLast((_, index) => steps[index - 1]?.status === 'awaiting_human');
  const floor = Math.max(exit?.at ?? Number.NEGATIVE_INFINITY, (sinceLastReopening(steps)[0] as Step).at);
  let since = entry.at;
  let asking: HumanGateHold | undefined;
  while (since > floor) {
    const reaching = ticket.humanGateHolds.filter(({ from, to }) => from < since && to >= since - HUMAN_GATE_TOLERANCE);
    const earliest = reaching.sort((a, b) => a.from - b.from || (a.gate < b.gate ? -1 : a.gate > b.gate ? 1 : 0))[0];
    if (!earliest) break;
    since = Math.max(floor, earliest.from);
    asking = earliest;
  }
  if (asking === undefined || since >= entry.at - HUMAN_GATE_TOLERANCE) return { since: entry.at };
  return { since, gate: { id: asking.gate, askedAt: asking.from, validationSince: entry.at } };
}

/**
 * Le début de la phase en cours de travail du Blocage où se trouve le ticket à `now`, s'il y en a une. C'est la colonne Bloqué du tableau : un ticket
 * en travail et en Blocage. Les segments de la chronologie sont ceux des colonnes, où deux voisins de même colonne n'en font qu'un.
 */
function workingBlockageSince(ticket: TrackedTicket, now: number): number | null {
  if (!isWorking(ticket.timeline, now)) return null;
  const segment = currentSegment(ticket, now);
  return segment?.column === 'blocked' ? segment.from : null;
}

/** Le segment de colonne où se trouve le ticket à `now` : la même lecture que les Prêts de la page Métriques (`health.ts`). */
const currentSegment = (ticket: TrackedTicket, now: number) => ticket.timeline.segments.findLast((candidate) => candidate.from <= now);

const wipAt = (analysis: ProjectAnalysis, at: number) => analysis.tickets.filter((ticket) => isWorking(ticket.timeline, at)).length;

/**
 * Le WIP habituel d'un Projet : le P85 de son WIP relevé toutes les 24 heures sur les 90 derniers jours, à la même heure que `now`, les jours où il
 * existait (depuis la création de son premier ticket). Null sous 14 relevés.
 */
function usualWip(analysis: ProjectAnalysis, now: number): number | null {
  const born = Math.min(...analysis.tickets.map((ticket) => ticket.createdAt));
  const samples: number[] = [];
  for (let day = 1; day <= WIP_SAMPLES && now - day * DAY >= born; day++) samples.push(wipAt(analysis, now - day * DAY));
  if (samples.length < MIN_WIP_SAMPLES) return null;
  return percentile(samples.sort((a, b) => a - b), 85);
}

/** L'ordre des groupes, de la page « À regarder ». */
const KIND_ORDER: Signal['kind'][] = ['drift', 'longBlockage', 'stagnantReady', 'unusualWip', 'stalledFlow', 'risingStock', 'waitingValidation', 'sendBackLoop'];

/** Combien un Signal dépasse ce qui est normal : plus c'est grand, plus il vient tôt dans son groupe. */
function excess(signal: Signal): number {
  switch (signal.kind) {
    case 'drift':
      return signal.cycleTime / signal.reference;
    case 'longBlockage':
      return signal.duration;
    case 'stagnantReady':
      return signal.age;
    case 'unusualWip':
      return signal.threshold === 0 ? Number.POSITIVE_INFINITY : signal.wip / signal.threshold;
    case 'stalledFlow':
    case 'waitingValidation':
      return signal.duration;
    case 'risingStock':
      // La hausse du Stock en tickets, de sa première valeur à sa dernière ; à hausse égale, `stockFrom` départage.
      return (signal.stock.at(-1) as number) - (signal.stock[0] as number);
    case 'sendBackLoop':
      return signal.sendBacks;
  }
}

const idOf = (signal: Signal) => ('ticket' in signal ? signal.ticket.id : '');

/**
 * Le Stock de départ d'un Stock en hausse (0 pour les autres sortes). À hausse égale, la croissance relative est d'autant plus forte que le Stock partait
 * de bas : le plus bas d'abord.
 */
const stockFrom = (signal: Signal) => (signal.kind === 'risingStock' ? (signal.stock[0] as number) : 0);

/**
 * Par sorte, puis du plus en excès au moins en excès ; à égalité, du Stock en hausse qui croît le plus au moins, puis par Projet puis par ticket, pour un
 * ordre stable.
 */
function bySeverity(a: Signal, b: Signal): number {
  return (
    KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
    excess(b) - excess(a) ||
    stockFrom(a) - stockFrom(b) ||
    (a.project < b.project ? -1 : a.project > b.project ? 1 : 0) ||
    (idOf(a) < idOf(b) ? -1 : idOf(a) > idOf(b) ? 1 : 0)
  );
}

const named = ({ id, title, type, priority }: TrackedTicket): SignalTicket => ({ id, title, type, priority });
