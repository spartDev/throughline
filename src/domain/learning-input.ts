/**
 * Contrat v1 (ADR 0012). Le lecteur donne seulement l'objet JSON de l'Epic ou son texte. Les champs restent déclaratifs.
 * Ne jamais propager une entrée par décomposition : ni les autres clés, ni une correction incomprise ne doivent passer.
 */
type Fields = Record<string, unknown>;
class InvalidEpisode extends Error {}

function fields(value: unknown): Fields {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || 'supersedesId' in value || 'project' in value || 'projectId' in value) throw new InvalidEpisode();
  return value as Fields;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > 64) throw new InvalidEpisode();
  return value;
}

function text(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 2048) throw new InvalidEpisode();
  if (/^[\p{White_Space}\p{Default_Ignorable_Code_Point}\u2800\ufff9-\ufffb]*$/u.test(value)) return undefined;
  return value.trim();
}

/** Aucune normalisation des identifiants : deux références distinctes le restent. */
function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,127}$/u.test(value)) throw new InvalidEpisode();
  return value;
}

function oneOf<const T extends string>(value: unknown, allowed: readonly T[]): T {
  const match = allowed.find((item) => item === value);
  if (!match) throw new InvalidEpisode();
  return match;
}

/**
 * undefined si la date manque, null si elle est illisible. Date.parse seule normalise le 30 février et 24 h.
 * La vérification du jour se fait dans le calendrier écrit, avant le passage en UTC.
 */
function instant(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(value)) return null;
  const day = value.slice(0, 10);
  if (day.startsWith('0000') || !Number.isFinite(Date.parse(value)) || !new Date(day).toISOString().startsWith(day)) return null;
  return value;
}

function experiment(row: Fields) {
  const days = row.observeAfterDays;
  if (days !== undefined && (typeof days !== 'number' || !Number.isSafeInteger(days) || days < 0 || days > 36500)) throw new InvalidEpisode();
  return {
    description: text(row.description), startedAt: instant(row.startedAt),
    observationAnchorAt: instant(row.observationAnchorAt), observeAfterDays: days,
  };
}

function evidenceOf(value: unknown) {
  const row = fields(value);
  return {
    id: id(row.id), availableAt: instant(row.availableAt), sourceKind: text(row.sourceKind),
    reference: text(row.reference), observation: text(row.observation),
    verdict: row.verdict === undefined ? undefined : oneOf(row.verdict, ['confirmed', 'refuted', 'inconclusive']),
  };
}

function arbitrationOf(value: unknown) {
  const row = fields(value);
  return {
    id: id(row.id), evidenceIds: list(row.evidenceIds).map(id), decisiveEvidenceId: id(row.decisiveEvidenceId),
    decidedAt: instant(row.decidedAt), choice: oneOf(row.choice, ['scale', 'adjust', 'stop', 'investigate', 'maintain']),
    reason: text(row.reason), planBefore: text(row.planBefore), planAfter: text(row.planAfter),
  };
}

function changeOf(value: unknown) {
  const row = fields(value);
  const reference = text(row.reference);
  if (row.basis === 'history' && reference && row.reference !== reference) throw new InvalidEpisode();
  return {
    id: id(row.id), arbitrationId: id(row.arbitrationId), effectiveAt: instant(row.effectiveAt),
    kind: row.kind === undefined ? undefined : oneOf(row.kind, ['declined_ticket', 'delivered_ticket', 'control_applied']),
    reference, basis: row.basis === undefined ? undefined : oneOf(row.basis, ['history', 'declared']),
  };
}

function followUp(row: Fields) {
  return {
    question: text(row.question), observedAt: instant(row.observedAt), observation: text(row.observation),
    reference: text(row.reference), verdict: row.verdict === undefined ? undefined : oneOf(row.verdict, ['achieved', 'missed', 'inconclusive']),
  };
}

export type Evidence = ReturnType<typeof evidenceOf>;
export type Arbitration = ReturnType<typeof arbitrationOf>;
export type Change = ReturnType<typeof changeOf>;
export type Episode = ReturnType<typeof episodeOf>;

