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
  decidedOccurrence?: string;
  availableOccurrence?: string;
}

export function freshId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const two = (n: number) => String(n).padStart(2, '0');

function localTime(instant: Date) {
  return String(instant.getFullYear()).padStart(4, '0') + '-' + two(instant.getMonth() + 1) + '-' + two(instant.getDate())
    + 'T' + two(instant.getHours()) + ':' + two(instant.getMinutes());
}

/** Date choisit le premier passage. Reculer de 24 h depuis la même heure du lendemain donne le second
 * s'il existe, même si le décalage n'a changé que d'une demi-heure. Vérifier chaque minute en retour. */
export function localInstants(local: string): string[] {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local) || local.startsWith('0000')) return [];
  const first = new Date(local);
  if (localTime(first) !== local) return [];
  const tomorrow = new Date(first);
  tomorrow.setDate(first.getDate() + 1);
  const second = new Date(tomorrow.getTime() - 86_400_000);
  const instants = [first.toISOString()];
  if (second > first && localTime(second) === local) instants.push(second.toISOString());
  return instants;
}

export function utcOffset(iso: string) {
  const offset = -new Date(iso).getTimezoneOffset();
  return 'UTC' + (offset < 0 ? '-' : '+') + two(Math.floor(Math.abs(offset) / 60)) + ':' + two(Math.abs(offset) % 60);
}

const minuteStart = (date: Date) => new Date(date.getTime() - date.getSeconds() * 1000 - date.getMilliseconds()).toISOString();
const occurrence = (date: Date) => localInstants(localTime(date)).length > 1 ? minuteStart(date) : undefined;

export function decisionDraft(previous: PlanDecision | undefined, now: number): DecisionDraft {
  const decision = new Date(previous?.decidedAt ?? now);
  const proof = previous?.availableAt ? new Date(previous.availableAt) : undefined;
  return {
    choice: previous?.choice ?? '', reason: previous?.reason ?? '', planBefore: previous?.planBefore ?? '',
    planAfter: previous?.planAfter ?? '', question: previous?.question ?? '', confirmed: false,
    decidedAt: localTime(decision), decidedOccurrence: occurrence(decision),
    availableAt: proof ? localTime(proof) : '', availableOccurrence: proof && occurrence(proof),
  };
}

function toInstant(local: string, selected?: string, previous?: string) {
  const options = localInstants(local);
  if (options.length > 1 && (!selected || !options.includes(selected))) return 'ambiguous';
  const minute = options.length > 1 ? selected : options[0];
  // Conserver les secondes d'un instant enregistré seulement si le passage est le même.
  return previous && minuteStart(new Date(previous)) === minute ? previous : minute;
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
  problem: 'missing' | 'samePlan' | 'dates' | 'ambiguous' | 'order' | 'confirm';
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
  const decidedAt = toInstant(draft.decidedAt, draft.decidedOccurrence, previous?.decidedAt);
  const availableAt = toInstant(draft.availableAt, draft.availableOccurrence, previous?.availableAt);
  if (decidedAt === 'ambiguous' || availableAt === 'ambiguous') return { problem: 'ambiguous' };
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
