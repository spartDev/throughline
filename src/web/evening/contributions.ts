import { mondayOf } from '../../domain/calendar';
import type { Messages } from '../i18n';
import { availableWeek, readBook, writeNote } from './book';
import { type DecisionDraft, decisionView, freshId, reviewDecision, textLimit } from './decision';
import { type Contribution, isSourceKind, type Note, type NoteContext, type NoteProject, sourceKeys, sourceOf, visible } from './notes';

export { availableWeek } from './book';

export type ContributionDraft = Pick<Contribution, 'day' | 'observation' | 'reference'> & {
  context: Contribution['context'] | null;
  sourceKind: Contribution['sourceKind'] | '';
};

/** Si le Projet a changé de dossier, une proposition pour l'ancien ne doit pas y être transférée par mégarde. */
export function destinations(note: Note, projects: NoteProject[]) {
  const context = note.contribution?.context ?? note.context;
  return projects.filter(({ id, origin, canLink }) => canLink && (context?.project !== id || context.origin === origin));
}

export function targetFor(note: Note, { id, origin }: Pick<NoteProject, 'id' | 'origin'>) {
  // L’instantané prime sur une correction privée. En revenant à un autre Projet, retrouver l’épisode de la note.
  const context = [note.contribution?.context, note.context].find((item) => item?.project === id && item.origin === origin);
  return { project: id, origin, episode: context?.episode ?? null };
}

export function contributionDraft(note: Note, projects: NoteProject[]): ContributionDraft {
  const previous = note.contribution;
  const context = previous?.context ?? note.context;
  const project = context && sourceOf(context, destinations(note, projects));
  return {
    day: previous?.day ?? note.day, context: project ? targetFor(note, project) : null,
    observation: previous?.observation ?? note.learned, sourceKind: previous?.sourceKind ?? '', reference: previous?.reference ?? '',
  };
}

export function ready(note: Note, draft: ContributionDraft, projects: NoteProject[]) {
  return !note.contribution?.decision && draft.context && sourceOf(draft.context, destinations(note, projects))
    && draft.day === (note.contribution?.day ?? note.day) && availableWeek(draft.day)
    && isSourceKind(draft.sourceKind) && visible(draft.observation) && visible(draft.reference);
}

/** Une révision neuve à chaque geste volontaire, même si le texte a retrouvé une ancienne formulation. */
export function prepare(note: Note, draft: ContributionDraft, projects: NoteProject[]): Note | undefined {
  const { day, observation, reference, sourceKind, context } = draft;
  if (!context || !sourceKind || !ready(note, draft, projects)) return;
  const revision = freshId();
  const target = targetFor(note, { id: context.project, origin: context.origin });
  return { ...note, version: 2, contribution: { day, observation, reference, sourceKind, context: target, revision } };
}

export function withoutContribution(note: Note): Note {
  const { id, created, day, context, learned, decisions, questions } = note;
  return { version: 1, id, created, day, context, learned, decisions, questions };
}

/** Seuls les champs relus et la révision à reconnaître sont accessibles au Bilan. */
export type ContributionView = Omit<Contribution, 'context'> & Pick<NoteContext, 'episode'>;

export function viewOf({ day, context, observation, reference, sourceKind, revision, decision }: Contribution): ContributionView {
  const episode = context.episode && { epic: context.episode.epic, id: context.episode.id };
  return { day, episode, observation, reference, sourceKind, revision, decision: decision && decisionView(decision) };
}

type Destination = Pick<NoteProject, 'id' | 'origin'>;

function forReview({ id, origin }: Destination, monday: string) {
  const { notes, problem } = readBook();
  const entries = new Map<string, { note: Note; view: ContributionView } | null>();
  for (const note of notes) {
    const item = note.contribution;
    if (!item || item.context.project !== id || item.context.origin !== origin || mondayOf(item.day) !== monday) continue;
    // Deux révisions identiques ne permettent pas de retrouver sans ambiguïté la note à modifier.
    entries.set(item.revision, entries.has(item.revision) ? null : { note, view: viewOf(item) });
  }
  return { entries, problem };
}

export function readContributions(project: Destination, monday: string): ContributionView[] {
  const { entries } = forReview(project, monday);
  return Array.from(entries.values()).flatMap((entry) => entry ? [entry.view] : [])
    .sort((a, b) => a.day.localeCompare(b.day) || a.revision.localeCompare(b.revision));
}

