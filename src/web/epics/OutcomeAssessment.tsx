import { CheckCircle2, CircleDashed, CircleHelp, CircleX, TriangleAlert } from 'lucide-react';
import { outcomeClosure, type Outcome } from '../../domain/outcomes';
import type { useLearning } from '../data/hooks';
import type { Issue } from '../data/types';
import { useFormat, useT } from '../i18n';
import { cx } from '../lib/cx';
import { Duration } from './Figure';

const visual = {
  achieved: [CheckCircle2, 'text-accent'],
  missed: [CircleX, 'text-danger'],
  inconclusive: [CircleHelp, 'text-violet'],
} as const;

/** Le résultat et sa source se lisent de la même façon sur l'Epic et dans le suivi. */
export function OutcomeAssessment({ outcome }: { outcome: Outcome }) {
  const { assessment, unmatched } = outcome;
  const { outcomes: words, learning } = useT().epics;
  const { formatCount, formatInstant } = useFormat();
  const observed = assessment.state === 'observed';
  const [Icon, color] = observed ? visual[assessment.verdict]
    : assessment.state === 'pending' ? [CircleDashed, 'text-ink-2'] : [TriangleAlert, 'text-warn'];
  const timing = observed && assessment.timing;
  const closedAt = timing && timing.order !== 'undated' ? new Date(timing.closedAt).toISOString() : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-1.5 wrap-anywhere text-ui">
      <p className={cx('flex items-start gap-2 font-semibold', color)}>
        <Icon size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{observed ? learning.followUp[assessment.verdict] : words[assessment.state]}</span>
      </p>
      {observed ? <>
        <p className="whitespace-pre-line">{assessment.observation}</p>
        <p className="text-xs text-ink-2">
          {learning.followUp.reported} · <time dateTime={assessment.observedAt}>{formatInstant(assessment.observedAt)}</time>
          {' · '}{words.source} · {assessment.reference}
        </p>
      </> : null}
      {timing ? (
        <p className="tnum text-xs text-ink-2">
          {closedAt ? <>{words.closure} · <time dateTime={closedAt}>{formatInstant(closedAt)}</time>{' · '}</> : null}
          {timing.order === 'after' ? <strong className="font-semibold text-ink">{words.delay} · <Duration ms={timing.delayMs} /></strong> : words[timing.order]}
        </p>
      ) : null}
      {(['different', 'unspecified'] as const).map((reason) => unmatched[reason] > 0 ? (
        <p key={reason} className="text-xs text-ink-2">{words[reason](unmatched[reason], formatCount(unmatched[reason]))}</p>
      ) : null)}
    </div>
  );
}

/** La liste des tickets et la page d'apprentissage peuvent se rafraîchir à des instants différents.
 * Ne jamais afficher un bilan si la cible ou la clôture ne concordent plus. */
export function EpicAssessment({ epic, query }: { epic: Issue; query: ReturnType<typeof useLearning> }) {
  const { outcomes: words, learning } = useT().epics;
  const { data } = query;
  if (!epic.hasLearning) return <p className="text-ui text-ink-2">{words.pending}</p>;
  if (query.isPending) return <p className="text-ui text-ink-2">{learning.loading}</p>;
  if (query.isError || !data) return <p className="text-ui text-warn">{words.unavailable}</p>;
  if (data.invalid && !data.episodes.length) return <p className="text-ui text-warn">{words.partial}</p>;
  const { outcome } = data;
  if (!outcome || outcome.targetOutcome !== epic.targetOutcome || outcome.closed !== outcomeClosure(epic.status)) {
    return <p className="text-ui text-warn">{words.unavailable}</p>;
  }
  return <>
    <OutcomeAssessment outcome={outcome} />
    {data.historyUnavailable ? <p className="text-ui text-warn">{words.history}</p> : null}
  </>;
}
