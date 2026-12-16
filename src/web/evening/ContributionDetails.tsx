import { FileText } from 'lucide-react';
import { useFormat, useT } from '../i18n';
import type { ContributionView } from './contributions';
import { sourceKeys } from './notes';

export function ContributionDetails({ item }: { item: ContributionView }) {
  const { day, episode, observation, sourceKind, reference } = item;
  const { evening, epics } = useT();
  const { formatDay } = useFormat();
  return (
    <>
      <p className="text-xs font-semibold text-ink-2">
        <time dateTime={day}>{formatDay(day, { year: true })}</time>
        {episode && <> · {evening.episode(episode.epic, episode.id)}</>}
      </p>
      <p className="mt-1 font-semibold whitespace-pre-wrap">{observation}</p>
      <div className="mt-1 flex items-start gap-1.5 text-ui text-ink-2">
        <FileText size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
        <p className="min-w-0 whitespace-pre-wrap">
          <span className="sr-only">{evening.sharing.proof} · </span>
          <span className="font-semibold">{epics.learning[sourceKeys[sourceKind]]}</span> · {reference}
        </p>
      </div>
    </>
  );
}