export function sameContribution(a: ContributionView, b: ContributionView) {
  return a.revision === b.revision && JSON.stringify(a) === JSON.stringify(b);
}

function current(project: Destination, monday: string, seen: ContributionView) {
  const { entries, problem } = forReview(project, monday);
  if (problem === 'blocked') return 'failed' as const;
  const entry = entries.get(seen.revision);
  if (!entry?.note.contribution || !sameContribution(entry.view, seen)) return 'conflict' as const;
  return entry.note;
}

export async function withdraw(project: Destination, monday: string, seen: ContributionView, stillCurrent?: () => boolean) {
  const note = current(project, monday, seen);
  return typeof note === 'string' ? note : writeNote(note, withoutContribution(note), undefined, stillCurrent);
}

export const proofFits = (item: ContributionView) => item.observation.length <= textLimit && item.reference.length <= textLimit;

/** Le formulaire peut reconnaître son écriture sans jamais recevoir la note privée. */
export interface DecisionAttempt {
  item: ContributionView;
  matches: (other: Note) => boolean;
}

/** Garder la dernière version privée, mais refuser toute autre version de la contribution relue. */
export async function changeDecision(
  project: Destination, monday: string, seen: ContributionView, draft?: DecisionDraft, stillCurrent?: () => boolean,
  retry?: { pending?: DecisionAttempt; remember: (attempt: DecisionAttempt) => void },
) {
  const pending = retry?.pending;
  const note = current(project, monday, pending?.item ?? seen);
  if (typeof note === 'string') return note;
  if (pending && !pending.matches(note)) return 'conflict' as const;
  const { day, observation, sourceKind, reference, context, decision } = note.contribution;
  const snapshot = { day, observation, sourceKind, reference, context, revision: freshId() };
  if (!draft) {
    if (!decision) return 'conflict' as const;
    return writeNote(note, { ...note, version: 2, contribution: snapshot }, undefined, stillCurrent);
  }
  const { value } = reviewDecision(draft, Date.now(), decision);
  if (!value || !proofFits(seen)) return 'failed' as const;
  const next = { id: decision?.id ?? 'a-' + freshId(), evidenceId: decision?.evidenceId ?? 'e-' + freshId(), ...value };
  // Une vérification tardive peut suffire. Si la saisie a continué, garder les identifiants déjà écrits.
  if (pending && JSON.stringify(decisionView(next)) === JSON.stringify(pending.item.decision)) return 'ok' as const;
  const after = { ...note, version: 3 as const, contribution: { ...snapshot, decision: next } };
  const result = await writeNote(note, after, undefined, stillCurrent);
  if (retry && (result === 'unverified' || result === 'ok')) {
    const expected = JSON.stringify(after);
    retry.remember({ item: viewOf(after.contribution), matches: (other) => JSON.stringify(other) === expected });
  }
  return result;
}

/** Le retrait de quatre espaces forme un bloc littéral Markdown, y compris pour les retours à la ligne collés. */
export function contributionsText(items: ContributionView[], t: Messages) {
  if (!items.length) return '';
  const { sharing } = t.evening;
  const words = t.evening.decision;
  const { learning } = t.epics;
  const sections = items.map(({ day, episode, observation, sourceKind, reference, decision }) => [
    episode ? [day, t.evening.episode(episode.epic, episode.id)].join(' · ') : day,
    observation, [sharing.proof, learning[sourceKeys[sourceKind]]].join(' · '), reference,
    ...(decision ? [
      ...(decision.availableAt ? [[learning.available, decision.availableAt].join(' · ')] : []),
      [words.team, learning.choice[decision.choice], decision.decidedAt].join(' · '),
      [words.reason, decision.reason].join(' · '),
      [decision.choice === 'maintain' ? learning.state.maintained : learning.before, decision.planBefore].join(' · '),
      ...(decision.planAfter ? [[learning.after, decision.planAfter].join(' · ')] : []),
      ...(decision.question ? [[t.metrics.weekly.question, decision.question].join(' · ')] : []),
    ] : []),
  ].join('\n').split(/\r\n?|[\n\u0085\u2028\u2029]/).map((line) => '    ' + line).join('\n'));
  return [[sharing.from, sharing.declared].join(' · '), ...sections].join('\n\n');
}
