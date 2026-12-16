import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { useT } from '../i18n';
import { cx } from '../lib/cx';
import { focusElement } from '../lib/focus';
import { dialogOverlay } from '../ui/dialog';
import { action, surface } from './styles';

interface Props {
  intent: 'remove' | 'both' | 'withdraw' | 'decision' | 'unverified' | 'discard';
  accept: () => void;
  cancel: () => void;
  observation?: string;
  withDecision?: boolean;
  fallbackFocus?: () => void;
}

export function Confirm({ intent, accept, cancel, observation, withDecision, fallbackFocus }: Props) {
  const { evening } = useT();
  const { sharing } = evening;
  const [from] = useState(() => document.activeElement);
  const [title, hint, back, confirm] = {
    remove: [evening.removeTitle, evening.removeHint, evening.cancel, evening.confirmRemove],
    both: [evening.removeTitle, sharing.removeBoth, evening.cancel, evening.confirmRemove],
    decision: [evening.decision.removeTitle, evening.decision.removeHint, evening.cancel, sharing.confirm],
    withdraw: [sharing.withdrawTitle, sharing.withdrawHint, evening.cancel, sharing.confirm],
    unverified: [evening.leaveTitle, evening.unverified, evening.stay, evening.leave],
    discard: [evening.discardTitle, evening.discardHint, evening.stay, evening.discard],
  }[intent];
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) cancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogOverlay} />
        <Dialog.Content className={cx(surface, 'max-w-[25rem] p-4 sm:p-6')} role="alertdialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!focusElement(from)) fallbackFocus?.();
          }}>
          <Dialog.Title className="text-lg font-bold">{title}</Dialog.Title>
          <Dialog.Description className="mt-1 text-ink-2">{hint}{withDecision && <> {evening.decision.linked}</>}</Dialog.Description>
          {observation && <p className="mt-2 line-clamp-3 rounded-lg bg-well p-2 whitespace-pre-line">{observation}</p>}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" className={action} onClick={cancel}>{back}</button>
            <button type="button" className="min-h-11 rounded-lg border border-danger px-3 py-1.5 font-bold text-danger hover:bg-danger-soft" onClick={accept}>
              {confirm}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
