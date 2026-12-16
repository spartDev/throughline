import { CircleHelp, Lightbulb, Signpost } from 'lucide-react';
import { useId } from 'react';
import { addDays, mondayOf } from '../../domain/calendar';
import { projectList } from '../data/projectNames';
import { useFormat, useLanguage, type Language } from '../i18n';
import { epicName } from '../kanban/epics';
import { cx } from '../lib/cx';
import { type ContributionDraft, destinations, targetFor } from './contributions';
import { type Draft, type EpisodeChoice, isSourceKind, type Note, type NoteContext, type NoteProject, sourceKeys, sourceOf } from './notes';
import { control } from './styles';

interface FormProps {
  draft: Draft;
  change: (value: Draft) => void;
  today: string;
  initialDay: string;
  projects: NoteProject[];
  episodes: EpisodeChoice[];
}

export function projectText(context: NoteContext, projects: NoteProject[], language: Language) {
  const known = sourceOf(context, projects);
  if (!known) return context.project;
  const label = projectList([known], language);
  return projects.some((other) => other.id !== known.id && projectList([other], language) === label) ? [label, known.id].join(' · ') : label;
}

const keyOf = (context: NoteContext | null) => context ? JSON.stringify([context.project, context.episode?.epic, context.episode?.id]) : '';

/** Un choix suffit pour désigner un Projet ou l'un de ses épisodes déjà affichés dans le Brief. */
function ContextPicker({ draft, change, projects, episodes }: Omit<FormProps, 'today' | 'initialDay'>) {
  const { t: { evening }, language } = useLanguage();
  // L'ancien contexte reste un choix distinct si un autre dossier a repris le même identifiant.
  const current = draft.context && !sourceOf(draft.context, projects) ? 'previous' : keyOf(draft.context);
  const options = new Map<string, NoteContext>();
  const titles = new Map<string, string>();
  for (const { id, origin } of projects) {
    const context = { project: id, origin, episode: null };
    options.set(keyOf(context), context);
  }
  for (const { context, epic } of episodes) {
    if (!sourceOf(context, projects)?.canLink) continue;
    options.set(keyOf(context), context);
    const title = epicName(epic);
    titles.set(keyOf(context), title === epic.id ? title : [title, epic.id].join(' · '));
  }
  // Un épisode qui n'appelle plus d'action reste attaché à la note, même si son Projet a disparu.
  if (draft.context && !options.has(current)) options.set(current, draft.context);
  const choices = (withEpisode: boolean) => Array.from(options, ([key, context]) => {
    const { episode } = context;
    if (!!episode !== withEpisode) return null;
    const name = projectText(context, projects, language);
    const label = episode ? [name, titles.get(key) ?? episode.epic, episode.id].join(' · ') : name;
    return <option key={key} value={key}>{label}</option>;
  });
  return (
    <label className="min-w-0">
      <span className="mb-1 block text-xs font-semibold text-ink-2">{evening.project}</span>
      <select className={cx(control, 'min-h-11')} value={current} onChange={(event) => change({ ...draft, context: options.get(event.target.value) ?? null })}>
        <option value="">{evening.general}</option>
        {choices(false)}
        {titles.size || draft.context?.episode ? <optgroup label={evening.morning}>{choices(true)}</optgroup> : null}
      </select>
    </label>
  );
}

export function NoteForm({ draft, change, today, initialDay, projects, episodes }: FormProps) {
  const { t: { evening } } = useLanguage();
  const { formatDay } = useFormat();
  const hint = useId();
  const yesterday = addDays(today, -1);
  const days = new Set([today, yesterday, initialDay, draft.day]);
  const fields = [
    ['learned', Lightbulb, evening.learnedHint],
    ['decisions', Signpost, evening.decisionsHint],
    ['questions', CircleHelp, evening.questionsHint],
  ] as const;
  return (
    <>
      <div className="grid min-w-0 gap-3 rounded-xl bg-well p-3 sm:grid-cols-2">
        <label className="min-w-0">
          <span className="mb-1 block text-xs font-semibold text-ink-2">{evening.day}</span>
          <select className={cx(control, 'min-h-11')} value={draft.day} onChange={(event) => change({ ...draft, day: event.target.value })}>
            {Array.from(days, (day) => {
              const caption = day === today ? evening.today : day === yesterday ? evening.yesterday : '';
              return <option key={day} value={day}>{[caption, formatDay(day, { year: true })].filter(Boolean).join(' · ')}</option>;
            })}
          </select>
        </label>
        <ContextPicker draft={draft} change={change} projects={projects} episodes={episodes} />
      </div>
      {fields.map(([key, Icon, example]) => (
        <div key={key} className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2">
            <label htmlFor={hint + key} className="inline-flex items-center gap-2 text-sm font-semibold">
              <span className={cx('grid size-7 shrink-0 place-items-center rounded-lg', key === 'learned' ? 'bg-accent-soft text-accent'
                : key === 'decisions' ? 'bg-(--lavender) text-(--violet)' : 'bg-(--peach) text-(--warn)')}>
                <Icon size={16} aria-hidden="true" />
              </span>
              {evening[key]}
            </label>
            {key === 'questions' && <span id={hint} className="text-xs text-ink-2">{evening.perLine}</span>}
          </div>
          <textarea id={hint + key} rows={2} placeholder={example} value={draft[key]}
            className={cx(control, 'field-sizing-content min-h-[calc(2lh+1.25rem+2px)] max-h-[calc(6lh+1rem+2px)] resize-y overflow-y-auto')}
            aria-describedby={key === 'questions' ? hint : undefined}
            onChange={(event) => change({ ...draft, [key]: event.target.value })} />
        </div>
      ))}
    </>
  );
}

