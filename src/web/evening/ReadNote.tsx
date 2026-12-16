import { ArrowUpRight, CalendarDays, Check, ChevronRight, Copy, Pencil, Trash2, Undo2 } from 'lucide-react';
import { useId, useState } from 'react';
import { addDays, mondayOf } from '../../domain/calendar';
import { type Messages, useFormat, useLanguage } from '../i18n';
import { cx } from '../lib/cx';
import { SignalsLink } from '../pages/DecisionQueue';
import { paths } from '../paths';
import { episodePath } from '../weekly/WeeklyLink';
import { ActionButton } from './ActionButton';
import { ContributionDetails } from './ContributionDetails';
import { availableWeek, destinations, viewOf } from './contributions';
import { projectText } from './NoteForm';
import { keyedQuestions, type Note, type NoteProject, sourceOf } from './notes';
import { action } from './styles';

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
      {result?.ok && <span role="status" aria-label={evening.copy} className="ml-2 text-ink-2">{evening.copied}</span>}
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
  prepare: () => void;
  withdraw: () => void;
  today: string;
  prepared: boolean;
}

function ForReview({ note, projects, prepare, withdraw, today, prepared }: Omit<NoteProps, 'edit' | 'remove' | 'toggle'>) {
  const { t: { evening, metrics }, language } = useLanguage();
  const words = evening.sharing;
  const { formatDayRange } = useFormat();
  const item = note.contribution;
  const context = item?.context ?? note.context;
  const available = destinations(note, projects);
  const known = context && sourceOf(context, available);
  const monday = mondayOf(item?.day ?? note.day);
  const wrongWeek = !availableWeek(item?.day ?? note.day, today);
  const problem = wrongWeek ? words.wrongWeek
    : context && !known ? words.lost : !available.length ? words.unavailable : undefined;
  return (
    <section data-prepared={prepared ? '' : undefined} className="min-w-0 rounded-xl border border-line bg-well px-3 py-2">
      {item ? (
        <>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <h4 className="font-bold">{words.prepared} · {projectText(item.context, projects, language)}</h4>
            <span className="text-ui text-ink-2">{formatDayRange(monday, addDays(monday, 6))}</span>
          </div>
          <ContributionDetails item={viewOf(item)} />
          {prepared && (
            <p role="status" aria-label={words.prepared} className="mt-2 flex items-center gap-2 text-accent">
              <Check size={16} aria-hidden="true" />{words.saved}
            </p>
          )}
          <p className="mt-2 text-ui text-ink-2">{item.decision ? evening.decision.locked : words.local(metrics.weekly.share)}</p>
        </>
      ) : !problem && <p className="text-ui text-ink-2">{words.hint}</p>}
      {problem && <p className="mt-1 text-ui font-medium text-ink-2">{problem}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-x-1">
        {item && known && !problem && (
          <SignalsLink to={{ pathname: paths.metrics(known.id), search: new URLSearchParams({ week: monday }).toString(), hash: '#weekly-copy' }}
            className={cx(action, 'border border-line-strong bg-panel')}>
            {words.see}<ArrowUpRight size={16} aria-hidden="true" />
          </SignalsLink>
        )}
        {available.length > 0 && !wrongWeek && !item?.decision && (
          <button type="button" className={cx(action, !item && 'border border-line-strong bg-panel')} onClick={prepare}>
            {item ? <Pencil size={15} aria-hidden="true" /> : <CalendarDays size={16} aria-hidden="true" />}
            {item ? words.edit : words.prepare}
          </button>
        )}
        {item && <button type="button" className="min-h-11 rounded-lg px-2.5 text-ui font-semibold text-danger hover:bg-danger-soft" onClick={withdraw}>{words.withdraw}</button>}
      </div>
    </section>
  );
}

export function ReadNote({ note, projects, edit, remove, toggle, prepare, withdraw, today, prepared }: NoteProps) {
  const { language, t } = useLanguage();
  const { evening } = t;
  const { formatDay } = useFormat();
  const entry = useId();
  const context = note.context;
  const episode = context?.episode;
  return (
    <>
      <div>
        <h3 tabIndex={-1} className="w-fit text-lg font-bold"><time dateTime={note.day}>{formatDay(note.day, { weekday: true, year: true })}</time></h3>
        {context && <p className="text-ink-2">{projectText(context, projects, language)}</p>}
        {context && episode && (sourceOf(context, projects)?.canLink ? (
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
            {keyedQuestions(note).map(({ text, resolved, key }, index) => (
              <li key={key} className="flex flex-wrap items-center gap-x-3 py-1">
                <span id={entry + index} className="min-w-0 flex-1 basis-36 text-ink-2">
                  {resolved && <span className="mr-2 inline-block rounded bg-accent-soft px-1.5 text-xs font-semibold text-accent">{evening.resolved}</span>}
                  {text}
                </span>
                <ActionButton intent={resolved ? 'reopen' : 'resolve'} className={action} aria-describedby={entry + index} onClick={() => toggle(index)}>
                  {resolved ? <Undo2 size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                  {resolved ? evening.reopen : evening.resolve}
                </ActionButton>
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
      <ForReview note={note} projects={projects} prepare={prepare} withdraw={withdraw} today={today} prepared={prepared} />
    </>
  );
}
