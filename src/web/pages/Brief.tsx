import type { ReactNode } from 'react';
import type { DecisionQueue } from '../data/types';
import { useFormat, useT } from '../i18n';
import { calendarDaysAgo } from '../lib/localDay';
import { clockTime } from '../lib/relativeTime';
import { useNow } from '../lib/useNow';
import { Landscape } from '../ui/Landscape';
import { Freshness, LoadBadge, type Refresh } from './DecisionQueue';
import './brief.css';

/**
 * L'heure du navigateur ne sert qu'au jour et à la salutation. Les attentes et les dépassements restent ceux du calcul, même sur un onglet laissé ouvert
 * toute la nuit. Dès que le calcul n'est plus du jour, on donne aussi sa date.
 */
interface BriefProps {
  queue: DecisionQueue;
  generatedAt: string;
  missingHistory: boolean;
  refresh: Refresh;
  summaryId: string;
  evening?: ReactNode;
}

export function Brief({ queue, generatedAt, missingHistory, refresh, summaryId, evening }: BriefProps) {
  const { brief } = useT().shell;
  const format = useFormat();
  // À chaque rendu (notamment « Actualiser »), lire l'heure du navigateur. Entre deux rendus, se réveiller à la minute ronde
  // pour saluer dès midi, 18 h ou minuit, même quand l'onglet a été ouvert quelques secondes avant.
  const now = new Date();
  useNow(60_000 - (now.getTime() % 60_000));
  const instant = new Date(generatedAt);
  const computed = calendarDaysAgo(instant.getTime(), now.getTime()) === 0
    ? brief.computedToday(clockTime(instant))
    : brief.computedEarlier(format.formatInstant(generatedAt));
  return (
    <div data-brief="" className="brief-banner wrap-anywhere">
      <Landscape />
      <div className="brief-banner-inner">
        {evening && <div className="brief-evening">{evening}</div>}
        <div className="brief-heading">
          <div className="brief-date">
            <p>{format.formatWeekdayAndDate(now)}</p>
            <Freshness generatedAt={generatedAt} refresh={refresh} computed={computed} />
          </div>
          <p className="brief-greeting">{brief.greeting(now.getHours())}<span aria-hidden="true">.</span></p>
          <p id={summaryId} className="text-ui leading-relaxed text-ink-2">
            <Summary queue={queue} missingHistory={missingHistory} />
          </p>
        </div>
      </div>
    </div>
  );
}

/** Le total connu et les dépassements connus n'ont pas toujours la même couverture (ADR 0011). Un résumé de Projet peut fournir le compte sans les âges. */
function Summary({ queue, missingHistory }: Pick<BriefProps, 'queue' | 'missingHistory'>) {
  const { brief, decisionQueue: text } = useT().shell;
  const { formatCount } = useFormat();
  const { global: load, items, undetailed } = queue;
  const { observed, counted, unreadable } = load;
  const partial = unreadable > 0;
  if (counted === 0 && partial) return text.unavailable;
  if (observed === 0 && !partial) {
    if (queue.eligible.length > 0) return brief.none;
    // Le résumé seul peut garantir le zéro, jamais qu'un Projet n'a pas connu le statut « À valider ».
    return missingHistory ? brief.unknownTracking : brief.untracked;
  }
  const late = items.filter((item) => item.waitingValidation).length;
  const latePartial = partial || undetailed > 0;
  const capacity = formatCount(load.capacity);
  const sentence = observed === 0
    ? text.noneRead(capacity) + '.'
    : brief.summary(formatCount(observed), observed, partial, late ? formatCount(late) : '', !latePartial && late === observed, latePartial, capacity);
  return (
    <>
      <span className="font-medium text-ink">{sentence}</span>
      {partial ? ' ' + text.unreadable(formatCount(unreadable), unreadable) : null}
      {undetailed ? ' ' + text.undetailed(formatCount(undetailed), undetailed) : null}
      {' '}
      <LoadBadge state={load.state} />
    </>
  );
}
