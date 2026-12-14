import type { IssueGate } from './types';

/** Une Barrière qu'attend un ticket (ADR 0010) : son identifiant, ce qu'elle attend et sa raison. */
export interface AwaitedGate extends IssueGate {
  id: string;
}

/**
 * Les Barrières qu'attend un ticket : ceux de ses bloquants (`blockedBy`, les cibles `blocks` non fermées) qui en sont, dans leur ordre. `gateOf` dit ce qu'attend
 * un bloquant quand c'est une Barrière : la liste des tickets du Projet sur le tableau et la page Epic, les tickets que nomme la fiche (`linked`) dans le Panneau.
 * Un ticket fermé n'a plus de bloquant : il n'attend rien.
 */
export function awaitedGates(blockedBy: readonly string[], gateOf: (id: string) => IssueGate | undefined): AwaitedGate[] {
  return blockedBy.flatMap((id) => {
    const gate = gateOf(id);
    return gate ? [{ id, ...gate }] : [];
  });
}
