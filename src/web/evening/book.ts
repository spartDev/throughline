import { addDays, dayOf, MIN_CUSTOM_DAY, mondayOf } from '../../domain/calendar';
import { browserTimeZone } from '../lib/instant';
import { withStorage } from '../lib/storage';
import { textLimit, validDecision } from './decision';
import { type Contribution, isSourceKind, type Note, visible } from './notes';

export const EVENING_KEY = 'throughline:evening:';
const MAX_CREATED = Date.UTC(10000, 0, 1) - 1;

/** Départager deux créations à la même milliseconde sans dépasser les dates à quatre chiffres. */
export function nextCreated(previous = 0) {
  return Math.min(MAX_CREATED, Math.max(Date.now(), previous + 1));
}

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
  if (item.origin !== undefined && (typeof item.origin !== 'string' || !/^[0-9a-f]{16}$/.test(item.origin))) return false;
  const episode = item.episode;
  return episode === null || (record(episode) && identifier(episode.epic) && identifier(episode.id));
}

const day = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;

export function availableWeek(day: string, today = dayOf(Date.now(), browserTimeZone())) {
  const monday = mondayOf(day);
  return monday >= MIN_CUSTOM_DAY && monday <= mondayOf(today);
}

function contribution(item: unknown, version: unknown) {
  return record(item) && typeof item.revision === 'string' && /^[0-9a-f]{32}$/.test(item.revision)
    && day(item.day) && mondayOf(item.day) >= MIN_CUSTOM_DAY
    && record(item.context) && context(item.context) && item.context.origin !== undefined
    && isSourceKind(item.sourceKind) && typeof item.observation === 'string' && visible(item.observation)
    && typeof item.reference === 'string' && visible(item.reference)
    && (version === 2 ? item.decision === undefined : version === 3 && validDecision(item.decision, Date.now())
      && item.observation.length <= textLimit && item.reference.length <= textLimit);
}

function valid(item: unknown): item is Note {
  return record(item) && (item.version === 1 ? item.contribution === undefined : contribution(item.contribution, item.version))
    && identifier(item.id) && typeof item.created === 'number' && Number.isSafeInteger(item.created)
    && item.created >= 0 && item.created <= MAX_CREATED
    && day(item.day)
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

type Result = 'ok' | 'conflict' | 'failed' | 'unverified';

/** Une mise en forme du JSON ne change pas la version lue. Une clé illisible n'est jamais une clé libre. */
function matches(raw: string | null, note: Note | null) {
  if (raw === null || note === null) return raw === note;
  const value = JSON.stringify(note);
  if (raw === value) return true;
  try {
    return JSON.stringify(JSON.parse(raw)) === value;
  } catch {
    return false;
  }
}

/** L'ajout, la correction et le retrait d'un Arbitrage ne remplacent jamais l'observation qu'il explique. */
function sameProof(a: Contribution, b: Contribution) {
  return a.day === b.day && a.sourceKind === b.sourceKind && a.reference === b.reference && a.observation === b.observation
    && a.context.project === b.context.project && a.context.origin === b.context.origin
    && a.context.episode?.epic === b.context.episode?.epic && a.context.episode?.id === b.context.episode?.id;
}

/** Une clé par note, y compris entre onglets. Comparer à la version réellement lue avant d'écrire ou de supprimer. */
export async function writeNote(before: Note | null, after: Note | null, pending?: Note, stillCurrent?: () => boolean): Promise<Result> {
  const id = before?.id ?? after?.id;
  if (!id || (after && after.id !== id)) return 'failed';
  if (before?.contribution && after?.contribution && (before.version === 3 || after.version === 3)
    && !sameProof(before.contribution, after.contribution)) return 'failed';
  const key = EVENING_KEY + id;
  const write = (): Result => withStorage<Result>((storage) => {
    // L'origine du Projet peut être devenue incertaine pendant l'attente d'un verrou.
    if (stillCurrent && !stillCurrent()) return 'conflict';
    // L'horloge a pu reculer : une décision devenue future rendrait toute la note illisible.
    if (after && !valid(after)) return 'failed';
    const current = storage.getItem(key);
    // Au réessai, l'écriture précédente peut déjà être là. Si le texte a évolué depuis,
    // remplacer cette version précise, jamais celle qu'un autre onglet aurait modifiée.
    if (pending && matches(current, pending)) {
      if (matches(current, after)) return 'ok';
    } else if (!matches(current, before)) return 'conflict';
    // La semaine peut être devenue future en attendant le verrou. Les corrections privées et le retrait restent possibles.
    const item = after?.contribution;
    if (item && item.revision !== before?.contribution?.revision && !availableWeek(item.day)) return 'failed';
    if (after === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(after));
    const check = () => withStorage(() => matches(storage.getItem(key), after));
    const verified = check() || check();
    if (verified === undefined) return 'unverified';
    return verified ? 'ok' : 'failed';
  }) ?? 'failed';
  try {
    return navigator.locks ? await navigator.locks.request(key, write) : write();
  } catch {
    return 'failed';
  }
}
