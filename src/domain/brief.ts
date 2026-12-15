import { SEVEN_DAYS } from './velocity';
import { episodesAt, type ProjectLearning, uncertainApplication } from './weekly';

interface Origin {
  project: string;
  epic: { id: string; title: string };
  episodeId: string;
  /** Depuis l’Arbitrage ou la dernière application fiable, à l’instant du calcul. */
  ageMs: number;
}

interface Plan extends Origin {
  arbitrationId: string;
  planAfter: string;
}

interface Effect extends Origin {
  status: 'verified' | 'declared' | 'both';
  subject: 'question' | 'target' | 'plan';
  text: string;
  /** Un relevé existe mais ne permet pas de conclure. Ne jamais en citer le contenu. */
  invalid: boolean;
  /** L’effet ne porte encore que sur la partie appliquée du plan. */
  pendingPlan: boolean;
}

export interface BriefActions {
  apply: Plan[];
  effects: Effect[];
  partial: boolean;
}

const compare = (a: string, b: string) => a === b ? 0 : a < b ? -1 : 1;
const oldest = (a: Origin, b: Origin) => b.ageMs - a.ageMs || compare(a.project, b.project)
  || compare(a.epic.id, b.epic.id) || compare(a.episodeId, b.episodeId);

interface Application {
  at: number;
  status: 'verified' | 'declared';
  plan: string;
  arbitrationId: string;
}

/**
 * Le Brief suit tous les choix, sans période sur les preuves (ADR 0015). Chaque Projet vérifie ses propres références.
 * Une lecture manquante (null) ou douteuse laisse les autres rappels en place mais leurs effectifs ne sont que des minima.
 */
export function briefOf(projects: readonly { id: string; learning: ProjectLearning | null }[], now: number): BriefActions {
  const apply: Plan[] = [];
  const effects: Effect[] = [];
  let partial = false;
  for (const { id: project, learning } of projects) {
    if (!learning) {
      partial = true;
      continue;
    }
    if (learning.historyUnavailable || learning.epics.some(({ input }) => input.invalid)) partial = true;
    for (const { episode, epic, input, original } of episodesAt(learning, now)) {
      const origin = { project, epic, episodeId: episode.id };
      const applications: Application[] = [];
      // Une application précède son choix encore invisible.
      if (input.changes.some((change) => !input.arbitrations.some((choice) => choice.id === change.arbitrationId))) partial = true;
      let pendingPlan = false;
      for (const step of episode.steps) {
        const { arbitration } = step;
        if (uncertainApplication(step) || step.state === 'unverified') {
          partial = true;
          continue;
        }
        if (!arbitration?.planAfter) continue;
        const { planAfter, id: arbitrationId } = arbitration;
        if (step.state === 'to_apply') {
          pendingPlan = true;
          if (step.ageMs >= SEVEN_DAYS) apply.push({ ...origin, ageMs: step.ageMs, arbitrationId, planAfter });
          continue;
        }
        // Plusieurs changements simultanés peuvent être attestés sans produire de Délai d’adaptation (ADR 0012).
        for (const { effectiveAt, status } of step.changes) {
          if (effectiveAt && (status === 'verified' || status === 'declared')) {
            applications.push({ at: Date.parse(effectiveAt), status, plan: planAfter, arbitrationId });
          } else partial = true;
        }
      }
      const check = episode.followUp;
      if (!applications.length || check?.state === 'observed') continue;
      const latest = applications.sort((a, b) => b.at - a.at || compare(a.arbitrationId, b.arbitrationId))[0]!;
      const mixed = applications.some((item) => item.at === latest.at && item.status !== latest.status);
      // La projection d’un relevé futur conserve sa question pour le Bilan. Le Brief ne cite qu’une question encore ouverte.
      const question = check?.state === 'pending' && original.followUp?.observedAt === undefined ? check.question : undefined;
      effects.push({
        ...origin, ageMs: now - latest.at, status: mixed ? 'both' : latest.status,
        subject: question ? 'question' : episode.targetAtStart ? 'target' : 'plan',
        text: question ?? episode.targetAtStart ?? latest.plan, invalid: check?.state === 'invalid', pendingPlan,
      });
    }
  }
  apply.sort((a, b) => oldest(a, b) || compare(a.arbitrationId, b.arbitrationId));
  effects.sort(oldest);
  return { apply, effects, partial };
}
