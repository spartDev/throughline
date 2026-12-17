import { instant } from './metadata';

/** Seules ces informations quittent le lecteur. Aucune référence ni pièce déclarée dans les autres vues. */
export type DecisionDeclaration =
  | { source: 'structured'; question: string; requestedAt: string; optionCount: number; recommendation?: { label: string; reason: string } }
  | { source: 'invalid' };

type Fields = Record<string, unknown>;
const invalid = { source: 'invalid' } as const;

export const MAX_COMPACT_DECISION_LENGTH = 65_536;
// Chaque unité UTF-16 peut s’écrire sur six caractères ASCII (\uXXXX). Cette marge couvre aussi les espaces ajoutés aux séparateurs par Dolt.
export const MAX_SERIALIZED_DECISION_LENGTH = 6 * MAX_COMPACT_DECISION_LENGTH;

function fields(value: unknown, keys: string[]): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).every((key) => keys.includes(key));
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2048 && /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}\u2800\ufff9-\ufffb]/u.test(value);
}

const list = (value: unknown): value is unknown[] => Array.isArray(value) && value.length <= 64;

function piece(value: unknown): boolean {
  return fields(value, ['type', 'label', 'reference']) && text(value.type) && text(value.label) && text(value.reference);
}

/**
 * ADR 0020. Le lecteur Dolt a vérifié que la clé est un objet, reçu tel quel ou sérialisé par le serveur SQL.
 * Valider aussi les champs non publiés. Une demande mal formée ne doit pas sortir partiellement ni masquer le ticket.
 */
export function parseDecision(source: unknown): DecisionDeclaration {
  try {
    if (typeof source === 'string' && source.length > MAX_SERIALIZED_DECISION_LENGTH) return invalid;
    const entry: unknown = typeof source === 'string' ? JSON.parse(source) : source;
    if (!fields(entry, ['version', 'question', 'requestedAt', 'options', 'recommendation', 'provided', 'missing'])
      || entry.version !== 1 || JSON.stringify(entry).length > MAX_COMPACT_DECISION_LENGTH) return invalid;
    const { question, options, recommendation, provided, missing } = entry;
    const requestedAt = instant(entry.requestedAt);
    if (!text(question) || !requestedAt || !list(options)) return invalid;
    if (provided !== undefined && !(list(provided) && provided.every(piece))) return invalid;
    if (missing !== undefined && !(list(missing) && missing.every(text))) return invalid;

    const labels = new Map<string, string>();
    for (const option of options) {
      if (!fields(option, ['id', 'label', 'consequence'])) return invalid;
      const { id, label, consequence } = option;
      if (typeof id !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,127}$/u.test(id) || labels.has(id) || !text(label) || !text(consequence)) return invalid;
      labels.set(id, label.trim());
    }
    const summary = { source: 'structured', question: question.trim(), requestedAt, optionCount: labels.size } as const;
    if (recommendation === undefined) return summary;
    if (!fields(recommendation, ['optionId', 'reason']) || typeof recommendation.optionId !== 'string' || !text(recommendation.reason)) return invalid;
    const label = labels.get(recommendation.optionId);
    return label ? { ...summary, recommendation: { label, reason: recommendation.reason.trim() } } : invalid;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof RangeError) return invalid;
    throw error;
  }
}
