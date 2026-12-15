import { Check, ClipboardCopy, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { SectionTitle } from '../pages/Page';

type Result = 'idle' | 'copying' | 'copied' | 'failed';

/** Le texte est déjà celui de l'aperçu. Écrire pendant le geste permet aussi la copie sur Safari. */
function Copy({ text, anonymous = false }: { text: string; anonymous?: boolean }) {
  const words = useT().metrics.weekly;
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<Result>('idle');
  const action = anonymous ? words.anonymous : words.copy;
  const preview = anonymous ? words.previewAnonymous : words.preview;
  const copied = anonymous ? words.copiedAnonymous : words.copied;
  const Icon = state === 'copied' ? Check : state === 'failed' ? TriangleAlert : ClipboardCopy;

  useEffect(() => {
    if (state === 'idle' || state === 'copying') return;
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    setState('copying');
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="min-w-0">
      <button
        type="button" aria-disabled={state === 'copying'} onClick={() => { if (state !== 'copying') void copy(); }}
        className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-line bg-panel px-3 text-ui font-semibold hover:bg-hover"
      >
        <Icon aria-hidden="true" size={16} />
        {state === 'copied' ? copied : action}
      </button>
      <p aria-live="polite" className={state === 'failed' ? 'mt-1 text-danger' : 'sr-only'}>
        {state === 'failed' ? words.failed : state === 'copied' ? copied : ''}
      </p>
      <details className="min-w-0" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="min-h-11 cursor-pointer py-3 text-ui font-medium text-accent hover:underline">{preview}</summary>
        <div role="region" aria-label={preview} tabIndex={0} className="max-h-96 overflow-y-auto rounded-lg border border-line bg-well">
          <pre className="wrap-anywhere p-3 font-mono text-xs leading-5 whitespace-pre-wrap">{open ? text : null}</pre>
        </div>
      </details>
    </div>
  );
}

export function ReviewCopies({ full, anonymous }: { full: string; anonymous: string }) {
  const words = useT().metrics.weekly;
  return (
    <section className="flex min-w-0 flex-col gap-3 wrap-anywhere" aria-labelledby="weekly-copy">
      <SectionTitle id="weekly-copy">{words.share}</SectionTitle>
      <p className="text-ink-2">{words.privacy}</p>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Copy text={full} />
        <Copy anonymous text={anonymous} />
      </div>
    </section>
  );
}
