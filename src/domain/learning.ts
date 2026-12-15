import type { Arbitration, Change, Episode, Evidence, LearningInput } from './learning-input';

/** Ce que l'historique du Projet a établi sans lire la déclaration de changement. */
export interface TicketTrace {
  id: string;
  /** Sans cause attestée, la clôture borne le bilan sans jamais vérifier un changement. */
  kind?: 'declined_ticket' | 'delivered_ticket';
  at: number;
}

type CheckedChange = Change & { status: 'verified' | 'declared' | 'unverified' | 'incomplete' };
type Timing =
  | { state: 'to_decide'; ageMs: number }
  | { state: 'to_apply'; decisionMs: number; ageMs: number }
  | { state: 'maintained'; decisionMs: number }
  | { state: 'declared' | 'verified'; changeId: string; decisionMs: number; applicationMs: number; adaptationMs: number }
  | { state: 'uncertain'; simultaneous?: true }
  | { state: 'incomplete' | 'inconsistent' | 'unverified' };

export type LearningStep = Timing & {
  evidenceId: string;
  arbitration?: Arbitration;
  changes: CheckedChange[];
};

type FollowUp =
  | { state: 'pending' | 'invalid'; question?: string }
  | { state: 'observed'; question: string; observedAt: string; observation: string; reference: string; verdict: 'achieved' | 'missed' | 'inconclusive' };

export interface LearningEpisode extends Omit<Episode, 'arbitrations' | 'changes' | 'followUp'> {
  /** Une ligne par preuve déterminante ou en attente d'arbitrage. Les appuis ne créent pas de ligne. */
  steps: LearningStep[];
  followUp?: FollowUp;
}

export interface Learning {
  episodes: LearningEpisode[];
  invalid: boolean;
  /** Première présence observée de la clé sur cette Epic, jamais une date de preuve ou d'arbitrage. */
  firstRecordedAt?: string;
}

function checkChange(change: Change, history: ReadonlyMap<string, TicketTrace>, now: number): CheckedChange {
  const { basis, reference, effectiveAt, kind } = change;
  if (!reference || !effectiveAt || !kind || !basis || Date.parse(effectiveAt) > now) return { ...change, status: 'incomplete' };
  if (basis === 'declared') return { ...change, status: 'declared' };
  const trace = history.get(reference);
  const verified = trace?.kind === kind && trace.at === Date.parse(effectiveAt);
  return { ...change, status: verified ? 'verified' : 'unverified' };
}

/** Le bilan doit suivre la dernière application, même quand on ne sait pas départager les premières. */
function timing(
  proof: Evidence, context: Evidence[], choice: Arbitration | undefined, changes: CheckedChange[],
  now: number, experiment: Episode['experiment'], history: ReadonlyMap<string, TicketTrace>,
): Timing & { checkAfter?: number } {
  const evidence = [proof, ...context];
  const dates = evidence.map((item) => item.availableAt);
  if (choice) dates.push(choice.decidedAt);
  for (const change of changes) dates.push(change.effectiveAt);
  if (dates.some((date) => date === null || (date && Date.parse(date) > now))) return { state: 'inconsistent' };
  if (dates.includes(undefined) || !proof.availableAt || evidence.some((item) => !item.observation || !item.sourceKind || !item.reference)) return { state: 'incomplete' };

  const available = Date.parse(proof.availableAt);
  if (experiment) {
    const { startedAt, observationAnchorAt } = experiment;
    if (startedAt === null || observationAnchorAt === null || (startedAt && Date.parse(startedAt) > available)
      || (observationAnchorAt && Date.parse(observationAnchorAt) > now)) return { state: 'inconsistent' };
  }
  if (!choice) return { state: 'to_decide', ageMs: now - available };
  if (!choice.decidedAt) return { state: 'incomplete' };
  const decided = Date.parse(choice.decidedAt);
  const decisionMs = decided - available;
  const latest = Math.max(available, ...context.map((item) => Date.parse(item.availableAt!)));
  if (decided < latest) return { state: 'inconsistent' };
  if (decided === latest) return { state: 'uncertain' };
  if (choice.choice === 'maintain') {
    if (changes.length || (choice.planBefore && choice.planAfter && choice.planBefore !== choice.planAfter)) return { state: 'inconsistent' };
    return { state: 'maintained', decisionMs, checkAfter: decided };
  }
  if (!choice.reason || !choice.planBefore || !choice.planAfter) return { state: 'incomplete' };
  if (choice.planBefore === choice.planAfter) return { state: 'inconsistent' };
  if (!changes.length) return { state: 'to_apply', ageMs: now - decided, decisionMs };

  // L'ordre d'inscription n'est pas l'ordre d'application. Ne pas sauter une trace incertaine pour choisir la première vérifiable.
  if (changes.some((change) => change.status === 'incomplete')) return { state: 'incomplete' };
  const applications = changes.map((change) => Date.parse(change.effectiveAt!));
  const applied = Math.min(...applications);
  if (applied < decided) return { state: 'inconsistent' };
  if (applied === decided) return { state: 'uncertain' };

  const earliest = changes.filter((_, index) => applications[index] === applied);
  const first = earliest[0]!;
  let disputed = earliest.length > 1 && earliest.some((change) => change.status === 'unverified');
  let checkAfter = Math.max(...applications);
  for (const change of changes) {
    if (change.status !== 'unverified') continue;
    // Une trace absente laisse le bilan déclaratif. Une clôture connue contraint aussi l'ordre, sans corriger la date saisie.
    const trace = change.kind !== 'control_applied' && change.reference ? history.get(change.reference) : undefined;
    if (trace) {
      if (trace.at <= decided) return { state: 'unverified' };
      checkAfter = Math.max(checkAfter, trace.at);
    }
    if (change !== first && (!trace || trace.at <= applied)) disputed = true;
  }
  // Un doute sur la cause d’une clôture strictement ultérieure ne remet pas en jeu les premiers ex æquo.
  if (disputed) return { state: 'uncertain', checkAfter };
  if (earliest.length > 1) return { state: 'uncertain', simultaneous: true, checkAfter };
  if (first.status !== 'verified' && first.status !== 'declared') return { state: first.status, checkAfter };
  return { state: first.status, changeId: first.id, decisionMs, applicationMs: applied - decided, adaptationMs: applied - available, checkAfter };
}

