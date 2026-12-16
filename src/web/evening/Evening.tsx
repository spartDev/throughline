import { ArrowUpRight, MessageCircleQuestion, Moon } from 'lucide-react';
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dayOf } from '../../domain/calendar';
import type { Project, SignalsResponse } from '../data/types';
import { useFormat, useT } from '../i18n';
import { focusContainer, focusElement, focusIsAdrift } from '../lib/focus';
import { browserTimeZone } from '../lib/instant';
import { useButtonFocus } from './ActionButton';
import { EVENING_KEY, readBook } from './book';
import { type EpisodeChoice, projectOrigin, toResume } from './notes';

const EveningDialog = lazy(() => import('./EveningDialog'));
const today = () => dayOf(Date.now(), browserTimeZone());

/** Le jour peut changer sans lecture du serveur, à minuit ou en voyage. Le jour d'une saisie en cours, lui, est fixé à l'ouverture. */
function useToday() {
  const [day, setDay] = useState(today);
  useEffect(() => {
    let timer: number;
    const tick = () => {
      setDay(today());
      window.clearTimeout(timer);
      timer = window.setTimeout(tick, 60_000 - Date.now() % 60_000);
    };
    tick();
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return day;
}

interface Opening {
  from?: () => boolean;
  episodes: EpisodeChoice[];
  id?: string;
}

/** Le dialogue appartient à l'accueil, au-dessus de ses états de chargement, de réussite, d'erreur et d'absence de Projet. */
export function useEvening(known?: Project[], response?: SignalsResponse) {
  const { evening: words, shell } = useT();
  const day = useToday();
  const [book, setBook] = useState(readBook);
  const [opening, setOpening] = useState<Opening>();
  // « Actualiser » relit les Signaux seuls. Un identifiant réattribué ne suffit plus à relier les deux lectures.
  const projects = useMemo(() => {
    const measured = new Map(response?.projects.map((item) => [item.id, item]));
    return (known ?? []).map((project) => ({
      id: project.id, name: project.name, unnamed: project.unnamed, origin: projectOrigin(project),
      canLink: project.status === 'ok' && (!response || (!project.unnamed && measured.get(project.id)?.name === project.name)),
    }));
  }, [known, response]);
  const refresh = () => {
    const latest = readBook();
    setBook(latest);
    return latest;
  };
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(EVENING_KEY)) refresh();
    };
    window.addEventListener('storage', changed);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.removeEventListener('storage', changed);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);

  // Le paysage remplace le bouton de chargement. Seul le bouton qui détenait le focus le transmet.
  const triggerRef = useButtonFocus();

  const open = (id?: string, from?: () => boolean) => {
    refresh();
    // Figer l'origine des rappels à l'ouverture, même si la liste des Projets change pendant la saisie.
    const brief = response?.brief;
    const episodes: EpisodeChoice[] = [];
    for (const { project, epic, episodeId } of brief ? [...brief.apply, ...brief.effects] : []) {
      const source = projects.find((candidate) => candidate.id === project);
      if (source?.canLink) episodes.push({ context: { project, origin: source.origin, episode: { epic: epic.id, id: episodeId } }, epic });
    }
    setOpening({ from, id, episodes });
  };
  const pending = toResume(book.notes, day);
  return {
    trigger: () => (
      <button ref={triggerRef} type="button" data-evening="" aria-haspopup="dialog" onClick={() => open()}
        className="inline-flex min-h-10 w-fit max-w-full items-center gap-2 rounded-xl border border-line bg-panel px-3 py-1.5 wrap-anywhere text-xs font-semibold text-accent shadow-panel hover:bg-accent-soft focus-visible:ring-2 focus-visible:ring-panel pointer-coarse:min-h-11">
        <Moon size={16} aria-hidden="true" className="shrink-0 text-(--violet)" />
        {words.title}
      </button>
    ),
    pending: pending.length > 0,
    reminder: () => <Reminder items={pending} show={open} />,
    dialog: opening && (
      <Suspense fallback={<p role="status" aria-label={words.title}>{shell.common.loading}</p>}>
        <EveningDialog
          day={day} book={book} refresh={refresh} projects={projects}
          episodes={opening.episodes} from={opening.from} initialId={opening.id} close={() => setOpening(undefined)}
        />
      </Suspense>
    ),
  };
}

function Reminder({ items, show }: { items: ReturnType<typeof toResume>; show: (id: string, from: () => boolean) => void }) {
  const heading = useId();
  const { evening } = useT();
  const { formatCount, formatDay } = useFormat();
  const [first, ...rest] = items;
  // Passer de la première ligne à la liste dépliable remonte le bouton. Le dialogue peut rester ouvert entre-temps.
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  // Le résumé n'a pas de clé de question. Garder le composant monté même quand le dernier rappel disparaît.
  const leaving = useRef<string | null | undefined>(undefined);
  function restore(key: string) {
    const button = buttons.current.get(key);
    if (!button) return false;
    const list = button.closest('details');
    if (list) list.open = true;
    return focusElement(button);
  }
  useLayoutEffect(() => {
    const key = leaving.current;
    leaving.current = undefined;
    if (key === undefined || !focusIsAdrift() || (key && restore(key))) return;
    if (!focusContainer(document.getElementById(heading))) focusElement(document.querySelector('[data-evening]'));
  });
  if (!first) return null;
  const row = ({ note, index, key }: (typeof items)[number]) => (
    <button key={key} type="button" aria-haspopup="dialog" onClick={() => show(note.id, () => restore(key))}
      ref={(button) => {
        if (!button) return;
        buttons.current.set(key, button);
        return () => {
          if (document.activeElement === button) leaving.current = key;
          buttons.current.delete(key);
        };
      }}
      className="group flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl px-4 py-2.5 text-left wrap-anywhere hover:bg-hover">
      <span className="sr-only">{evening.source}</span>
      <span className="line-clamp-2 min-w-0 flex-1 font-medium text-ink group-hover:underline">{note.questions[index]!.text}</span>
      <time className="text-xs text-ink-2" dateTime={note.day}>{formatDay(note.day)}</time>
      <ArrowUpRight size={16} aria-hidden="true" className="shrink-0 text-accent" />
    </button>
  );
  return (
    <section aria-labelledby={heading} className="min-w-0 rounded-2xl border border-line bg-panel pt-3 shadow-panel">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 wrap-anywhere">
        <MessageCircleQuestion size={16} aria-hidden="true" className="shrink-0 text-accent" />
        <h2 id={heading} className="text-base font-semibold tracking-tight text-ink">{evening.resume}</h2>
        <span className="tnum rounded-md bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">{evening.count(formatCount(items.length), items.length)}</span>
      </div>
      {row(first)}
      {rest.length > 0 && (
        <details className="border-t border-line">
          <summary ref={(summary) => {
            if (!summary) return;
            return () => { if (document.activeElement === summary) leaving.current = null; };
          }} className="min-h-11 cursor-pointer px-4 py-3 font-medium text-accent hover:underline">{evening.more}</summary>
          <ol className="divide-y divide-line">
            {rest.map((item) => <li key={item.key}>{row(item)}</li>)}
          </ol>
        </details>
      )}
    </section>
  );
}
