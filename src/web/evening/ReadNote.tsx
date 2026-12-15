import { Check, ChevronRight, Copy, Pencil, Trash2, Undo2 } from 'lucide-react';
import { useId, useState } from 'react';
import { type Messages, useFormat, useLanguage } from '../i18n';
import { cx } from '../lib/cx';
import { SignalsLink } from '../pages/DecisionQueue';
import { episodePath } from '../weekly/WeeklyLink';
import { projectText } from './NoteForm';
import { type Note, type NoteProject, sourceOf } from './notes';

export const action = 'inline-flex min-h-11 min-w-11 max-w-full items-center justify-center gap-2 rounded-lg px-2.5 py-1.5 text-ui font-semibold text-accent hover:bg-accent-soft';

type Content = Pick<Note, 'day' | 'context' | 'learned' | 'decisions' | 'questions'>;

function forAgent(note: Content, label: string, words: Messages['evening']) {
  const sections = [`# ${words.title} · ${note.day}`];
  if (note.context) {
    const { project, episode } = note.context;
    const parts = [label];
    if (label !== project) parts.push(project);
    const context = [words.context + ' · ' + parts.join(' · ')];
    if (episode) context.push(words.episode(episode.epic, episode.id));
    sections.push(context.join('\n'));
  }
  if (note.learned) sections.push(`## ${words.learned}\n${note.learned}`);
  if (note.decisions) sections.push(`## ${words.decisions}\n${note.decisions}`);
  for (const resolved of [false, true]) {
    const items = note.questions.filter((question) => question.resolved === resolved);
    if (items.length) sections.push([`## ${resolved ? words.closedQuestions : words.questions}`, ...items.map(({ text }) => '- ' + text)].join('\n'));
  }
  return sections.join('\n\n');
}

/** Le texte proposé en repli est celui du clic, même si un autre onglet modifie ensuite la note. */
export function CopyNote({ note, projects }: { note: Content; projects: NoteProject[] }) {
  const { language, t: { evening } } = useLanguage();
  const [result, setResult] = useState<{ text: string; ok: boolean }>();
  const copy = async () => {
    const label = note.context ? projectText(note.context, projects, language) : '';
    const text = forAgent(note, label, evening);
    try {
      await navigator.clipboard.writeText(text);
      setResult({ text, ok: true });
    } catch {
      setResult({ text, ok: false });
    }
  };
  return (
    <div className="min-w-0">
      <button type="button" className={cx(action, 'border border-line-strong')} onClick={copy}>
        <Copy size={16} aria-hidden="true" className="shrink-0" />{evening.copy}
      </button>
      {result?.ok && <span role="status" className="ml-2 text-ink-2">{evening.copied}</span>}
      {result && !result.ok && (
        <>
          <p role="alert" className="mt-2 text-ink">{evening.copyFailed}</p>
          <textarea readOnly rows={5} aria-label={evening.manual} value={result.text} onFocus={(event) => event.target.select()}
            className="mt-2 block w-full rounded-lg border border-ink-3 bg-panel p-2 text-ink focus:outline-2 focus:outline-accent" />
        </>
      )}
    </div>
  );
}

interface ListProps {
  notes: Note[];
  projects: NoteProject[];
  read: (id: string) => void;
}

export function History({ notes, projects, read }: ListProps) {
  const { language, t: { evening } } = useLanguage();
  const { formatDay } = useFormat();
  const days = new Map<string, Note[]>();
  for (const note of notes) {
    const group = days.get(note.day) ?? [];
    group.push(note);
    days.set(note.day, group);
  }
  return (
    <>
      <h3 tabIndex={-1} className="w-fit text-lg font-bold">{evening.history}</h3>
      {notes.length === 0 && <p className="text-ink-2">{evening.empty}</p>}
      {Array.from(days, ([day, entries]) => (
        <section key={day} className="min-w-0">
          <h4 className="mb-1 text-xs font-bold tracking-wide text-ink-2 uppercase">
            <time dateTime={day}>{formatDay(day, { year: true, weekday: true })}</time>
          </h4>
          <ol className="divide-y divide-line rounded-xl border border-line">
            {entries.map((note) => (
              <li key={note.id}>
                <button type="button" onClick={() => read(note.id)} className="flex min-h-11 w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-hover">
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-ink-2">{note.context ? projectText(note.context, projects, language) : evening.general}</span>
                    <span className="line-clamp-2 font-medium">{note.learned || note.decisions || note.questions[0]?.text}</span>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-accent" />
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </>
  );
}

interface NoteProps {
  note: Note;
  projects: NoteProject[];
  edit: () => void;
  remove: () => void;
  toggle: (index: number) => void;
}

export function ReadNote({ note, projects, edit, remove, toggle }: NoteProps) {
  const { language, t } = useLanguage();
  const { evening } = t;
  const { formatDay } = useFormat();
  const entry = useId();
  const context = note.context;
  const episode = context?.episode;
  // Si un autre onglet réordonne les lignes, le bouton qui a le focus doit suivre sa question.
  const occurrences = new Map<string, number>();
  const questionKey = (text: string) => {
    const rank = (occurrences.get(text) ?? 0) + 1;
    occurrences.set(text, rank);
    return rank + '/' + text;
  };
  return (
    <>
      <div>
        <h3 tabIndex={-1} className="w-fit text-lg font-bold"><time dateTime={note.day}>{formatDay(note.day, { weekday: true, year: true })}</time></h3>
        {context && <p className="text-ink-2">{projectText(context, projects, language)}</p>}
        {context && episode && (sourceOf(context, projects) ? (
          <SignalsLink className="inline-flex min-h-11 items-center font-medium text-accent underline underline-offset-2"
            to={episodePath(context.project, episode.epic, episode.id, new URLSearchParams())}>
            {t.metrics.weekly.see(episode.id, episode.epic)}
          </SignalsLink>
        ) : <p className="text-ink-2">{episode.epic} · {episode.id}</p>)}
      </div>
      {(['learned', 'decisions'] as const).map((key) => note[key] && (
        <section key={key}>
          <h4 className="font-bold">{evening[key]}</h4>
          <p className="mt-1 whitespace-pre-wrap text-ink-2">{note[key]}</p>
        </section>
      ))}
      {note.questions.length > 0 && (
        <section>
          <h4 className="font-bold">{evening.allQuestions}</h4>
          <ul className="mt-1 divide-y divide-line">
            {note.questions.map(({ text, resolved }, index) => (
              <li key={questionKey(text)} className="flex flex-wrap items-center gap-x-3 py-1">
                <span id={entry + index} className="min-w-0 flex-1 basis-36 text-ink-2">
                  {resolved && <span className="mr-2 inline-block rounded bg-accent-soft px-1.5 text-xs font-semibold text-accent">{evening.resolved}</span>}
                  {text}
                </span>
                <button type="button" className={action} aria-describedby={entry + index} onClick={() => toggle(index)}>
                  {resolved ? <Undo2 size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                  {resolved ? evening.reopen : evening.resolve}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap items-start gap-2 border-t border-line pt-3">
        <CopyNote note={note} projects={projects} />
        <button type="button" className={action} onClick={edit}><Pencil size={15} aria-hidden="true" />{evening.edit}</button>
        <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2.5 font-semibold text-danger hover:bg-danger-soft" onClick={remove}>
          <Trash2 size={15} aria-hidden="true" />{evening.remove}
        </button>
      </div>
    </>
  );
}
