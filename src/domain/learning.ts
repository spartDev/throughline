import type { Arbitration, Change, Episode, Evidence, LearningInput } from './learning-input';

/** Ce que l'historique du Projet a établi sans lire la déclaration de changement. */
export interface TicketTrace {
  id: string;
  kind: 'declined_ticket' | 'delivered_ticket';
  at: number;
}

type CheckedChange = Change & { status: 'verified' | 'declared' | 'unverified' | 'incomplete' };
type Timing =
  | { state: 'to_decide'; ageMs: number }
  | { state: 'to_apply'; decisionMs: number; ageMs: number }
  | { state: 'maintained'; decisionMs: number }
  | { state: 'declared' | 'verified'; changeId: string; decisionMs: number; applicationMs: number; adaptationMs: number }
  | { state: 'incomplete' | 'inconsistent' | 'uncertain' | 'unverified' };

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

/** Les absences, les dates fausses et les égalités ne prouvent jamais un ordre. */
function timing(proof: Evidence, context: Evidence[], choice: Arbitration | undefined, changes: CheckedChange[], now: number, experiment: Episode['experiment']): Timing {
  const dates = [proof.availableAt, ...context.map((item) => item.availableAt)];
  if (choice) dates.push(choice.decidedAt);
  for (const change of changes) dates.push(change.effectiveAt);
  if (dates.some((date) => date === null || (date && Date.parse(date) > now))) return { state: 'inconsistent' };
  if (dates.includes(undefined) || !proof.availableAt || !proof.observation || !proof.sourceKind || !proof.reference) return { state: 'incomplete' };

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
    return { state: 'maintained', decisionMs };
  }
  if (!choice.reason || !choice.planBefore || !choice.planAfter) return { state: 'incomplete' };
  if (choice.planBefore === choice.planAfter) return { state: 'inconsistent' };
  if (!changes.length) return { state: 'to_apply', ageMs: now - decided, decisionMs };

  // L'ordre d'inscription n'est pas l'ordre d'application. Ne pas sauter une trace incertaine pour choisir la première vérifiable.
  const applied = Math.min(...changes.map((change) => Date.parse(change.effectiveAt!)));
  const first = changes.filter((change) => Date.parse(change.effectiveAt!) === applied);
  if (applied < decided) return { state: 'inconsistent' };
  if (applied === decided || first.length !== 1) return { state: 'uncertain' };
  const change = first[0]!;
  if (change.status === 'incomplete' || change.status === 'unverified') return { state: change.status };
  return { state: change.status, changeId: change.id, decisionMs, applicationMs: applied - decided, adaptationMs: applied - available };
}

/** Le résultat sur la cible est un relevé humain distinct. Un maintien peut aussi faire l'objet d'un contrôle, après son arbitrage. */
function checkEffect(check: Episode['followUp'], steps: LearningStep[], now: number): FollowUp | undefined {
  if (!check) return undefined;
  const { question, observedAt, observation, reference, verdict } = check;
  if (question && observedAt === undefined && !observation && !reference && !verdict) return { state: 'pending', question };
  const invalid = { state: 'invalid', question } as const;
  if (!question || !observedAt || !observation || !reference || !verdict) return invalid;
  const at = Date.parse(observedAt);
  if (at > now || !steps.length) return invalid;
  for (const step of steps) {
    if (step.state === 'maintained') {
      if (Date.parse(step.arbitration!.decidedAt!) >= at) return invalid;
    } else if (step.state === 'declared' || step.state === 'verified' || step.state === 'unverified') {
      // Un historique indisponible n'efface pas le bilan humain. Il faut cependant pouvoir établir l'ordre des dates déclarées.
      if (step.changes.some((change) => !change.effectiveAt || Date.parse(change.effectiveAt) >= at)) return invalid;
    } else return invalid;
  }
  return { state: 'observed', question, observedAt, observation, reference, verdict };
}

/** Calcul commun à l'Epic et aux futures vues de période. Aucun accès à l'horloge, aucune date de repli. */
export function analyzeLearning(input: LearningInput, now: number, traces: readonly TicketTrace[] = []): Learning {
  const history = new Map(traces.map((trace) => [trace.id, trace]));
  const episodes = input.episodes.map(({ evidence, arbitrations, changes, followUp, ...details }): LearningEpisode => {
    const cited = new Set(arbitrations.flatMap((decision) => decision.evidenceIds));
    const steps: LearningStep[] = [];
    for (const proof of evidence) {
      const arbitration = arbitrations.find((item) => item.decisiveEvidenceId === proof.id);
      if (!arbitration && cited.has(proof.id)) continue;
      const context = evidence.filter((item) => item !== proof && arbitration?.evidenceIds.includes(item.id));
      const linked = changes.filter((change) => change.arbitrationId === arbitration?.id).map((change) => checkChange(change, history, now));
      steps.push({ evidenceId: proof.id, arbitration, changes: linked, ...timing(proof, context, arbitration, linked, now, details.experiment) });
    }
    return { ...details, evidence, steps, followUp: checkEffect(followUp, steps, now) };
  });
  return { episodes, invalid: input.invalid };
}