interface ContributionProps {
  note: Note;
  draft: ContributionDraft;
  projects: NoteProject[];
  change: (value: ContributionDraft) => void;
}

export function ContributionForm({ note, draft, projects, change }: ContributionProps) {
  const { t: { evening, epics, metrics }, language } = useLanguage();
  const words = evening.sharing;
  const { formatDay, formatDayRange } = useFormat();
  const hint = useId();
  const monday = mondayOf(draft.day);
  const available = destinations(note, projects);
  const selected = draft.context && sourceOf(draft.context, available);
  const original = draft.context ?? note.contribution?.context ?? note.context;
  const episode = selected && draft.context?.episode;
  return (
    <>
      <div>
        <h3 tabIndex={-1} className="w-fit text-lg font-bold">{note.contribution ? words.edit : words.prepare}</h3>
        <p className="text-ui text-ink-2">{words.local(metrics.weekly.share)}</p>
      </div>
      <div className="min-w-0 rounded-xl bg-well p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <time className="font-bold" dateTime={draft.day}>{formatDay(draft.day, { weekday: true, year: true })}</time>
          <span className="text-ui text-ink-2">{formatDayRange(monday, addDays(monday, 6))}</span>
        </div>
        <label className="mt-2 block min-w-0">
          <span className="mb-1 block text-xs font-semibold text-ink-2">{words.project}</span>
          <select className={cx(control, 'min-h-11')} required value={selected?.id ?? ''}
            onChange={(event) => {
              const next = available.find(({ id }) => id === event.target.value);
              change({ ...draft, context: next ? targetFor(note, next) : null });
            }}>
            <option value="">{words.chooseProject}</option>
            {available.map((project) => (
              <option key={project.id} value={project.id}>{projectText(targetFor(note, project), projects, language)}</option>
            ))}
          </select>
        </label>
        {episode && <p className="mt-1 text-ui font-semibold text-ink-2">{evening.episode(episode.epic, episode.id)}</p>}
        {!available.length || (original && !sourceOf(original, available)) ? (
          <p role="alert" className="mt-1 text-ui text-ink-2">{original ? words.lost : words.unavailable}</p>
        ) : null}
      </div>
      <label className="min-w-0">
        <span className="mb-1 block font-bold">{words.observation}</span>
        <textarea className={cx(control, 'field-sizing-content min-h-[calc(2lh+1.25rem+2px)] max-h-[calc(6lh+1rem+2px)] resize-y overflow-y-auto')}
          required rows={2} value={draft.observation} onChange={(event) => change({ ...draft, observation: event.target.value })} />
      </label>
      <div className="grid min-w-0 gap-2 sm:grid-cols-[2fr_3fr]">
        <label className="min-w-0">
          <span className="mb-1 block font-bold">{words.source}</span>
          <select className={cx(control, 'min-h-11')} required value={draft.sourceKind} onChange={(event) => {
            const kind = event.target.value;
            change({ ...draft, sourceKind: isSourceKind(kind) ? kind : '' });
          }}>
            <option value="">{words.chooseSource}</option>
            {Object.keys(sourceKeys).map((kind) => isSourceKind(kind) && (
              <option value={kind} key={kind}>{epics.learning[sourceKeys[kind]]}</option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          <span className="mb-1 block font-bold">{words.reference}</span>
          <textarea className={cx(control, 'field-sizing-content min-h-11 max-h-[calc(5lh+1rem+2px)] resize-y overflow-y-auto')}
            required aria-describedby={hint} rows={1} placeholder={words.example} value={draft.reference}
            onChange={(event) => change({ ...draft, reference: event.target.value })} />
        </label>
        <p id={hint} className="text-xs text-ink-2 sm:col-span-full">{words.help}</p>
      </div>
    </>
  );
}
