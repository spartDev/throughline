/**
 * Les types de ticket qui ne sont pas du travail (CONTEXT.md, ADR 0010) : une Epic regroupe des Enfants, une Barrière attend quelque chose (l'utilisateur, un
 * délai, une PR, un run de CI, un autre ticket) pour un autre ticket. Ni l'une ni l'autre n'est jamais une Livraison, un Abandon ou un Renoncement ; ouvertes,
 * elles resteraient en Prêt, dans le Stock et le WIP, et fausseraient les comptes que tirent les métriques, les Signaux et les colonnes du kanban.
 *
 * Le type se lit tel que le Projet l'écrit (`issue_type`), jamais au titre (« Gate: human » n'est qu'un titre par défaut).
 */
const NOT_WORK: ReadonlySet<string> = new Set(['epic', 'gate']);

/**
 * Un ticket mesuré : tout ticket sauf une Epic et une Barrière. C'est la règle unique de l'exclusion : les mesures (`analyzeProject`, d'où viennent
 * les métriques, les Signaux, « Depuis votre dernière visite » et le Rapport de rétrospective), l'issue d'un ticket fermé (`analyzeFlow`), les origines
 * d'un Bug d'origine (`analyzeFailures`), les Enfants d'une Epic (`epicChildren`), le serveur qui dit ce qu'est un ticket fermé (`buildIssues`), les
 * cartes du kanban, la palette et le décompte de la liste des Epics l'appliquent tous. Un ticket non mesuré reste un ticket du Projet : son Panneau
 * s'ouvre, sa Chronologie se lit, et un ticket qui en dépend est en Blocage tant qu'il n'est pas fermé.
 */
export const isMeasured = (ticket: { type: string }): boolean => !NOT_WORK.has(ticket.type);

/** Une Barrière (CONTEXT.md) : un ticket de type `gate`, que le Projet pose sur un autre ticket pour le faire attendre. */
export const isGate = (ticket: { type: string }): boolean => ticket.type === 'gate';
