import type { CivilDay } from '../../domain/calendar';
import { isInvisibleText } from '../lib/invisibleText';

/** Une référence suffit. Le nom du Projet se lit à l'affichage et une note survit au retrait de sa source. */
export interface NoteContext {
  project: string;
  episode: { epic: string; id: string } | null;
}

interface Question {
  text: string;
  resolved: boolean;
}

export interface Note {
  version: 1;
  id: string;
  created: number;
  day: CivilDay;
  context: NoteContext | null;
  learned: string;
  decisions: string;
  questions: Question[];
}

export type Draft = Pick<Note, 'day' | 'context' | 'learned' | 'decisions'> & { questions: string };

export function draftOf(today: CivilDay, note?: Note): Draft {
  return {
    day: note?.day ?? today,
    context: note?.context ?? null,
    learned: note?.learned ?? '',
    decisions: note?.decisions ?? '',
    questions: note?.questions.map((question) => question.text).join('\n') ?? '',
  };
}

export const visible = (text: string) => !isInvisibleText(text.replace(/\p{Cc}/gu, ''));
export const hasAnswer = (draft: Draft) => visible(draft.learned) || visible(draft.decisions) || visible(draft.questions);

/**
 * À texte inchangé, la résolution suit la question quand on réordonne les lignes. Deux lignes identiques restent deux
 * questions. On reprend leurs états dans l'ordre de leurs occurrences, une seule fois chacun.
 */
export function answers(draft: Draft, note?: Note) {
  const states = new Map<string, boolean[]>();
  for (const { text, resolved } of (note?.questions ?? []).toReversed()) {
    const stack = states.get(text) ?? [];
    stack.push(resolved);
    states.set(text, stack);
  }
  const questions = draft.questions.split(/\r\n?|\n/).map((line) => line.trim()).filter(visible)
    .map((text) => ({ text, resolved: states.get(text)?.pop() ?? false }));
  return { ...draft, learned: visible(draft.learned) ? draft.learned : '', decisions: visible(draft.decisions) ? draft.decisions : '', questions };
}

export function toResume(notes: Note[], today: CivilDay) {
  return notes.flatMap((note) => note.day < today
    ? note.questions.flatMap((question, index) => question.resolved ? [] : [{ note, index }])
    : []);
}
