import type { Learning, LearningEpisode } from './learning';

type Observation = Extract<LearningEpisode['followUp'], { state: 'observed' }>;
type Timing =
  | { order: 'before' | 'same'; closedAt: number }
  | { order: 'after'; closedAt: number; delayMs: number }
  | { order: 'undated' };

/** Le bilan sur la cible actuelle, distinct de celui de chaque épisode (ADR 0019). */
export interface Outcome {
  targetOutcome: string;
  /** null lorsque le statut manque ou est vide. */
  closed: boolean | null;
  /** Bilans humains lisibles dont la cible de départ manque ou diffère. */
  unmatched: { different: number; unspecified: number };
  assessment:
    | { state: 'pending' | 'partial' | 'invalid' | 'tie' }
    | (Omit<Observation, 'question'> & { episodeId: string; timing?: Timing });
}

export interface OutcomeRow extends Outcome {
  id: string;
  title: string;
}

function timing(at: number, closedAt: number | undefined): Timing {
  if (closedAt === undefined || !Number.isFinite(closedAt)) return { order: 'undated' };
  if (at <= closedAt) return { order: at === closedAt ? 'same' : 'before', closedAt };
  return { order: 'after', closedAt, delayMs: at - closedAt };
}

export function outcomeClosure(status: string | null | undefined): boolean | null {
  return status?.trim() ? status === 'closed' : null;
}

/**
 * Seul analyzeLearning établit les bilans humains. Un épisode illisible ou un bilan invalide sur
 * cette cible pourrait en cacher un plus récent. Un simple contrôle prévu n'efface rien.
 */
export function assessTargetOutcome(target: string | undefined, status: string | null | undefined, learning?: Learning, closedAt?: number): Outcome | undefined {
  const targetOutcome = target?.trim();
  if (!targetOutcome) return;
  const closed = outcomeClosure(status);
  const unmatched = { different: 0, unspecified: 0 };
  let invalid = false;
  const candidates = [];
  for (const { id, targetAtStart, followUp } of learning?.episodes ?? []) {
    const initial = targetAtStart?.trim();
    if (initial !== targetOutcome) {
      if (followUp?.state === 'observed') unmatched[initial ? 'different' : 'unspecified']++;
    } else if (followUp?.state === 'invalid') invalid = true;
    else if (followUp?.state === 'observed') candidates.push({ id, followUp, at: Date.parse(followUp.observedAt) });
  }
  const base = { targetOutcome, closed, unmatched };
  if (learning?.invalid) return { ...base, assessment: { state: 'partial' } };
  if (invalid) return { ...base, assessment: { state: 'invalid' } };
  const [last, previous] = candidates.sort((a, b) => b.at - a.at);
  if (!last) return { ...base, assessment: { state: 'pending' } };
  if (last.at === previous?.at) return { ...base, assessment: { state: 'tie' } };
  const { observedAt, observation, reference, verdict } = last.followUp;
  return {
    ...base,
    assessment: {
      state: 'observed', episodeId: last.id, observedAt, observation, reference, verdict,
      ...(closed ? { timing: timing(last.at, closedAt) } : {}),
    },
  };
}

/** Une ligne par Epic. Les ouvertes restent visibles, même avec bilan, hors des deux termes du rapport. */
export function summarizeOutcomes(rows: readonly OutcomeRow[]) {
  const waiting: OutcomeRow[] = [];
  const assessed: OutcomeRow[] = [];
  const open: OutcomeRow[] = [];
  const unknown: OutcomeRow[] = [];
  const verdicts = { achieved: 0, missed: 0, inconclusive: 0 };
  for (const row of rows) {
    if (row.closed == null) unknown.push(row);
    else if (!row.closed) open.push(row);
    else if (row.assessment.state === 'observed') {
      assessed.push(row);
      verdicts[row.assessment.verdict]++;
    } else waiting.push(row);
  }
  return { waiting, assessed, open, unknown, closed: waiting.length + assessed.length, verdicts };
}
