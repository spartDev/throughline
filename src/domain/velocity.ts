import type { Period } from './calendar';
import type { LearningEpisode, LearningStep } from './learning';
import type { Evidence } from './learning-input';
import { percentile } from './metrics';
import { projectedEpisodes, type ProjectLearning } from './weekly';

export const SEVEN_DAYS = 7 * 24 * 3_600_000;
export const MIN_MEDIAN = 4;
export const MIN_P85 = 10;

interface Origin {
  epic: { id: string; title: string };
  episodeId: string;
}

type Assessment = Origin & Extract<LearningEpisode['followUp'], { state: 'observed' }>;
type Unplaced = Origin & { evidenceId: string; reason: 'date' | 'source' };

export type VelocityCase = Origin & LearningStep & {
  proof: Evidence;
  /** Le recul commence à la disponibilité de la preuve, même après l'arbitrage ou l'application. */
  followUpMs: number;
  horizon: ReturnType<typeof atSevenDays>;
};

type Measured = Extract<VelocityCase, { adaptationMs: number }>;

/** Garder les choix tardifs et ceux dont l'application attend encore parmi les choix de changer. */
function atSevenDays(step: LearningStep, followUpMs: number) {
  if (step.state === 'to_decide') return 'undecided';
  if (step.state === 'maintained') return 'maintained';
  if (step.state !== 'to_apply' && !('adaptationMs' in step)) return 'excluded';
  if (followUpMs < SEVEN_DAYS) return 'recent';
  if (step.state === 'to_apply') return 'waiting';
  return step.adaptationMs <= SEVEN_DAYS ? step.state : 'late';
}

function horizonCounts(cases: VelocityCase[]) {
  const counts = { verified: 0, declared: 0, waiting: 0, late: 0, recent: 0, undecided: 0, maintained: 0, excluded: 0 };
  for (const item of cases) counts[item.horizon]++;
  return { ...counts, eligible: counts.verified + counts.declared + counts.waiting + counts.late };
}

/** Les médianes de chaque étape sont indépendantes. Celle du délai total se calcule directement sur les C − P. */
function durations(items: VelocityCase[], state: 'verified' | 'declared') {
  const cases = items.filter((item): item is Measured => item.state === state);
  const sorted = (key: 'decisionMs' | 'applicationMs' | 'adaptationMs') => cases.map((item) => item[key]).sort((a, b) => a - b);
  const total = sorted('adaptationMs');
  const enough = cases.length >= MIN_MEDIAN;
  return {
    cases,
    medianMs: enough ? percentile(total, 50) : null,
    decisionMedianMs: enough ? percentile(sorted('decisionMs'), 50) : null,
    applicationMedianMs: enough ? percentile(sorted('applicationMs'), 50) : null,
    p85Ms: cases.length >= MIN_P85 ? percentile(total, 85) : null,
  };
}

/**
 * La période sélectionne seulement la preuve P. Pour tout ce qui suit, même une semaine achevée se lit
 * jusqu'à maintenant inclus. L'état du Dernier commit et ses corrections valent aussi pour le passé.
 */
export function learningVelocity(source: ProjectLearning, period: Pick<Period, 'start' | 'end'>, now: number) {
  const cases: VelocityCase[] = [];
  const assessments: Assessment[] = [];
  const unplaced: Unplaced[] = [];
  let episodeCount = 0;
  let minFollowUpMs = Infinity;
  let maxFollowUpMs = 0;
  const traces = source.historyUnavailable ? [] : source.traces.filter((trace) => trace.at <= now);
  const entries = projectedEpisodes({ ...source, traces }, { asOf: now });
  for (const { epic, episode, original, input } of entries) {
    const origin = { epic, episodeId: episode.id };
    const before = cases.length;
    const cited = new Set(original.arbitrations.flatMap((item) => item.evidenceIds));
    // La projection peut masquer une preuve sans date déjà citée en appui d'un autre choix.
    for (const proof of original.evidence) {
      const evidenceId = proof.id;
      const choice = original.arbitrations.find((item) => item.decisiveEvidenceId === evidenceId);
      // Même si l'arbitrage est encore masqué, un simple appui ne crée pas un second cas.
      if (!choice && cited.has(evidenceId)) continue;
      const available = proof.availableAt ? Date.parse(proof.availableAt) : NaN;
      if (available > now) continue;
      if (!Number.isFinite(available) || !proof.observation || !proof.reference || !proof.sourceKind) {
        unplaced.push({ ...origin, evidenceId, reason: Number.isFinite(available) ? 'source' : 'date' });
        continue;
      }
      if (available < period.start || available >= period.end) continue;
      const step = episode.steps.find((item) => item.evidenceId === evidenceId)!;
      const followUpMs = now - available;
      minFollowUpMs = Math.min(minFollowUpMs, followUpMs);
      maxFollowUpMs = Math.max(maxFollowUpMs, followUpMs);
      // Une application déjà datée avant son choix à venir ne constitue pas une attente fiable.
      const premature = choice && !step.arbitration && input.changes.some((item) => item.arbitrationId === choice.id);
      const visible: LearningStep = premature ? { evidenceId, state: 'inconsistent', changes: [] } : step;
      cases.push({ ...origin, ...visible, proof, followUpMs, horizon: atSevenDays(visible, followUpMs) });
    }
    if (cases.length === before) continue;
    episodeCount++;
    if (episode.followUp?.state === 'observed') assessments.push({ ...origin, ...episode.followUp });
  }
  return {
    now, cases, assessments, episodeCount,
    minFollowUpMs: cases.length ? minFollowUpMs : null, maxFollowUpMs: cases.length ? maxFollowUpMs : null,
    verified: durations(cases, 'verified'), declared: durations(cases, 'declared'),
    open: cases.filter((item) => 'ageMs' in item).sort((a, b) => b.ageMs - a.ageMs),
    maintained: cases.filter((item) => item.state === 'maintained'),
    excluded: cases.filter((item) => item.horizon === 'excluded'),
    sevenDays: horizonCounts(cases),
    quality: {
      epicCount: source.epicCount,
      readable: source.epics.filter(({ input }) => input.episodes.length).length,
      invalid: source.epics.filter(({ input }) => input.invalid).length,
      historyUnavailable: !!source.historyUnavailable, unplaced,
    },
  };
}

export type LearningVelocity = ReturnType<typeof learningVelocity>;
