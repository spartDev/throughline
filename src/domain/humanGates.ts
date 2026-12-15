import type { HumanGate, Issue } from '../shared/api';
import { isGate } from './measured';

/**
 * Les Barrières humaines ouvertes d'un Projet (ADR 0010), celles qui attendent l'utilisateur, dans l'ordre de ses tickets : chacune avec les tickets qu'elle
 * retient. Ce ne sont pas des tickets À valider : elles ne comptent ni dans la Capacité de décision ni dans la Porte humaine saturée. `issues` : les tickets du
 * Projet au Dernier commit, ceux du tableau (`buildIssues`), que l'analyse du Projet lit déjà (`MetricsService.signals`).
 *
 * Ce qu'une Barrière retient : les tickets qui en dépendent (`blockedBy`, donc non fermés), dans l'ordre du Projet. Un ticket mesuré (`isMeasured`) y est
 * nommé ; une Epic aussi, elle-même (`epic`, pour mener à sa page), sans qu'on aille au-delà : ses Enfants s'y rattachent par leur parent, pas par une
 * dépendance, et un ticket qui dépend d'elle attend qu'elle soit close, pas que la Barrière soit levée. Seule une autre Barrière qui en dépend n'est pas
 * nommée : elle se lève seule (un délai, une PR…), et c'est ce qu'elle retient à son tour qui l'est, de proche en proche. Une Barrière humaine qui retient une
 * Barrière d'un délai, qui retient un ticket, retient donc ce ticket : c'est lui qui attend que l'utilisateur agisse. La ligne ne nomme ainsi jamais une
 * Barrière par son titre (« Gate: timer », le titre par défaut, dirait le mot de l'outil), et ne dit « ne retient aucun ticket ouvert » que quand rien n'en
 * dépend, sinon des Barrières qui ne retiennent rien. À l'abri des boucles de dépendances.
 */
export function humanGatesOf(project: string, issues: readonly Issue[]): HumanGate[] {
  const dependents = new Map<string, Issue[]>();
  for (const issue of issues) for (const id of issue.blockedBy) dependents.set(id, [...(dependents.get(id) ?? []), issue]);
  return issues.flatMap((issue): HumanGate[] => {
    const { gate } = issue;
    if (gate?.awaits !== 'human' || issue.status === 'closed') return [];
    const held = new Set<string>();
    const seen = new Set<string>([issue.id]);
    for (const queue = [issue.id]; queue.length > 0; ) {
      for (const other of dependents.get(queue.shift() ?? '') ?? []) {
        if (seen.has(other.id)) continue;
        seen.add(other.id);
        if (isGate(other)) queue.push(other.id);
        else held.add(other.id);
      }
    }
    return [
      {
        project,
        id: issue.id,
        createdAt: issue.createdAt,
        ...(gate.reason === undefined ? {} : { reason: gate.reason }),
        holds: issues
          .filter((other) => held.has(other.id))
          .map(({ id, title, type }) => ({ id, title, ...(type === 'epic' ? { epic: true as const } : {}) })),
      },
    ];
  });
}

const createdMs = ({ createdAt }: HumanGate): number => {
  const ms = Date.parse(createdAt);
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
};

/** L'ordre de « Questions bloquantes » : de la plus ancienne à la plus récente, tous Projets confondus ; à égalité, par Projet puis par identifiant ; une date illisible en dernier. */
export const compareHumanGates = (a: HumanGate, b: HumanGate): number =>
  createdMs(a) - createdMs(b) || a.project.localeCompare(b.project) || a.id.localeCompare(b.id, 'fr', { numeric: true });
