import { Check, ClipboardCopy, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import type { ProjectLearning, ReviewWeek } from '../../domain/weekly';
import { projectOrigin } from '../../shared/project-origin';
import type { Project } from '../data/types';
import { useLanguage, useT } from '../i18n';
import { focusContainer, focusIsAdrift } from '../lib/focus';
import { SectionTitle } from '../pages/Page';
import { type Editing, type Editor, type Scope, useContributions } from './Contributions';
import { AgentPreview } from './DecisionDetails';
import { DecisionEditor } from './DecisionEditor';

type Target = 'full' | 'anonymous' | 'agent';

type Result =
  | { state: 'copying' }
  | { state: 'failed' | 'copied'; target: Target; scope: string; text: string };

function Copy({ text, anonymous = false, state, copy }: {
  text: string; anonymous?: boolean; state?: Result['state']; copy: (anonymous: boolean) => void;
}) {
  const words = useT().metrics.weekly;
  const [open, setOpen] = useState(false);
  const action = anonymous ? words.anonymous : words.copy;
  const preview = anonymous ? words.previewAnonymous : words.preview;
  const copied = anonymous ? words.copiedAnonymous : words.copied;
  const Icon = state === 'copied' ? Check : state === 'failed' ? TriangleAlert : ClipboardCopy;

  return (
    <div className="min-w-0">
      <button
        type="button" aria-disabled={state === 'copying'} onClick={() => copy(anonymous)}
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

interface Texts { full: string; anonymous: string; epics: ProjectLearning['epics'] }

function Copies({ scope, epics, editor, full, anonymous, result, write }: Texts & {
  scope: Scope; editor: Editor; result?: Result; write: (target: Target, text: string) => void;
}) {
  const words = useT().metrics.weekly;
  const contributions = useContributions(scope, epics, editor);
  const { preview } = contributions;
  const complete = contributions.text ? [full, contributions.text].join('\n\n') : full;

  function copy(redacted: boolean) {
    if (redacted) write('anonymous', anonymous);
    else if (contributions.verify()) write('full', complete);
  }

  function state(target: Target, text: string) {
    if (result?.state === 'copying') return 'copying';
    if (result?.target !== target) return;
    if (result.text === text || (result.state === 'failed' && target !== 'agent')) return result.state;
  }

  return (
    <>
      {contributions.panel}
      <section className="flex min-w-0 flex-col gap-3 wrap-anywhere" aria-labelledby="weekly-copy">
        <SectionTitle id="weekly-copy">{words.share}</SectionTitle>
        <p className="text-ink-2">{words.privacy}</p>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Copy text={complete} state={state('full', complete)} copy={copy} />
          <Copy anonymous text={anonymous} state={state('anonymous', anonymous)} copy={copy} />
        </div>
      </section>
      {preview && (
        <AgentPreview text={preview.text} state={state('agent', preview.text)} close={preview.close}
          copy={() => { if (preview.verify()) write('agent', preview.text); }} />
      )}
      {!preview && result?.state === 'failed' && result.target === 'agent' && <p role="alert" className="text-danger">{words.previousFailed}</p>}
    </>
  );
}

export function ReviewCopies({ project, week, learningOrigin, epics, full, anonymous }: Texts & {
  project: Project; week: ReviewWeek; learningOrigin?: string;
}) {
  const { language, t } = useLanguage();
  const words = t.metrics.weekly;
  // Les faits et la liste des Projets peuvent se rafraîchir séparément, y compris à la reconnexion.
  const listedOrigin = projectOrigin(project);
  const origin = learningOrigin === listedOrigin ? learningOrigin : undefined;
  const scope = { id: project.id, origin, monday: week.from, zone: week.timeZone };
  const scopeKey = JSON.stringify([scope, language, listedOrigin, learningOrigin]);
  const [result, setResult] = useState<Result>();
  const [editing, setEditing] = useState<Editing>();
  const changed = result && result.state !== 'copying' && result.scope !== scopeKey;
  const writing = useRef(false);
  const { hash, key } = useLocation();
  const visited = useRef<string | null>(null);

  // Le contenu peut arriver après la navigation. Un rafraîchissement de la lecture ne doit jamais reprendre le focus.
  useEffect(() => {
    if (hash !== '#weekly-copy' || visited.current === key) return;
    visited.current = key;
    if (!focusIsAdrift() && !document.activeElement?.matches('main, main h1')) return;
    const target = document.getElementById('weekly-contributions') ?? document.getElementById('weekly-copy');
    if (focusContainer(target)) target?.scrollIntoView?.({ block: 'start' });
  }, [hash, key]);

  useEffect(() => {
    if (!result || result.state === 'copying') return;
    const timer = setTimeout(() => setResult(undefined), 2500);
    return () => clearTimeout(timer);
  }, [result]);

  // Un seul presse-papiers, même lors d’un changement de semaine. Écrire pendant le geste permet aussi la copie sur Safari.
  async function copy(target: Target, text: string) {
    if (writing.current) return;
    writing.current = true;
    setResult({ state: 'copying' });
    try {
      await navigator.clipboard.writeText(text);
      setResult({ target, state: 'copied', text, scope: scopeKey });
    } catch {
      setResult({ target, state: 'failed', text, scope: scopeKey });
    } finally {
      writing.current = false;
    }
  }

  return (
    <>
      {changed && result.state === 'failed' && <p role="alert" className="text-danger">{words.previousFailed}</p>}
      <Copies key={scopeKey} scope={scope} epics={epics} editor={{ editing, setEditing }}
        full={full} anonymous={anonymous} result={changed ? undefined : result} write={copy} />
      {editing && (
        <DecisionEditor item={editing.item} scope={editing.scope} close={() => setEditing(undefined)}
          current={!editing.stale && JSON.stringify(scope) === JSON.stringify(editing.scope)} />
      )}
    </>
  );
}
