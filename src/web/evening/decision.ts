import type { Arbitration } from '../../domain/learning-input';
import { SILENT_CHAR } from '../lib/invisibleText';
import { visible } from './notes';

export const choices = ['scale', 'adjust', 'stop', 'investigate', 'maintain'] as const satisfies readonly Arbitration['choice'][];
export const textLimit = 2048;

export interface PlanDecision {
  id: string;
  evidenceId: string;
  choice: Arbitration['choice'];
  reason: string;
  planBefore: string;
  planAfter?: string;
  question?: string;
  decidedAt: string;
  availableAt?: string;
}

export interface DecisionDraft {
  choice: PlanDecision['choice'] | '';
  reason: string;
  planBefore: string;
  planAfter: string;
  question: string;
  decidedAt: string;
  availableAt: string;
  confirmed: boolean;
  proposedAt?: string;
}

export function freshId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** L'éditeur montre la minute locale. La saisie d'une heure inexistante ne doit pas basculer à l'heure suivante. */
function localTime(instant: Date) {
  const two = (n: number) => String(n).padStart(2, '0');
  return String(instant.getFullYear()).padStart(4, '0') + '-' + two(instant.getMonth() + 1) + '-' + two(instant.getDate())
    + 'T' + two(instant.getHours()) + ':' + two(instant.getMinutes());
}

export function decisionDraft(previous: PlanDecision | undefined, now: number): DecisionDraft {
  return {
    choice: previous?.choice ?? '', reason: previous?.reason ?? '', planBefore: previous?.planBefore ?? '',
    planAfter: previous?.planAfter ?? '', question: previous?.question ?? '', confirmed: false,
    decidedAt: localTime(new Date(previous?.decidedAt ?? now)),
    // La même minute locale peut désigner deux instants. Garder celui de l'ouverture, même si la saisie dure.
    proposedAt: previous ? undefined : new Date(Math.floor(now / 60_000) * 60_000).toISOString(),
    availableAt: previous?.availableAt ? localTime(new Date(previous.availableAt)) : '',
  };
}

function toInstant(local: string, previous?: string) {
  // Au retour à l'heure d'hiver, conserver l'instant déjà connu lorsque la personne n'a pas changé l'heure.
  if (previous && localTime(new Date(previous)) === local) return previous;
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local) || local.startsWith('0000')) return;
  const date = new Date(local);
  if (localTime(date) === local) return date.toISOString();
}

const text = (value: unknown): value is string => typeof value === 'string' && value.length <= textLimit && visible(value);
const silent = new RegExp(SILENT_CHAR, 'gu');
const plan = (value: string) => value.normalize().replace(silent, '').replace(/[\p{White_Space}\p{Cc}]+/gu, ' ').trim();
const choice = (value: unknown): value is PlanDecision['choice'] => choices.some((item) => item === value);

/** Comme le fragment transmis, le carnet v3 ne contient que des instants ISO complets en UTC. */
function validInstant(value: unknown, now: number): value is string {
  if (typeof value !== 'string' || value.startsWith('0000') || !/^\d{4}-/.test(value)) return false;
  const time = Date.parse(value);
  return time <= now && new Date(time).toISOString() === value;
}

export function validDecision(value: unknown, now: number): value is PlanDecision {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string' && /^a-[0-9a-f]{32}$/.test(item.id)
    && typeof item.evidenceId === 'string' && /^e-[0-9a-f]{32}$/.test(item.evidenceId)
    && choice(item.choice) && text(item.reason) && text(item.planBefore)
    && (item.choice === 'maintain' ? item.planAfter === undefined : text(item.planAfter) && plan(item.planBefore) !== plan(item.planAfter))
    && (item.question === undefined || text(item.question))
    && validInstant(item.decidedAt, now)
    && (item.availableAt === undefined || (validInstant(item.availableAt, now) && item.availableAt < item.decidedAt));
}

type Review = {
  value?: never;
  problem: 'missing' | 'samePlan' | 'dates' | 'order' | 'confirm';
} | {
  value: Omit<PlanDecision, 'id' | 'evidenceId'>;
  problem?: never;
};

/** Le même contrôle s'applique à l'affichage et au clic, avec une horloge fraîche. */
export function reviewDecision(draft: DecisionDraft, now: number, previous?: PlanDecision): Review {
  const { reason, planBefore, planAfter, question } = draft;
  if (!choice(draft.choice) || !text(reason) || !text(planBefore) || (question !== '' && !text(question))
    || (draft.choice !== 'maintain' && !text(planAfter))) return { problem: 'missing' };
  if (draft.choice !== 'maintain' && plan(planBefore) === plan(planAfter)) return { problem: 'samePlan' };
  const decidedAt = toInstant(draft.decidedAt, previous?.decidedAt ?? draft.proposedAt);
  const availableAt = draft.availableAt ? toInstant(draft.availableAt, previous?.availableAt) : undefined;
  if (!validInstant(decidedAt, now) || (draft.availableAt && !validInstant(availableAt, now))) return { problem: 'dates' };
  if (availableAt && availableAt >= decidedAt) return { problem: 'order' };
  if (draft.confirmed !== true) return { problem: 'confirm' };
  return { value: {
    choice: draft.choice, reason: reason.trim(), planBefore: planBefore.trim(), decidedAt,
    planAfter: draft.choice === 'maintain' ? undefined : planAfter.trim(), availableAt, question: question.trim() || undefined,
  } };
}

/** Ne jamais projeter de champ inconnu du stockage local dans le bilan. */
export function decisionView({ id, evidenceId, choice, reason, planBefore, planAfter, decidedAt, availableAt, question }: PlanDecision) {
  return { id, evidenceId, choice, reason, planBefore, planAfter, decidedAt, availableAt, question };
}
