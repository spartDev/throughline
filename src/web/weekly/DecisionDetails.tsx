import * as Dialog from '@radix-ui/react-dialog';
import { ArrowUpRight, ClipboardCopy, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { ProjectLearning } from '../../domain/weekly';
import { action, primary, surface } from '../evening/styles';
import { useFormat, useT } from '../i18n';
import { cx } from '../lib/cx';
import { focusContainer, focusElement } from '../lib/focus';
import { dialogOverlay } from '../ui/dialog';
import { type Decided, locateDecision } from './decisionHandoff';
import { episodePath } from './WeeklyLink';

interface Props {
  item: Decided;
  projectId: string;
  epics: ProjectLearning['epics'];
  busy: boolean;
  edit: () => void;
  preview: () => void;
  remove: () => void;
}

export function DecisionDetails({ item, projectId, epics, busy, edit, preview, remove }: Props) {
  const { evening: { decision: words }, epics: { learning }, metrics } = useT();
  const { formatInstant } = useFormat();
  const [params] = useSearchParams();
  const { choice, decidedAt, availableAt, reason, planBefore, planAfter, question } = item.decision;
  const status = locateDecision(item, epics);
  const found = typeof status === 'object' && status;
  return (
    <div className="mt-3 min-w-0 rounded-xl bg-well px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h3 className="font-bold">{words.team} · {learning.choice[choice]}</h3>
        <span className="text-ui font-semibold text-accent">{found ? words.found : words.local}</span>
      </div>
      <p className="text-ui text-ink-2">
        <time dateTime={decidedAt}>{formatInstant(decidedAt)}</time>
        {availableAt && <> · {learning.available} <time dateTime={availableAt}>{formatInstant(availableAt)}</time></>}
      </p>
      <p className="mt-2 whitespace-pre-wrap">{reason}</p>
      <div className={cx('mt-2 grid min-w-0 gap-2', planAfter && 'sm:grid-cols-2')}>
        <div className="min-w-0 rounded-lg bg-panel px-3 py-2">
          <p className="text-xs font-semibold text-ink-2">{planAfter ? learning.before : learning.state.maintained}</p>
          <p className="whitespace-pre-wrap">{planBefore}</p>
        </div>
        {planAfter && (
          <div className="min-w-0 rounded-lg bg-panel px-3 py-2">
            <p className="text-xs font-semibold text-ink-2">{learning.after}</p>
            <p className="font-semibold whitespace-pre-wrap">{planAfter}</p>
          </div>
        )}
      </div>
      {question && <p className="mt-2 whitespace-pre-wrap"><strong>{metrics.weekly.question}</strong> {question}</p>}
      {found && (
        <Link to={episodePath(projectId, found.epic, found.id, params)} className={action}>
          {metrics.weekly.see(found.id, found.epic)} <ArrowUpRight aria-hidden="true" className="shrink-0" size={16} />
        </Link>
      )}
      {status === 'mismatch' && <p className="mt-2 rounded-lg bg-danger-soft p-2 text-ui">{words.mismatch}</p>}
      <div className="mt-2 flex flex-wrap gap-x-1 gap-y-1">
        <button type="button" data-decision={item.decision.id} className={cx(action, 'border border-line-strong bg-panel')} aria-haspopup="dialog" disabled={busy} onClick={preview}>
          <ClipboardCopy size={16} aria-hidden="true" className="shrink-0" />{words.copy}
        </button>
        <button type="button" className={action} aria-haspopup="dialog" disabled={busy} onClick={edit}>
          <Pencil size={15} aria-hidden="true" className="shrink-0" />{words.edit}
        </button>
        <button type="button" className="min-h-11 rounded-lg px-2 text-ui font-medium text-danger hover:bg-danger-soft" disabled={busy} onClick={remove}>
          {words.remove}
        </button>
      </div>
    </div>
  );
}

export function AgentPreview({ text, state, copy, close }: {
  text: string; state?: 'copying' | 'copied' | 'failed' | 'previousFailed'; copy: () => void; close: () => void;
}) {
  const { evening: { decision: words }, metrics, shell } = useT();
  const [from] = useState(() => document.activeElement);
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogOverlay} />
        <Dialog.Content className={cx(surface, 'max-w-[44rem] p-4 sm:p-6')}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!focusElement(from)) focusContainer(document.getElementById('weekly-copy'));
          }}>
          <Dialog.Title className="text-lg font-bold">{words.preview}</Dialog.Title>
          <Dialog.Description className="mt-1 text-ui text-ink-2">{words.privacy}</Dialog.Description>
          <div role="region" aria-label={words.preview} tabIndex={0} className="mt-3 max-h-[50dvh] overflow-y-auto rounded-lg border border-line bg-well">
            <pre className="wrap-anywhere p-3 font-mono text-xs leading-5 whitespace-pre-wrap">{text}</pre>
          </div>
          {(state === 'failed' || state === 'previousFailed') && <p role="alert" className="mt-2 text-danger">{metrics.weekly[state]}</p>}
          {state === 'copied' && <p role="status" aria-label={words.preview} className="mt-2 text-accent">{words.copied}</p>}
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Dialog.Close className={action}>{shell.common.close}</Dialog.Close>
            <button type="button" className={primary} aria-disabled={state === 'copying'} onClick={copy}>{words.send}</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
