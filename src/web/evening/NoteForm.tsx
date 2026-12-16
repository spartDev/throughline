import { CircleHelp, Lightbulb, Signpost } from 'lucide-react';
import { useId } from 'react';
import { addDays } from '../../domain/calendar';
import { projectList } from '../data/projectNames';
import { useFormat, useLanguage, type Language } from '../i18n';
import { epicName } from '../kanban/epics';
import { cx } from '../lib/cx';
import { type Draft, type EpisodeChoice, type NoteContext, type NoteProject, sourceOf } from './notes';

const control = 'block w-full min-w-0 rounded-lg border border-ink-3 bg-panel px-2.5 py-2 text-[1rem] leading-6 text-ink placeholder:text-ink-3 focus:outline-2 focus:outline-offset-2 focus:outline-accent sm:text-ui';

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
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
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
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
            <label htmlFor={hint + key} className="inline-flex items-center gap-2 font-bold">
              <Icon size={17} aria-hidden="true" className="shrink-0 text-accent" />
              {evening[key]}
            </label>
            {key === 'questions' && <span id={hint} className="text-xs text-ink-2">{evening.perLine}</span>}
          </div>
          <textarea id={hint + key} rows={2} placeholder={example} value={draft[key]}
            className={cx(control, 'field-sizing-content min-h-[calc(2lh+1rem+2px)] max-h-[calc(6lh+1rem+2px)] resize-y overflow-y-auto')}
            aria-describedby={key === 'questions' ? hint : undefined}
            onChange={(event) => change({ ...draft, [key]: event.target.value })} />
        </div>
      ))}
    </>
  );
}
