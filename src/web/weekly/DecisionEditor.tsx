import * as Dialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Confirm } from '../evening/Confirm';
import { ContributionDetails } from '../evening/ContributionDetails';
import { changeDecision, type ContributionView, type DecisionAttempt, proofFits, sameContribution } from '../evening/contributions';
import { choices, type DecisionDraft, decisionDraft, reviewDecision, textLimit } from '../evening/decision';
import { action, control, primary, surface } from '../evening/styles';
import { useDraftGuard } from '../evening/useDraftGuard';
import { useT } from '../i18n';
import { cx } from '../lib/cx';
import { focusContainer, focusElement } from '../lib/focus';
import { browserTimeZone } from '../lib/instant';
import { dialogOverlay } from '../ui/dialog';
import { currentLearning, type Scope, useDecisionSession } from './DecisionSession';

interface Props {
  item: ContributionView;
  scope: Scope;
}

function Fields({ draft, update, zone }: {
  draft: DecisionDraft; update: (draft: DecisionDraft) => void; zone: string;
}) {
  const { evening: { decision: words }, epics: { learning }, metrics } = useT();
  const group = useId();
  const change = (fields: Partial<DecisionDraft>) => update({ ...draft, ...fields });
  function entry(key: 'reason' | 'planBefore' | 'planAfter' | 'question', label: string) {
    return (
      <div className="min-w-0">
        <label className="font-bold" htmlFor={group + key}>{label}</label>
        {key === 'question' && <span className="ml-2 text-xs text-ink-2">{words.optional}</span>}
        <textarea id={group + key} className={cx(control, 'mt-1 field-sizing-content min-h-11 max-h-36 resize-y overflow-y-auto')}
          required={key !== 'question'} rows={key === 'question' ? 1 : 2} maxLength={textLimit} value={draft[key]}
          onChange={(event) => change({ [key]: event.target.value })} />
      </div>
    );
  }
  return (
    <>
      <fieldset className="min-w-0">
        <legend className="font-bold">{learning.decided}</legend>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {choices.map((choice) => (
            <label key={choice} className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2 text-ui font-semibold',
              draft.choice === choice ? 'border-accent bg-accent-soft text-accent' : 'border-line-strong hover:bg-hover')}>
              <input type="radio" name={group} value={choice} required className="size-4 shrink-0 accent-accent"
                checked={draft.choice === choice} onChange={() => change({ choice })} />
              {learning.choice[choice]}
            </label>
          ))}
        </div>
      </fieldset>
      {entry('reason', words.reason)}
      <div className={cx('grid min-w-0 gap-3', draft.choice !== 'maintain' && 'sm:grid-cols-2')}>
        {entry('planBefore', learning.before)}
        {draft.choice !== 'maintain' && entry('planAfter', learning.after)}
      </div>
      {entry('question', metrics.weekly.question)}
      <div className="grid min-w-0 gap-x-3 gap-y-1 sm:grid-cols-2">
        {(['decidedAt', 'availableAt'] as const).map((key) => (
          <div className="min-w-0" key={key}>
            <label htmlFor={group + key} className="font-bold">{key === 'decidedAt' ? words.decided : words.available}</label>
            {key === 'availableAt' && <span className="ml-2 text-xs text-ink-2">{words.optional}</span>}
            <input type="datetime-local" className={cx(control, 'mt-1 min-h-11')} id={group + key} aria-describedby={group}
              required={key === 'decidedAt'} value={draft[key]} onChange={(event) => change({ [key]: event.target.value })} />
          </div>
        ))}
        <p id={group} className="text-xs text-ink-2 sm:col-span-full">{words.times(zone)}</p>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-well px-3 py-2 font-semibold">
        <input type="checkbox" required checked={draft.confirmed} className="size-5 shrink-0 accent-accent"
          onChange={(event) => change({ confirmed: event.target.checked })} />
        {words.confirm}
      </label>
    </>
  );
}

