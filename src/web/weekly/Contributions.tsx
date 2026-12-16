import { MoonStar } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { EVENING_KEY } from '../evening/book';
import { Confirm } from '../evening/Confirm';
import { ContributionDetails } from '../evening/ContributionDetails';
import { type ContributionView, contributionsText, readContributions, sameContribution, withdraw } from '../evening/contributions';
import { useT } from '../i18n';
import { focusContainer } from '../lib/focus';
import { browserTimeZone } from '../lib/instant';
import { keepFocusIn } from '../lib/zoneFocus';

export interface Scope {
  id: string;
  origin?: string;
  monday: string;
  zone: string;
}

interface Selection {
  items: ContributionView[];
  chosen: Set<string>;
  feedback?: 'changed' | 'withdrawn' | 'conflict' | 'failed' | 'unverified';
}

/** Une révision disparue ou réécrite perd sa coche. La revoir plus tard ne la rétablit pas. */
function reconcile(previous: Selection, items: ContributionView[]): Selection {
  const seen = new Map(previous.items.map((item) => [item.revision, item]));
  const chosen = new Set<string>();
  for (const item of items) {
    const prior = seen.get(item.revision);
    if (prior && previous.chosen.has(item.revision) && sameContribution(prior, item)) chosen.add(item.revision);
  }
  const replaced = previous.feedback === 'withdrawn' && items.some((item) => !seen.has(item.revision));
  return { items, chosen, feedback: chosen.size < previous.chosen.size ? 'changed' : replaced ? undefined : previous.feedback };
}

const focusShare = () => focusContainer(document.getElementById('weekly-copy'));
const keepShareFocus = keepFocusIn(focusShare);

/** Les cases et le texte ont la même durée de vie que la semaine affichée. */
export function useContributions({ id, origin, monday, zone }: Scope) {
  const t = useT();
  const { evening } = t;
  const words = evening.sharing;
  const read = useCallback(() => origin ? readContributions({ id, origin }, monday) : [], [id, origin, monday]);
  const [selection, setSelection] = useState<Selection>(() => ({ items: read(), chosen: new Set() }));
  const [confirmation, setConfirmation] = useState<ContributionView>();
  const [busy, setBusy] = useState(false);
  const { items, chosen, feedback } = selection;
  const heading = useId();
  useEffect(() => {
    const refresh = () => {
      const latest = zone === browserTimeZone() ? read() : [];
      setSelection((current) => reconcile(current, latest));
    };
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(EVENING_KEY)) refresh();
    };
    refresh();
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
  }, [read, zone]);

  function toggle(item: ContributionView) {
    const next = new Set(chosen);
    if (next.has(item.revision)) next.delete(item.revision);
    else next.add(item.revision);
    setSelection({ items, chosen: next });
  }

  async function remove(item: ContributionView) {
    setConfirmation(undefined);
    if (!origin) return;
    setBusy(true);
    const result = await withdraw({ id, origin }, monday, item);
    const latest = read();
    setSelection((current) => ({ ...reconcile(current, latest), feedback: result === 'ok' ? 'withdrawn' : result }));
    setBusy(false);
  }

  /** L'événement storage peut arriver après le clic. Relire sans attendre, avant toute écriture du presse-papiers. */
  function verify() {
    if (!chosen.size) return true;
    const next = reconcile(selection, zone === browserTimeZone() ? read() : []);
    if (next.chosen.size === chosen.size) return !busy;
    setSelection(next);
    return false;
  }

  const text = contributionsText(items.filter((item) => chosen.has(item.revision)), t);
  const panel = (
    <>
      {items.length > 0 && (
        <section aria-labelledby={heading} className="min-w-0 rounded-xl border border-line bg-panel px-3 py-3 sm:px-4">
          <h3 id={heading} className="flex items-center gap-2 font-bold">
            <MoonStar size={18} className="shrink-0 text-accent" aria-hidden="true" />{words.from}
          </h3>
          <p className="mt-1 text-ui text-ink-2">{words.selection}</p>
          <ul className="mt-3 divide-y divide-line border-t border-line">
            {/* Remonter la case si le texte change entre l’appui sur Espace et son relâchement. Seule la projection du bilan sert de clé. */}
            {items.map((item, index) => (
              <li key={JSON.stringify(item)} ref={keepShareFocus} className="min-w-0 pt-3">
                <div id={heading + index}><ContributionDetails item={item} /></div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-ui font-semibold">
                    <input type="checkbox" aria-describedby={heading + index} checked={chosen.has(item.revision)}
                      onChange={() => toggle(item)} className="size-5 shrink-0 accent-accent" />
                    {words.include}
                  </label>
                  <button type="button" className="min-h-11 rounded-lg px-2 text-ui font-medium text-danger hover:bg-danger-soft"
                    disabled={busy} onClick={() => setConfirmation(item)} aria-describedby={heading + index}>{words.withdraw}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {feedback === 'withdrawn' ? (
        <p role="status" aria-label={words.from} className="text-ui text-ink-2">{words.withdrawn}</p>
      ) : feedback ? (
        <p role="alert" className="rounded-lg bg-danger-soft p-2 text-ink">{feedback === 'changed' ? words.changed : evening[feedback]}</p>
      ) : null}
      {confirmation && (
        <Confirm intent="withdraw" fallbackFocus={focusShare} observation={confirmation.observation} cancel={() => setConfirmation(undefined)} accept={() => void remove(confirmation)} />
      )}
    </>
  );
  return { panel, text, verify };
}
