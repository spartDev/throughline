import type { ProjectLearning } from '../../domain/weekly';
import type { ContributionView } from '../evening/contributions';
import type { PlanDecision } from '../evening/decision';
import type { Messages } from '../i18n';

export type Decided = ContributionView & { decision: PlanDecision };
export const hasDecision = (item: ContributionView): item is Decided => item.decision !== undefined;

/** Deux listes à fusionner dans l'épisode, pas une réécriture de sa clé. Aucune cible ni date de repli. */
export function fragment({ episode, observation, reference, sourceKind, decision }: Decided) {
  const { id, evidenceId, choice, reason, planBefore, planAfter, availableAt, decidedAt, question } = decision;
  return {
    epic: episode?.epic ?? null,
    episode: episode?.id ?? null,
    evidence: [{ id: evidenceId, sourceKind, reference, observation, availableAt }],
    arbitrations: [{ id, choice, reason, planBefore, planAfter, decidedAt, decisiveEvidenceId: evidenceId, evidenceIds: [evidenceId] }],
    question,
  };
}

export function agentText(item: Decided, t: Messages) {
  const words = t.evening.decision;
  // Bloc Markdown littéral, retours Unicode compris. Les données ne peuvent pas terminer une clôture.
  const data = JSON.stringify(fragment(item), null, 2)
    .replace(/\u0085/g, '\\u0085').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
    .replace(/^/gm, '    ');
  return [item.episode ? words.request : words.ask, words.merge, words.check, words.follow, words.literal, '', data].join('\n');
}

function sameTime(actual: string | null | undefined, expected?: string) {
  return expected ? !!actual && Date.parse(actual) === Date.parse(expected) : actual === undefined;
}

/**
 * Dans les épisodes du Dernier commit, même hors de la semaine affichée. Un seul couple est recevable.
 * Une question, un bilan humain ou une application ne font pas partie de l'Arbitrage.
 */
export function locateDecision(item: Decided, epics: ProjectLearning['epics']) {
  const { episode: target, decision } = item;
  let found: Decided['episode'] = null;
  for (const epic of epics) {
    for (const episode of epic.input.episodes) {
      const proof = episode.evidence.find(({ id }) => id === decision.evidenceId);
      const choice = episode.arbitrations.find(({ id }) => id === decision.id);
      if (!proof && !choice) continue;
      if (found || !proof || !choice || (target && (epic.id !== target.epic || episode.id !== target.id))) return 'mismatch';
      // Le parseur de l'Epic retire les blancs autour des textes libres.
      if (proof.observation !== item.observation.trim() || proof.reference !== item.reference.trim()
        || proof.sourceKind !== item.sourceKind || !sameTime(proof.availableAt, decision.availableAt)
        || choice.decisiveEvidenceId !== proof.id || !choice.evidenceIds.includes(proof.id)
        || choice.choice !== decision.choice || choice.reason !== decision.reason.trim()
        || choice.planBefore !== decision.planBefore.trim() || choice.planAfter !== decision.planAfter?.trim()
        || !sameTime(choice.decidedAt, decision.decidedAt)) return 'mismatch';
      found = { epic: epic.id, id: episode.id };
    }
  }
  return found ?? 'local';
}
