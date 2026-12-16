import type { CivilDay } from '../../domain/calendar';
import type { IssueEpic, Project } from '../data/types';
import { isInvisibleText } from '../lib/invisibleText';

/** Le même identifiant d'URL peut passer d'un dossier à l'autre. L'empreinte locale (FNV-1a sur 64 bits)
 * sert seulement à les distinguer, sans enregistrer le chemin et sans dépendre du nom affiché. */
export function projectOrigin({ path, prefix }: Pick<Project, 'path' | 'prefix'>) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(JSON.stringify([path, prefix]))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

export type NoteProject = Pick<Project, 'id' | 'name' | 'unnamed'> & { origin: string; canLink: boolean };

export interface NoteContext {
  project: string;
  origin?: string;
  episode: { epic: string; id: string } | null;
}

export interface EpisodeChoice {
  context: NoteContext;
  epic: IssueEpic;
}

export function sourceOf(context: NoteContext, projects: NoteProject[]) {
  return projects.find(({ id, origin }) => id === context.project && origin === context.origin);
}

interface Question {
  text: string;
  resolved: boolean;
}

export const sourceKeys = {
  user_observation: 'userObservation', metric: 'metric', test_result: 'testResult', interview: 'interview',
} as const;

export type SourceKind = keyof typeof sourceKeys;
export const isSourceKind = (value: unknown): value is SourceKind => typeof value === 'string' && Object.hasOwn(sourceKeys, value);

/** L'instantané est indépendant de la date, du contexte et du texte actuels de la note. */
export interface Contribution {
  revision: string;
  day: CivilDay;
  context: Required<NoteContext>;
  observation: string;
  sourceKind: SourceKind;
  reference: string;
}

export type Note = ({ version: 1; contribution?: never } | { version: 2; contribution: Contribution }) & {
  id: string;
  created: number;
  day: CivilDay;
  context: NoteContext | null;
  learned: string;
  decisions: string;
  questions: Question[];
};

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

/** Le focus suit la question dans sa note, même quand un autre onglet réordonne ou résout les lignes. */
export function keyedQuestions(note: Note) {
  const occurrences = new Map<string, number>();
  return note.questions.map((question) => {
    const rank = (occurrences.get(question.text) ?? 0) + 1;
    occurrences.set(question.text, rank);
    return { ...question, key: note.id + '/' + rank + '/' + question.text };
  });
}

export function toResume(notes: Note[], today: CivilDay) {
  return notes.flatMap((note) => note.day < today
    ? keyedQuestions(note).flatMap(({ key, resolved }, index) => resolved ? [] : [{ note, index, key }])
    : []);
}
