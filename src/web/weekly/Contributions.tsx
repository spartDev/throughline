import { MoonStar, UsersRound } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ProjectLearning } from '../../domain/weekly';
import { EVENING_KEY } from '../evening/book';
import { Confirm } from '../evening/Confirm';
import { ContributionDetails } from '../evening/ContributionDetails';
import { changeDecision, type ContributionView, contributionsText, readContributions, sameContribution, withdraw } from '../evening/contributions';
import { action } from '../evening/styles';
import { useT } from '../i18n';
import { cx } from '../lib/cx';
import { focusContainer } from '../lib/focus';
import { browserTimeZone } from '../lib/instant';
import { keepFocusIn } from '../lib/zoneFocus';
import { DecisionDetails } from './DecisionDetails';
import { agentText, type Decided, hasDecision } from './decisionHandoff';

export interface Scope {
  id: string;
  origin?: string;
  monday: string;
  zone: string;
}

export interface Editing {
  item: ContributionView;
  scope: Scope;
  stale?: boolean;
}

export interface Editor {
  editing?: Editing;
  setEditing: (value?: Editing) => void;
}

interface Selection {
  items: ContributionView[];
  chosen: Set<string>;
  feedback?: 'changed' | 'withdrawn' | 'removed' | 'conflict' | 'failed' | 'unverified';
}

/** Une révision disparue ou réécrite perd sa coche. La revoir plus tard ne la rétablit pas. */
function reconcile(previous: Selection, items: ContributionView[]): Selection {
  const seen = new Map(previous.items.map((item) => [item.revision, item]));
  const chosen = new Set<string>();
  for (const item of items) {
    const prior = seen.get(item.revision);
    if (prior && previous.chosen.has(item.revision) && sameContribution(prior, item)) chosen.add(item.revision);
  }
  const replaced = (previous.feedback === 'withdrawn' || previous.feedback === 'removed') && items.some((item) => !seen.has(item.revision));
  return { items, chosen, feedback: chosen.size < previous.chosen.size ? 'changed' : replaced ? undefined : previous.feedback };
}

const focusShare = () => focusContainer(document.getElementById('weekly-copy'));
const keepShareFocus = keepFocusIn(focusShare);
const present = (items: ContributionView[], seen: ContributionView) => items.some((item) => sameContribution(item, seen));