/** Une clôture déjà connue du Projet peut contredire une date même si le type du changement manque. */
export function closureReference({ basis, kind, reference }: Change): string | undefined {
  if (basis !== 'history' || kind === 'control_applied') return;
  return reference && /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,254}$/u.test(reference) ? reference : undefined;
}

function episodeOf(value: unknown) {
  const row = fields(value);
  const evidence = list(row.evidence === undefined ? [] : row.evidence).map(evidenceOf);
  const arbitrations = list(row.arbitrations === undefined ? [] : row.arbitrations).map(arbitrationOf);
  const changes = list(row.changes === undefined ? [] : row.changes).map(changeOf);

  // Chacun des trois carnets a ses identifiants, et aucune référence ne traverse la limite de l'épisode.
  const proofs = new Set(evidence.map((item) => item.id));
  const decisions = new Set(arbitrations.map((item) => item.id));
  const decisive = new Set(arbitrations.map((item) => item.decisiveEvidenceId));
  if (proofs.size !== evidence.length || decisions.size !== arbitrations.length || decisive.size !== arbitrations.length
    || new Set(changes.map((item) => item.id)).size !== changes.length) throw new InvalidEpisode();
  for (const { evidenceIds, decisiveEvidenceId } of arbitrations) {
    if (!evidenceIds.includes(decisiveEvidenceId) || new Set(evidenceIds).size !== evidenceIds.length
      || evidenceIds.some((key) => !proofs.has(key))) throw new InvalidEpisode();
  }
  // La lignée atteste une seule dernière clôture par ticket. Deux identifiants de changement ne la dédoublent pas.
  const tickets = new Set<string>();
  for (const { arbitrationId, basis, reference } of changes) {
    if (!decisions.has(arbitrationId)) throw new InvalidEpisode();
    if (basis !== 'history' || !reference) continue;
    if (tickets.has(reference)) throw new InvalidEpisode();
    tickets.add(reference);
  }
  return {
    id: id(row.id), targetAtStart: text(row.targetAtStart), hypothesis: text(row.hypothesis), decisionRule: text(row.decisionRule),
    experiment: row.experiment === undefined ? undefined : experiment(fields(row.experiment)),
    evidence, arbitrations, changes, followUp: row.followUp === undefined ? undefined : followUp(fields(row.followUp)),
  };
}

export interface LearningInput {
  episodes: Episode[];
  /** Une partie au moins n'est pas interprétable. */
  invalid: boolean;
}

/** En revanche, seuls un Renoncement ou une Livraison justifient de lire la lignée du Projet (ADR 0012). */
export function collectHistoryReferences(input: LearningInput, local: Set<string>) {
  for (const { changes } of input.episodes) {
    for (const change of changes) {
      if (change.kind !== 'declined_ticket' && change.kind !== 'delivered_ticket') continue;
      const reference = closureReference(change);
      if (reference) local.add(reference);
    }
  }
}

/** Les épisodes sont autonomes. Deux homonymes sont tous deux ambigus, même si l'un des deux est par ailleurs illisible. */
export function parseLearning(source: unknown): LearningInput {
  const invalid = { episodes: [], invalid: true };
  try {
    // Le serveur SQL intercale des espaces après les virgules et les deux-points. La limite porte sur le même objet compact dans les deux modes.
    if (typeof source === 'string' && source.length > 131_072) return invalid;
    const entry = fields(typeof source === 'string' ? JSON.parse(source) : source);
    if (JSON.stringify(entry).length > 65_536) return invalid;
    if (entry.version !== 1) return invalid;
    const rows = list(entry.episodes);
    const episodes: Episode[] = [];
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const row of rows) {
      try {
        const key = id((row as Fields | null)?.id);
        if (seen.has(key)) duplicates.add(key);
        seen.add(key);
        episodes.push(episodeOf(row));
      } catch (error) {
        if (!(error instanceof InvalidEpisode)) throw error;
      }
    }
    // L'historique d'un changement peut couvrir toute la lignée. Borner aussi le total de l'Epic, pas seulement chaque épisode.
    if (episodes.reduce((total, item) => total + item.changes.length, 0) > 64) return invalid;
    const unique = episodes.filter((episode) => !duplicates.has(episode.id));
    return { episodes: unique, invalid: unique.length !== rows.length };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RangeError || error instanceof InvalidEpisode) return invalid;
    throw error;
  }
}
