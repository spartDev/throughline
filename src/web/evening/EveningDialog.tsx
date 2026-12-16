import * as Dialog from '@radix-ui/react-dialog';
import { BookOpen, Check, MoonStar, Plus, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router';
import { useT } from '../i18n';
import { cx } from '../lib/cx';
import { focusElement } from '../lib/focus';
import { dialogOverlay } from '../ui/dialog';
import { ActionButton } from './ActionButton';
import { type Book, nextCreated, writeNote } from './book';
import { NoteForm } from './NoteForm';
import { answers, type Draft, draftOf, type EpisodeChoice, hasAnswer, type Note, type NoteProject } from './notes';
import { action, CopyNote, History, ReadNote } from './ReadNote';

interface Props {
  book: Book;
  day: string;
  projects: NoteProject[];
  episodes: EpisodeChoice[];
  from?: () => boolean;
  initialId?: string;
  refresh: () => Book;
  close: () => void;
}

type Panel =
  | { kind: 'write'; base?: Note; initial: Draft; draft: Draft; pending?: Note; submitted?: Draft }
  | { kind: 'read'; id: string }
  | { kind: 'history' };

function writing(day: string, base?: Note): Panel {
  const draft = draftOf(day, base);
  return { kind: 'write', base, initial: draft, draft };
}

const surface = 'fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] overflow-y-auto overscroll-contain rounded-2xl bg-float text-ink shadow-float outline-none wrap-anywhere data-[state=open]:animate-[palette-in_140ms_ease-out]';
const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 font-semibold text-accent-ink enabled:hover:underline disabled:bg-well disabled:text-ink-2';

type Exit = 'close' | 'history' | 'cancel';

function Confirm({ remove, uncertain, accept, cancel }: { remove: boolean; uncertain: boolean; accept: () => void; cancel: () => void }) {
  const { evening } = useT();
  const [from] = useState(() => document.activeElement);
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) cancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogOverlay} />
        <Dialog.Content className={cx(surface, 'max-w-[25rem] p-4 sm:p-6')} role="alertdialog"
          onCloseAutoFocus={(event) => { event.preventDefault(); focusElement(from); }}>
          <Dialog.Title className="text-lg font-bold">{remove ? evening.removeTitle : uncertain ? evening.leaveTitle : evening.discardTitle}</Dialog.Title>
          <Dialog.Description className="mt-1 text-ink-2">{remove ? evening.removeHint : uncertain ? evening.unverified : evening.discardHint}</Dialog.Description>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" className={action} onClick={cancel}>{remove ? evening.cancel : evening.stay}</button>
            <button type="button" className="min-h-11 rounded-lg border border-danger px-3 py-1.5 font-bold text-danger hover:bg-danger-soft" onClick={accept}>
              {remove ? evening.confirmRemove : uncertain ? evening.leave : evening.discard}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function EveningDialog({ book, day, projects, episodes, from, initialId, refresh, close }: Props) {
  const { evening, shell } = useT();
  const [panel, setPanel] = useState<Panel>(() => initialId ? { kind: 'read', id: initialId } : writing(day));
  const [confirm, setConfirm] = useState<Exit | Note>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<'conflict' | 'failed' | 'unverified' | 'saved' | 'removed'>();
  const content = useRef<HTMLDivElement>(null);
  const note = panel.kind === 'read' ? book.notes.find(({ id }) => id === panel.id) : undefined;
  const draft = panel.kind === 'write' ? panel : undefined;
  // Tant que l'écriture reste incertaine, même le texte initial ressaisi peut différer de la note enregistrée.
  const dirty = !!draft && (feedback === 'unverified' || JSON.stringify(draft.draft) !== JSON.stringify(draft.initial));
  const source = draft?.pending ?? draft?.base;
  const stored = source && book.notes.find(({ id }) => id === source.id);
  const conflict = source && book.problem !== 'blocked' && JSON.stringify(stored) !== JSON.stringify(draft?.base)
    && JSON.stringify(stored) !== JSON.stringify(source);
  const error = conflict ? 'conflict' : feedback === 'saved' || feedback === 'removed' ? undefined : feedback;
  // Une lecture ultérieure peut confirmer la version tentée. Ne jamais refermer le formulaire sur une saisie plus récente.
  useLayoutEffect(() => {
    if (busy || feedback !== 'unverified' || !draft?.pending || !stored || JSON.stringify(stored) !== JSON.stringify(draft.pending)) return;
    if (draft.draft !== draft.submitted) {
      setPanel({ kind: 'write', initial: draftOf(day, stored), draft: draft.draft, base: stored });
      setFeedback(undefined);
    } else {
      setConfirm(undefined);
      setPanel({ kind: 'read', id: stored.id });
      setFeedback('saved');
    }
  }, [busy, feedback, draft, stored, day]);
  const blocker = useBlocker(dirty);
  // Si Retour intervient pendant l'écriture, attendre son issue avant de proposer l'abandon.
  useEffect(() => {
    if (!dirty && blocker.state === 'blocked') blocker.reset();
  }, [blocker, dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function focusStart() {
    const area = content.current;
    if (area) {
      area.scrollTop = 0;
      focusElement(area.querySelector('textarea, h3'));
    }
  }
  useLayoutEffect(focusStart, [panel.kind]);

  function show(next: Panel) {
    setFeedback(undefined);
    setPanel(next);
  }

  function leave(destination: Exit, confirmed = false) {
    if (busy) return;
    if (dirty && !confirmed) return setConfirm(destination);
    if (destination === 'close') return close();
    if (destination === 'cancel' && draft?.base) return show({ kind: 'read', id: draft.base.id });
    show({ kind: 'history' });
  }

  async function persist(before: Note | null, after: Note | null, pending?: Note) {
    if (busy) return;
    setBusy(true);
    let result = await writeNote(before, after, pending);
    const latest = refresh();
    setBusy(false);
    if (result === 'failed' && feedback === 'unverified' && latest.problem === 'blocked') return;
    if (result === 'unverified') {
      const saved = latest.notes.find(({ id }) => id === (after ?? before)?.id);
      if (after ? JSON.stringify(saved) === JSON.stringify(after) : !latest.problem && !saved) result = 'ok';
      else if (!latest.problem || saved) result = 'failed';
    }
    if (result === 'unverified' || result === 'failed') {
      if (draft && after && (!pending || result === 'unverified')) {
        setPanel({ ...draft, base: before ?? undefined, pending: after, submitted: draft.draft });
      }
      return setFeedback(result);
    }
    if (result !== 'ok') return setFeedback(result);
    if (!after) {
      setPanel({ kind: 'history' });
      setFeedback('removed');
    } else {
      setPanel({ kind: 'read', id: after.id });
      setFeedback(draft ? 'saved' : undefined);
    }
  }

  function save() {
    if (!draft || !hasAnswer(draft.draft)) return;
    const base = error === 'conflict' ? null : draft.base ?? null;
    const pending = error === 'conflict' ? undefined : draft.pending;
    const data = answers(draft.draft, draft.base ?? draft.pending);
    const latest = book.notes.find((other) => other.day === data.day);
    const created = pending?.created ?? base?.created ?? nextCreated(latest?.created);
    const id = pending?.id ?? base?.id ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
    void persist(base, { version: 1, id, created, ...data }, pending);
  }

  const warning = error && <p role="alert" className="rounded-lg bg-danger-soft p-2 text-ink">{evening[error]}</p>;
  const blocking = blocker.state === 'blocked' && dirty && !busy;

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) leave('close'); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogOverlay} />
        <Dialog.Content
          ref={content} className={cx(surface, 'max-w-[36rem]')} aria-busy={busy}
          onClickCapture={(event) => { if (busy) { event.preventDefault(); event.stopPropagation(); } }}
          onOpenAutoFocus={(event) => { event.preventDefault(); focusStart(); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!from?.()) focusElement(document.querySelector('[data-evening]'));
          }}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
          <header className="on-side bg-side px-3 py-2 text-side-ink sm:px-5 sm:py-3">
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title className="flex items-center gap-2 text-xl font-bold tracking-tight">
                <MoonStar size={23} aria-hidden="true" className="shrink-0 text-mark" />{evening.title}
              </Dialog.Title>
              <Dialog.Close aria-label={shell.common.close} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-side-hover">
                <X size={20} aria-hidden="true" />
              </Dialog.Close>
            </div>
            <Dialog.Description className="mb-1 text-xs text-side-ink-2">{evening.privacy}</Dialog.Description>
          </header>

          <div className="flex min-w-0 flex-col gap-3 px-3 pt-2 pb-4 sm:px-5 sm:pb-5">
            <div className="flex flex-wrap justify-between gap-x-2">
              {panel.kind !== 'history' && (
                <button type="button" className={action} onClick={() => leave('history')}>
                  <BookOpen size={16} aria-hidden="true" />{evening.history}
                </button>
              )}
              {!draft && (
                <button type="button" className={action} onClick={() => show(writing(day))}>
                  <Plus size={17} aria-hidden="true" />{evening.another}
                </button>
              )}
              {draft && <span className="self-center text-xs text-ink-2">{evening.minimum}</span>}
            </div>
            {book.problem && <p role="alert" className="rounded-lg bg-well p-2 text-ink">{evening[book.problem]}</p>}
            {((feedback === 'saved' && note) || feedback === 'removed') && (
              <p role="status" aria-label={evening.title} className="flex items-center gap-2 text-accent"><Check size={16} aria-hidden="true" />{evening[feedback]}</p>
            )}
            {draft ? (
              <>
                <NoteForm draft={draft.draft} today={day} initialDay={draft.initial.day} projects={projects} episodes={episodes}
                  change={(value) => { if (!busy) setPanel({ ...draft, draft: value }); }} />
                {warning}
                <div className="flex flex-wrap items-start justify-end gap-2">
                  {(error || book.problem === 'blocked') && hasAnswer(draft.draft) && <CopyNote note={answers(draft.draft, draft.base ?? draft.pending)} projects={projects} />}
                  {draft.base && <button type="button" className={action} onClick={() => leave('cancel')}>{evening.cancel}</button>}
                  <ActionButton intent={error === 'conflict' ? 'separate' : 'save'} className={primary} disabled={!hasAnswer(draft.draft) || busy} onClick={save}>
                    {busy ? evening.saving : error === 'conflict' ? evening.separate : evening.save}
                  </ActionButton>
                </div>
              </>
            ) : (
              <>
                {warning}
                {panel.kind === 'history' ? (
                  <History notes={book.notes} projects={projects} read={(id) => show({ kind: 'read', id })} />
                ) : note ? (
                  <ReadNote
                    note={note} projects={projects} edit={() => show(writing(day, note))} remove={() => setConfirm(note)}
                    toggle={(index) => {
                      const questions = note.questions.map((question, i) => index === i ? { ...question, resolved: !question.resolved } : question);
                      void persist(note, { ...note, questions });
                    }}
                  />
                ) : <h3 tabIndex={-1}>{evening.gone}</h3>}
              </>
            )}
          </div>
          {(confirm || blocking) && (
            <Confirm
              remove={!blocking && typeof confirm === 'object'}
              uncertain={error === 'unverified'}
              cancel={() => { setConfirm(undefined); if (blocking) blocker.reset(); }}
              accept={() => {
                setConfirm(undefined);
                if (blocking) blocker.proceed();
                else if (typeof confirm === 'object') void persist(confirm, null);
                else if (confirm) leave(confirm, true);
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