/** Le résultat sur la cible est un relevé humain distinct. Un maintien peut aussi faire l'objet d'un contrôle, après son arbitrage. */
function checkEffect(check: Episode['followUp'], limits: (number | undefined)[], now: number): FollowUp | undefined {
  if (!check) return undefined;
  const { question, observedAt, observation, reference, verdict } = check;
  if (question && observedAt === undefined && !observation && !reference && !verdict) return { state: 'pending', question };
  const invalid = { state: 'invalid', question } as const;
  if (!question || !observedAt || !observation || !reference || !verdict) return invalid;
  const at = Date.parse(observedAt);
  if (at > now || !limits.length || limits.some((limit) => limit === undefined || limit >= at)) return invalid;
  return { state: 'observed', question, observedAt, observation, reference, verdict };
}

/** Un appui peut aussi déterminer un choix encore masqué à la borne du bilan. */
export type ProjectedEpisode = Episode & { pendingEvidenceIds?: ReadonlySet<string> };

interface AnalysisInput extends LearningInput {
  episodes: ProjectedEpisode[];
}

/** Calcul commun à l'Epic et au bilan. Aucun accès à l'horloge, aucune date de repli. */
export function analyzeLearning(input: AnalysisInput, now: number, traces: readonly TicketTrace[] = []): Learning {
  const history = new Map(traces.map((trace) => [trace.id, trace]));
  const episodes = input.episodes.map(({ evidence, arbitrations, changes, followUp, pendingEvidenceIds, ...details }): LearningEpisode => {
    const cited = new Set(arbitrations.flatMap((decision) => decision.evidenceIds));
    const steps: LearningStep[] = [];
    const limits: (number | undefined)[] = [];
    for (const proof of evidence) {
      const arbitration = arbitrations.find((item) => item.decisiveEvidenceId === proof.id);
      const pending = proof.availableAt && pendingEvidenceIds?.has(proof.id);
      if (!arbitration && !pending && cited.has(proof.id)) continue;
      const context = evidence.filter((item) => item !== proof && arbitration?.evidenceIds.includes(item.id));
      const linked = changes.filter((change) => change.arbitrationId === arbitration?.id).map((change) => checkChange(change, history, now));
      const { checkAfter, ...duration } = timing(proof, context, arbitration, linked, now, details.experiment, history);
      if (arbitration) limits.push(checkAfter);
      steps.push({ evidenceId: proof.id, arbitration, changes: linked, ...duration });
    }
    return { ...details, evidence, steps, followUp: checkEffect(followUp, limits, now) };
  });
  return { episodes, invalid: input.invalid };
}