/** L'instantané relu et la saisie vivent en dehors de la liste, même si une notification remplace la contribution. */
export function DecisionEditor({ item, scope }: Props) {
  const client = useQueryClient();
  const { review, show } = useDecisionSession();
  const close = () => show(undefined);
  const { evening, shell } = useT();
  const words = evening.decision;
  const [from] = useState(() => document.activeElement);
  const [initial] = useState(() => decisionDraft(item.decision, Date.now()));
  const [draft, setDraft] = useState(initial);
  const [discard, setDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'failed' | 'conflict' | 'unverified'>();
  const attempt = useRef<DecisionAttempt | undefined>(undefined);
  const pending = attempt.current;
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft) || !!pending;
  const live = review?.scope;
  const sameProject = live?.id === scope.id && live.listedOrigin === scope.origin
    && (live.learningOrigin === undefined || live.learningOrigin === scope.origin);
  // Une lecture temporairement impossible suspend la saisie. Seule la même version peut la réactiver.
  const current = sameProject && live.origin === scope.origin && live.zone === scope.zone && live.monday === scope.monday
    && !!review?.items.some((entry) => sameContribution(entry, item) || (pending && sameContribution(entry, pending.item)));
  const blocker = useDraftGuard(dirty);
  const blocking = blocker.state === 'blocked' && !busy;
  const active = useRef(current);
  useLayoutEffect(() => {
    active.current = current;
    return () => { active.current = false; };
  }, [current]);

  const { problem } = reviewDecision(draft, Date.now(), pending?.item.decision ?? item.decision);
  const fits = proofFits(item);
  const conflict = error === 'conflict' || !current;
  const message = conflict ? words.conflict : !fits ? words.tooLong : error ? evening[error]
    : problem && problem !== 'confirm' && (problem !== 'missing' || draft.confirmed) ? words[problem] : undefined;

  function cancel() {
    if (busy) return;
    if (dirty) setDiscard(true);
    else close();
  }

  async function save() {
    const { id, origin, monday, zone } = scope;
    if (!origin || problem || busy || conflict || !fits) return;
    const safe = () => active.current && zone === browserTimeZone() && !!currentLearning(client, scope);
    if (!safe()) return setError('conflict');
    setBusy(true);
    const result = await changeDecision({ id, origin }, monday, item, draft, safe, {
      pending, remember: (next) => { attempt.current = next; },
    });
    setBusy(false);
    if (result === 'ok') close();
    else setError(result);
  }

  const confirmation = (discard || blocking) && (
    <Confirm intent={pending ? 'unverified' : 'discard'}
      cancel={() => { setDiscard(false); if (blocking) blocker.reset(); }}
      accept={() => { if (blocking) blocker.proceed(); close(); }} />
  );
  if (!review) return confirmation;

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) cancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogOverlay} />
        <Dialog.Content className={cx(surface, 'max-w-[39rem] p-3 sm:p-5')} aria-busy={busy}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const id = attempt.current?.item.decision?.id;
            const action = id ? document.querySelector(`[data-decision="${id}"]`) : null;
            if (focusElement(action)) action?.scrollIntoView?.({ block: 'nearest' });
            else if (!focusElement(from)) focusContainer(document.getElementById('weekly-copy'));
          }}>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <Dialog.Title className="text-xl font-bold">{item.decision ? words.edit : words.record}</Dialog.Title>
            <Dialog.Close aria-label={shell.common.close} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-hover">
              <X size={20} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="mb-3 text-ui text-ink-2">{words.intro}</Dialog.Description>
          <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <fieldset className="flex min-w-0 flex-col gap-3" disabled={busy}>
              {!conflict && <div className="min-w-0 rounded-xl bg-well p-3"><ContributionDetails item={item} /></div>}
              {sameProject && fits && <Fields draft={draft} update={setDraft} zone={scope.zone} />}
            </fieldset>
            {message && <p role="alert" className="mt-2 rounded-lg bg-danger-soft p-2 text-ui text-ink">{message}</p>}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <button type="button" className={action} onClick={cancel} disabled={busy}>{evening.cancel}</button>
              <button type="submit" className={primary} disabled={!!problem || conflict || !fits || busy}>{busy ? evening.saving : words.save}</button>
            </div>
          </form>
          {confirmation}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
