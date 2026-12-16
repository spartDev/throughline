import type { EpicGroup, EpicProgress } from '../../domain/epics';
import { EPIC_GROUPS } from '../../domain/epics';
import type { Issue } from '../data/types';
import { useFormat, useT, type DisplayFormat, type Messages } from '../i18n';
import { useGroupMeta } from './ByColumn';
import { closedUndelivered, closedUndeliveredKind } from './closedUndelivered';
import { ProgressBar } from './ProgressBar';

/** « 2 Livraisons sur 5 Enfants » : la phrase qui dit l'avancement, aux yeux comme aux lecteurs d'écran. */
export function progressSentence(
  { delivered, total }: Pick<EpicProgress, 'delivered' | 'total'>,
  t: Messages,
  { formatCount }: Pick<DisplayFormat, 'formatCount'>,
): string {
  const { counted, progress } = t.epics;
  return progress.sentence(counted.deliveries(delivered, formatCount(delivered)), counted.children(total, formatCount(total)));
}

/**
 * L'avancement de l'Epic : ses Livraisons parmi ses Enfants à livrer, en nombre, sur une barre ; la répartition des Enfants
 * par colonne ; et les Abandons et les Renoncements, qui ne sont ni une Livraison ni du travail à venir. Sans Enfant à livrer, rien
 * n'est mesuré : la section le dit au lieu d'afficher 0 %.
 */
export function ProgressSection({ progress, groups }: { progress: EpicProgress; groups: Record<EpicGroup, Issue[]> }) {
  const t = useT();
  const format = useFormat();
  const groupMeta = useGroupMeta();
  const { counted, progress: words } = t.epics;
  const { delivered, total, ratio, abandoned, declined, children } = progress;
  const closed = abandoned + declined;
  const closedKind = closedUndeliveredKind(progress);
  const sentence = progressSentence(progress, t, format);
  return (
    <section aria-labelledby="epic-progress" className="flex min-w-0 flex-col gap-4 rounded-2xl bg-forest p-4 text-faint sm:p-5">
      <h2 id="epic-progress" className="w-fit max-w-full rounded-sm text-lg font-semibold tracking-[-0.03em] text-seed focus-visible:outline-seed">{words.title}</h2>

      {ratio === null ? (
        <p className="text-faint">
          {children === 0 || closedKind === null
            ? words.noChildrenSentence
            : words.nothingToDeliver(closed, counted.children(closed, format.formatCount(closed)), closedKind)}
        </p>
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="font-book text-[clamp(2.5rem,4vw,3.5rem)] leading-none tracking-[-0.05em] text-seed lining-nums">{format.formatPercent(ratio)}</span>
            <span className="tnum flex-1 basis-32 text-base leading-snug font-medium text-white">{sentence}</span>
          </p>
          <ProgressBar delivered={delivered} total={total} label={words.bar} valueText={sentence} featured />
        </>
      )}

      {children > 0 ? (
        <ul aria-label={words.byColumn} className="mt-auto flex flex-wrap gap-1.5 border-t border-faint/20 pt-3">
          {EPIC_GROUPS.filter((group) => groups[group].length > 0).map((group) => {
            const { label, icon: Icon } = groupMeta(group);
            return (
              <li key={group} className="inline-flex flex-wrap items-center gap-x-1.5 rounded-lg bg-white/10 px-2 py-1 text-xs leading-5 text-faint">
                <Icon size={11} strokeWidth={2} aria-hidden="true" className="shrink-0 text-seed" />
                {label} <span className="tnum font-semibold text-white">{format.formatCount(groups[group].length)}</span>
                {/* Les Abandons et les Renoncements sont fermés : tous dans Terminé, où la section des Enfants les compte aussi. */}
                {group === 'done' && closed > 0 ? (
                  <>
                    {' '}
                    <span className="text-faint">{words.including(closedUndelivered(progress, t, format))}</span>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {abandoned > 0 ? <p className="text-xs text-faint">{words.droppedNote(abandoned, format.formatCount(abandoned))}</p> : null}
      {declined > 0 ? <p className="text-xs text-faint">{words.declinedNote(declined, format.formatCount(declined))}</p> : null}
    </section>
  );
}
