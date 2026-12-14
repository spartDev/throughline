import type { Issue, IssueGate } from './types';

/** Une Barrière qu'attend un ticket (ADR 0010) : son identifiant, ce qu'elle attend et sa raison. */
export interface AwaitedGate extends IssueGate {
  id: string;
}

/**
 * Les Barrières qu'attend un ticket : ceux de ses bloquants (`blockedBy`, les cibles `blocks` non fermées) qui en sont, dans leur ordre. `gateOf` dit ce qu'attend
 * un bloquant quand c'est une Barrière : la liste des tickets du Projet sur le tableau, les tickets que nomme la fiche (`linked`) dans le Panneau. Un ticket fermé
 * n'a plus de bloquant : il n'attend rien.
 */
export function awaitedGates(blockedBy: readonly string[], gateOf: (id: string) => IssueGate | undefined): AwaitedGate[] {
  return blockedBy.flatMap((id) => {
    const gate = gateOf(id);
    return gate ? [{ id, ...gate }] : [];
  });
}

/** Une Barrière humaine ouverte, son Projet et les tickets qu'elle retient. */
export interface HumanGate {
  /** L'identifiant du Projet. */
  project: string;
  gate: Issue & { gate: IssueGate };
  /** Les tickets non fermés qui en dépendent (`blockedBy`), dans l'ordre du Projet : ceux qu'elle tient en Blocage. */
  holds: Issue[];
}

const createdMs = ({ gate }: HumanGate): number => {
  const ms = Date.parse(gate.createdAt);
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
};

/**
 * Les Barrières humaines ouvertes des Projets donnés, celles qui attendent l'utilisateur, de la plus ancienne à la plus récente, tous Projets confondus (à égalité, par
 * Projet puis par identifiant ; une date illisible en dernier) : chacune avec les tickets qu'elle retient. Ce ne sont pas des tickets À valider : elles ne comptent ni
 * dans la Capacité de décision ni dans la Porte humaine saturée. `issues` : les tickets de chaque Projet, ceux du tableau.
 */
export function openHumanGates(projects: ReadonlyArray<{ project: string; issues: readonly Issue[] }>): HumanGate[] {
  return projects
    .flatMap(({ project, issues }) =>
      issues.flatMap((issue): HumanGate[] => {
        const { gate } = issue;
        if (gate?.awaits !== 'human' || issue.status === 'closed') return [];
        return [{ project, gate: { ...issue, gate }, holds: issues.filter((other) => other.blockedBy.includes(issue.id)) }];
      }),
    )
    .sort(
      (a, b) =>
        createdMs(a) - createdMs(b) ||
        a.project.localeCompare(b.project) ||
        a.gate.id.localeCompare(b.gate.id, 'fr', { numeric: true }),
    );
}