/** Les cases et le texte ont la même durée de vie que la semaine affichée. */
export function useContributions(scope: Scope, epics: ProjectLearning['epics'], { editing, setEditing }: Editor) {
  const { id, origin, monday, zone } = scope;
  const t = useT();
  const { evening } = t;
  const words = evening.sharing;
  const read = useCallback(() => origin && zone === browserTimeZone() ? readContributions({ id, origin }, monday) : [], [id, origin, monday, zone]);
  const [selection, setSelection] = useState<Selection>(() => ({ items: read(), chosen: new Set() }));
  const [confirmation, setConfirmation] = useState<{ item: ContributionView; decisionOnly: boolean }>();
  const [agent, setAgent] = useState<Decided>();
  const [busy, setBusy] = useState(false);
  const { items, chosen, feedback } = selection;
  const heading = useId();
  const active = useRef(true);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const refresh = useCallback(() => {
    const latest = read();
    setSelection((current) => reconcile(current, latest));
    return latest;
  }, [read]);
  // La saisie survit à la disparition de l'instantané. Ne jamais rattacher le brouillon à une autre lecture.
  useLayoutEffect(() => {
    if (editing && !editing.stale && !present(items, editing.item)) setEditing({ ...editing, stale: true });
    if (agent && !present(items, agent)) {
      setAgent(undefined);
      setSelection((current) => ({ ...current, feedback: 'changed' }));
    }
  }, [editing, setEditing, items, agent]);
  useLayoutEffect(() => {
    if (!editing) refresh();
  }, [editing, refresh]);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(EVENING_KEY)) refresh();
    };
    window.addEventListener('storage', changed);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('storage', changed);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refresh]);

  function toggle(item: ContributionView) {
    const next = new Set(chosen);
    if (next.has(item.revision)) next.delete(item.revision);
    else next.add(item.revision);
    setSelection({ items, chosen: next });
  }

  async function remove({ item, decisionOnly }: NonNullable<typeof confirmation>) {
    setConfirmation(undefined);
    if (!origin) return;
    const safe = () => active.current && zone === browserTimeZone();
    setBusy(true);
    const result = decisionOnly ? await changeDecision({ id, origin }, monday, item, undefined, safe)
      : await withdraw({ id, origin }, monday, item, safe);
    const latest = read();
    const success = decisionOnly ? 'removed' : 'withdrawn';
    setSelection((current) => ({ ...reconcile(current, latest), feedback: result === 'ok' ? success : result }));
    setBusy(false);
  }

  /** L'événement storage peut arriver après le clic. Relire sans attendre, avant toute écriture du presse-papiers. */
  function verify() {
    if (!chosen.size) return true;
    const next = reconcile(selection, read());
    if (next.chosen.size === chosen.size) return !busy;
    setSelection(next);
    return false;
  }

  function verifyItem(item: ContributionView) {
    if (busy) return false;
    const latest = read();
    if (present(latest, item)) return true;
    setSelection((current) => ({ ...reconcile(current, latest), feedback: 'changed' }));
    setAgent(undefined);
    return false;
  }

  function edit(item: ContributionView) {
    if (verifyItem(item)) setEditing({ item, scope });
  }

  const preview = agent && present(items, agent) ? {
    text: agentText(agent, t), verify: () => verifyItem(agent), close: () => setAgent(undefined),
  } : undefined;
  const text = contributionsText(items.filter((item) => chosen.has(item.revision)), t);
  const panel = (
    <>
      {items.length > 0 && (
        <section aria-labelledby="weekly-contributions" className="min-w-0 rounded-xl border border-line bg-panel px-3 py-3 sm:px-4">
          <h2 id="weekly-contributions" className="flex w-fit max-w-full scroll-mt-20 items-center gap-2 text-lg font-bold">
            <MoonStar size={18} className="shrink-0 text-accent" aria-hidden="true" />{words.from}
          </h2>
          <p className="mt-1 text-ui text-ink-2">{words.selection}</p>
          <ul className="mt-3 divide-y divide-line border-t border-line">
            {/* Remonter la case si le texte change entre l’appui sur Espace et son relâchement. Seule la projection du bilan sert de clé. */}
            {items.map((item, index) => (
              <li key={JSON.stringify(item)} ref={keepShareFocus} className="min-w-0 py-3 last:pb-0">
                <div id={heading + index}><ContributionDetails item={item} /></div>
                {hasDecision(item) && (
                  <DecisionDetails item={item} epics={epics} projectId={id} busy={busy}
                    edit={() => edit(item)}
                    preview={() => { if (verifyItem(item)) setAgent(item); }}
                    remove={() => setConfirmation({ item, decisionOnly: true })} />
                )}
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {!item.decision && (
                    <button type="button" className={cx(action, 'border border-line-strong')} disabled={busy}
                      aria-describedby={heading + index} aria-haspopup="dialog" onClick={() => edit(item)}>
                      <UsersRound size={16} className="shrink-0" aria-hidden="true" />{evening.decision.record}
                    </button>
                  )}
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-ui font-semibold">
                    <input type="checkbox" aria-describedby={heading + index} checked={chosen.has(item.revision)}
                      onChange={() => toggle(item)} className="size-5 shrink-0 accent-accent" />
                    {item.decision ? evening.decision.include : words.include}
                  </label>
                  <button type="button" className="min-h-11 rounded-lg px-2 text-ui font-medium text-danger hover:bg-danger-soft sm:ml-auto"
                    disabled={busy} onClick={() => setConfirmation({ item, decisionOnly: false })} aria-describedby={heading + index}>{words.withdraw}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {feedback === 'withdrawn' || feedback === 'removed' ? (
        <p role="status" aria-label={words.from} className="text-ui text-ink-2">{feedback === 'removed' ? evening.decision.removed : words.withdrawn}</p>
      ) : feedback ? (
        <p role="alert" className="rounded-lg bg-danger-soft p-2 text-ink">{feedback === 'changed' ? words.changed : evening[feedback]}</p>
      ) : null}
      {confirmation && (
        <Confirm intent={confirmation.decisionOnly ? 'decision' : 'withdraw'} fallbackFocus={focusShare}
          observation={confirmation.decisionOnly ? confirmation.item.decision?.reason : confirmation.item.observation}
          withDecision={!confirmation.decisionOnly && !!confirmation.item.decision}
          cancel={() => setConfirmation(undefined)} accept={() => void remove(confirmation)} />
      )}
    </>
  );
  return { panel, text, verify, preview };
}
