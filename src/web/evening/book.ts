import { addDays } from '../../domain/calendar';
import { withStorage } from '../lib/storage';
import { type Note, visible } from './notes';

export const EVENING_KEY = 'throughline:evening:';

export interface Book {
  notes: Note[];
  problem: 'unreadable' | 'blocked' | null;
}

const record = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item);
const identifier = (item: unknown): item is string => typeof item === 'string' && visible(item) && !/[\\/\p{Cc}]/u.test(item);
const question = (item: unknown) => record(item) && typeof item.text === 'string' && visible(item.text)
  && item.text === item.text.trim() && !/[\r\n]/.test(item.text) && typeof item.resolved === 'boolean';

function context(item: unknown) {
  if (item === null) return true;
  if (!record(item) || !identifier(item.project)) return false;
  const episode = item.episode;
  return episode === null || (record(episode) && identifier(episode.epic) && identifier(episode.id));
}

function valid(item: unknown): item is Note {
  return record(item) && item.version === 1 && identifier(item.id) && typeof item.created === 'number' && Number.isSafeInteger(item.created)
    && typeof item.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.day) && addDays(item.day, 0) === item.day
    && context(item.context) && typeof item.learned === 'string' && typeof item.decisions === 'string'
    && Array.isArray(item.questions) && item.questions.every(question)
    && (visible(item.learned) || visible(item.decisions) || item.questions.length > 0);
}

export function readBook(): Book {
  return withStorage<Book>((storage) => {
    const notes: Note[] = [];
    let problem: Book['problem'] = null;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(EVENING_KEY)) continue;
      const value = storage.getItem(key);
      if (value === null) continue;
      try {
        const item: unknown = JSON.parse(value);
        if (valid(item) && key === EVENING_KEY + item.id) notes.push(item);
        else problem = 'unreadable';
      } catch {
        problem = 'unreadable';
      }
    }
    notes.sort((a, b) => a.day === b.day ? b.created - a.created : a.day < b.day ? 1 : -1);
    return { notes, problem };
  }) ?? { notes: [], problem: 'blocked' };
}

type Result = 'ok' | 'conflict' | 'failed';

/** Une clé par note, y compris entre onglets. Comparer à la version réellement lue avant d'écrire ou de supprimer. */
export async function writeNote(before: Note | null, after: Note | null): Promise<Result> {
  const id = before?.id ?? after?.id;
  if (!id || (after && (after.id !== id || !valid(after)))) return 'failed';
  const key = EVENING_KEY + id;
  const write = (): Result => withStorage<Result>((storage) => {
    const expected = before && JSON.stringify(before);
    if (storage.getItem(key) !== expected) return 'conflict';
    const value = after && JSON.stringify(after);
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
    return storage.getItem(key) === value ? 'ok' : 'failed';
  }) ?? 'failed';
  try {
    return navigator.locks ? await navigator.locks.request(key, write) : write();
  } catch {
    return 'failed';
  }
}
