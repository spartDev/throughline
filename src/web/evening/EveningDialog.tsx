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
import { Confirm } from './Confirm';
import { availableWeek, type ContributionDraft, contributionDraft, prepare, ready, withoutContribution } from './contributions';
import { ContributionForm, NoteForm } from './NoteForm';
import { answers, type Contribution, type Draft, draftOf, type EpisodeChoice, hasAnswer, type Note, type NoteProject } from './notes';
import { CopyNote, History, ReadNote } from './ReadNote';
import { action, primary, surface } from './styles';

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

type Form<T> = { initial: T; draft: T; pending?: Note; submitted?: T };

type Panel =
  | ({ kind: 'write'; base?: Note } & Form<Draft>)
  | ({ kind: 'prepare'; base: Note } & Form<ContributionDraft>)
  | { kind: 'read'; id: string }
  | { kind: 'history' };

function writing(day: string, base?: Note): Panel {
  const draft = draftOf(day, base);
  return { kind: 'write', base, initial: draft, draft };
}

type Exit = 'close' | 'history' | 'cancel';

export default function EveningDialog({ book, day, projects, episodes, from, initialId, refresh, close }: Props) {
  const { evening, shell } = useT();
  const [panel, setPanel] = useState<Panel>(() => initialId ? { kind: 'read', id: initialId } : writing(day));
  const [confirm, setConfirm] = useState<Exit | { intent: 'remove' | 'both' | 'withdraw'; note: Note }>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<'conflict' | 'failed' | 'unverified' | 'saved' | 'removed' | { prepared: Contribution } | 'withdrawn'>();
  const content = useRef<HTMLDivElement>(null);
  const note = panel.kind === 'read' ? book.notes.find(({ id }) => id === panel.id) : undefined;
  const draft = panel.kind === 'write' || panel.kind === 'prepare' ? panel : undefined;
  // Une tentative à réconcilier peut avoir abouti. Même en cas de conflit au réessai, le texte initial ressaisi reste à protéger.
  const dirty = !!draft && (!!draft.pending || JSON.stringify(draft.draft) !== JSON.stringify(draft.initial));
  const source = draft?.pending ?? draft?.base;
  const stored = source && book.notes.find(({ id }) => id === source.id);
  const conflict = source && book.problem !== 'blocked' && JSON.stringify(stored) !== JSON.stringify(draft?.base)
    && JSON.stringify(stored) !== JSON.stringify(source);
  const error = conflict ? 'conflict' : feedback === 'conflict' || feedback === 'failed' || feedback === 'unverified' ? feedback : undefined;
  const success = feedback === 'withdrawn' && !note?.contribution ? evening.sharing.withdrawn
    : feedback === 'saved' || feedback === 'removed' ? evening[feedback] : undefined;
  // Une lecture ultérieure peut confirmer la version tentée. Ne jamais refermer le formulaire sur une saisie plus récente.
  useLayoutEffect(() => {
    if (busy || !draft?.pending || !stored || JSON.stringify(stored) !== JSON.stringify(draft.pending)) return;
    // Après un réessai refusé, l’écriture précédente peut être confirmée pour la première fois.
    if (feedback !== 'unverified' && !(feedback === 'failed' && draft.draft !== draft.submitted)) return;
    if (draft.draft !== draft.submitted) {
      setPanel(draft.kind === 'write'
        ? { kind: 'write', initial: draftOf(day, stored), draft: draft.draft, base: stored }
        : { kind: 'prepare', initial: contributionDraft(stored, projects), draft: draft.draft, base: stored });
      if (feedback === 'unverified') setFeedback(undefined);
    } else {
      setConfirm(undefined);
      setPanel({ kind: 'read', id: stored.id });
      setFeedback(draft.kind === 'prepare' && stored.contribution ? { prepared: stored.contribution } : 'saved');
    }
  }, [busy, feedback, draft, stored, day, projects]);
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
      // La note peut être longue. À l'ajout seulement, continuer directement vers le bilan.
      const review = area.querySelector('[data-prepared] a');
      if (focusElement(review)) {
        review?.scrollIntoView?.({ block: 'center' });
        return;
      }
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
    if (result === 'failed' && draft?.kind === 'prepare' && !availableWeek(draft.draft.day)) return;
    if (result === 'failed' && feedback === 'unverified' && latest.problem === 'blocked') return;
    if (result === 'unverified') {
      const saved = latest.notes.find(({ id }) => id === (after ?? before)?.id);
      if (after ? JSON.stringify(saved) === JSON.stringify(after) : !latest.problem && !saved) result = 'ok';
      else if (!latest.problem || saved) result = 'failed';
    }
    if (result === 'unverified' || result === 'failed') {
      if (draft && after && (!pending || result === 'unverified')) {
        setPanel(draft.kind === 'write'
          ? { ...draft, base: before ?? undefined, pending: after, submitted: draft.draft }
          : { ...draft, pending: after, submitted: draft.draft });
      }
      return setFeedback(result);
    }
    if (result !== 'ok') return setFeedback(result);
    if (!after) {
      setPanel({ kind: 'history' });
      setFeedback('removed');
    } else {
      setPanel({ kind: 'read', id: after.id });
      if (draft?.kind === 'prepare' && after.contribution) setFeedback({ prepared: after.contribution });
      else setFeedback(draft ? 'saved' : before?.contribution && !after.contribution ? 'withdrawn' : undefined);
    }
  }

  function save() {
    if (!draft) return;
    if (draft.kind === 'prepare') {
      if (error === 'conflict') return;
      const after = prepare(draft.base, draft.draft, projects);
      if (after) void persist(draft.base, after, draft.pending);
      else refresh(); // Le fuseau peut avoir changé sans retour au premier plan.
      return;
    }
    if (!hasAnswer(draft.draft)) return;
    const base = error === 'conflict' ? null : draft.base ?? null;
    const pending = error === 'conflict' ? undefined : draft.pending;
    const data = answers(draft.draft, draft.base ?? draft.pending);
    const latest = book.notes.find((other) => other.day === data.day);
    const created = pending?.created ?? base?.created ?? nextCreated(latest?.created);
    const id = pending?.id ?? base?.id ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
    // Une correction privée garde l'instantané tel quel. « À part » crée une note privée sans le dupliquer.
    void persist(base, base ? { ...base, ...data } : { version: 1, id, created, ...data }, pending);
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
              {draft?.kind === 'write' && <span className="self-center text-xs text-ink-2">{evening.minimum}</span>}
            </div>
            {book.problem && <p role="alert" className="rounded-lg bg-well p-2 text-ink">{evening[book.problem]}</p>}
            {success && (note || feedback === 'removed') && (
              <p role="status" aria-label={evening.title} className="flex items-center gap-2 text-accent"><Check size={16} aria-hidden="true" />{success}</p>
            )}
            {draft?.kind === 'prepare' ? (
              <>
                <ContributionForm note={draft.base} draft={draft.draft} projects={projects}
                  change={(value) => { if (!busy) setPanel({ ...draft, draft: value }); }} />
                {!availableWeek(draft.draft.day) && <p role="alert" className="text-ui text-ink-2">{evening.sharing.wrongWeek}</p>}
                {warning}
                <div className="flex flex-wrap items-start justify-end gap-2">
                  <button type="button" className={action} onClick={() => leave('cancel')}>{evening.cancel}</button>
                  <button type="button" className={primary} onClick={save}
                    disabled={busy || error === 'conflict' || !ready(draft.base, draft.draft, projects)}>
                    {busy ? evening.saving : draft.base.contribution ? evening.sharing.update : evening.sharing.add}
                  </button>
                </div>
              </>
            ) : draft ? (
              <>
                {draft.base?.contribution && <p className="rounded-lg bg-well p-2 text-ui text-ink-2">{evening.sharing.fixed}</p>}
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
                    note={note} projects={projects} today={day} edit={() => show(writing(day, note))}
                    prepared={typeof feedback === 'object' && JSON.stringify(feedback.prepared) === JSON.stringify(note.contribution)}
                    remove={() => setConfirm({ intent: note.contribution ? 'both' : 'remove', note })}
                    withdraw={() => setConfirm({ intent: 'withdraw', note })}
                    prepare={() => {
                      const initial = contributionDraft(note, projects);
                      show({ kind: 'prepare', base: note, initial, draft: initial });
                    }}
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
            <Confirm fallbackFocus={focusStart}
              intent={!blocking && typeof confirm === 'object' ? confirm.intent : error === 'unverified' ? 'unverified' : 'discard'}
              observation={typeof confirm === 'object' && confirm.intent === 'withdraw' ? confirm.note.contribution?.observation : undefined}
              cancel={() => { setConfirm(undefined); if (blocking) blocker.reset(); }}
              accept={() => {
                setConfirm(undefined);
                if (blocking) blocker.proceed();
                else if (typeof confirm === 'object') void persist(confirm.note, confirm.intent === 'withdraw' ? withoutContribution(confirm.note) : null);
                else if (confirm) leave(confirm, true);
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
