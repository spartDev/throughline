import { ArrowUpRight } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SEVEN_DAYS, type LearningVelocity, type VelocityCase } from '../../domain/velocity';
import { Duration, Elapsed } from '../epics/Figure';
import { useFormat, useT } from '../i18n';
import { epicName } from '../kanban/epics';
import { cx } from '../lib/cx';
import { SpokenText } from '../metrics/SpokenText';
import { SectionTitle } from '../pages/Page';
import { episodePath } from '../weekly/WeeklyLink';

const summary = 'min-h-11 cursor-pointer py-3 text-ui font-semibold text-accent hover:underline';

/** L'arrondi à la minute ne doit pas faire passer un délai de part ou d'autre du seuil pour 168 h exactement. */
export function Delay({ ms }: { ms: number }) {
  const words = useT().metrics.velocity;
  const { formatDuration } = useFormat();
  if (ms === SEVEN_DAYS || Math.round(ms / 60_000) !== SEVEN_DAYS / 60_000) return <Elapsed ms={ms} />;
  const under = ms < SEVEN_DAYS;
  return <SpokenText written={`${under ? '<' : '>'}\u00a0${formatDuration(SEVEN_DAYS)}`} spoken={under ? words.justUnder : words.justOver} />;
}

/** Garder les heures tant que l'arrondi en jours ne distingue pas encore le recul du seuil. */
export function Age({ ms }: { ms: number }) {
  const { formatDuration } = useFormat();
  return ms > SEVEN_DAYS && formatDuration(ms) !== formatDuration(SEVEN_DAYS) ? <Duration ms={ms} /> : <Delay ms={ms} />;
}

type Origin = Pick<VelocityCase, 'epic' | 'episodeId'> & { evidenceId?: string };
const keyOf = ({ epic, episodeId, evidenceId }: Origin) => JSON.stringify([epic.id, episodeId, evidenceId]);

function EpisodeLink({ item, projectId, context }: { item: Origin; projectId: string; context?: string }) {
  const [params] = useSearchParams();
  const words = useT().metrics.weekly;
  const target = keyOf(item);
  return (
    <Link
      to={episodePath(projectId, item.epic.id, item.episodeId, params)}
      state={{ returnTarget: target }}
      data-velocity-link={target}
      aria-describedby={context}
      className="inline-flex min-h-11 w-fit max-w-full scroll-mt-16 scroll-mb-20 items-center gap-1 rounded-md text-ui font-semibold text-accent underline-offset-4 hover:underline"
    >
      <span className="min-w-0">{words.see(item.episodeId, item.epic.id)}</span>
      <ArrowUpRight size={14} aria-hidden="true" className="shrink-0" />
    </Link>
  );
}

/** Chaque barre représente le délai de ce cas. Le motif et les libellés distinguent les étapes même sans couleur. */
function Breakdown({ item }: { item: LearningVelocity['verified']['cases'][number] }) {
  const words = useT().epics.learning;
  const pattern = { backgroundImage: 'repeating-linear-gradient(125deg, var(--accent) 0 2px, transparent 2px 5px)' };
  return (
    <div className="flex min-w-0 flex-col gap-1.5 pt-1">
      <div aria-hidden="true" className="flex h-2.5 overflow-hidden rounded-full bg-well">
        <span className="bg-accent" style={{ width: `${100 * item.decisionMs / item.adaptationMs}%` }} />
        <span className="flex-1" style={pattern} />
      </div>
      <p className="tnum flex flex-wrap gap-x-4 gap-y-1 text-ui text-ink-2">
        <span><span aria-hidden="true" className="mr-1.5 inline-block size-2.5 rounded-xs bg-accent" /><Delay ms={item.decisionMs} /> {words.deciding}</span>
        <span><span aria-hidden="true" className="mr-1.5 inline-block size-2.5 rounded-xs bg-well" style={pattern} /><Delay ms={item.applicationMs} /> {words.applying}</span>
      </p>
    </div>
  );
}

function Sources({ item }: { item: VelocityCase }) {
  const words = useT().epics.learning;
  const { formatInstant } = useFormat();
  const { proof, arbitration } = item;
  const first = 'changeId' in item ? item.changes.find((change) => change.id === item.changeId) : undefined;
  return (
    <details className="min-w-0 text-ui text-ink-2">
      <summary className={summary}>{words.details}</summary>
      <div className="flex flex-col gap-1 pb-3">
        <p className="font-semibold text-ink">{epicName(item.epic)}</p>
        <p>{words.available} · {formatInstant(proof.availableAt!)} · {proof.id} · {proof.reference}</p>
        {arbitration?.decidedAt ? <p>{words.decided} · {formatInstant(arbitration.decidedAt)} · {words.choice[arbitration.choice]}</p> : null}
        {first?.effectiveAt && first.kind ? <p>{words.firstChange} · {formatInstant(first.effectiveAt)} · {words.change[first.kind]} · {first.reference}</p> : null}
      </div>
    </details>
  );
}

function Case({ item, projectId, oldest }: { item: VelocityCase; projectId: string; oldest: boolean }) {
  const { epics: { learning }, metrics: { velocity: words } } = useT();
  const id = useId();
  const { state, horizon } = item;
  const outcome = horizon === 'verified' || horizon === 'declared' ? words.within
    : horizon === 'waiting' ? words.pending : horizon === 'late' || horizon === 'recent' ? words[horizon] : null;
  return (
    <article aria-labelledby={id} className={cx('flex min-w-0 flex-col gap-1.5 px-3 pt-3 sm:px-5', oldest && 'rounded-t-xl bg-accent-soft last:rounded-b-xl')}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-ui font-semibold text-accent">
          {learning.state[state]}
          {oldest ? <span className="font-medium text-ink-2"> · {words.oldest}</span> : null}
        </span>
        {'ageMs' in item ? <p className="tnum text-ui text-ink-2">{learning.waiting} <strong className="text-base text-ink"><Age ms={item.ageMs} /></strong></p> : null}
        {'adaptationMs' in item ? <strong className="tnum text-lg"><span className="sr-only">{learning.elapsed} </span><Delay ms={item.adaptationMs} /></strong> : null}
      </header>
      <h3 id={id} className="font-semibold leading-snug">{item.proof.observation}</h3>
      {state === 'to_apply' ? <p className="text-ui text-ink-2">{learning.after} · {item.arbitration?.planAfter}</p> : null}
      {'applicationMs' in item ? <Breakdown item={item} /> : 'decisionMs' in item ? (
        <p className="tnum text-ui text-ink-2"><Delay ms={item.decisionMs} /> {learning.deciding}</p>
      ) : null}
      {horizon === 'excluded' ? (
        <p className="text-ui text-ink-2">{state === 'uncertain' ? words.uncertainOrder : state === 'incomplete' || state === 'inconsistent' || state === 'unverified' ? words[state] : null}</p>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-x-4 text-ui text-ink-2">
        <div className="flex max-w-full flex-wrap gap-x-4">
          <Sources item={item} />
          {outcome ? <span className="self-start py-3 text-xs">{outcome}</span> : null}
        </div>
        <EpisodeLink item={item} projectId={projectId} context={id} />
      </div>
    </article>
  );
}

export function CaseList({ items, projectId, children }: { items: VelocityCase[]; projectId: string; children?: ReactNode }) {
  const words = useT().metrics.velocity;
  const { formatCount } = useFormat();
  const render = (item: VelocityCase) => <Case key={keyOf(item)} item={item} projectId={projectId} oldest={item === items[0] && 'ageMs' in item} />;
  const rest = items.slice(2);
  return (
    <div className="min-w-0 divide-y divide-line rounded-xl border border-line bg-panel shadow-panel">
      {children}
      {items.slice(0, 2).map(render)}
      {rest.length ? (
        <details className="divide-y divide-line">
          <summary className={cx(summary, 'px-3 sm:px-5')}>{words.more(formatCount(rest.length), rest.length)}</summary>
          {rest.map(render)}
        </details>
      ) : null}
    </div>
  );
}

export function Effects({ report, projectId }: { report: LearningVelocity; projectId: string }) {
  const { metrics: { velocity: words, weekly }, epics: { learning } } = useT();
  const { formatCount, formatInstant } = useFormat();
  const { assessments, episodeCount } = report;
  const count = words.assessments(formatCount(assessments.length), formatCount(episodeCount));
  const render = (item: (typeof assessments)[number]) => (
    <div key={keyOf(item)} className="min-w-0 pt-2">
      <p className="text-ui font-semibold">{learning.followUp[item.verdict]} · {formatInstant(item.observedAt)}</p>
      <p>{item.observation}</p>
      <p className="text-ui text-ink-2">{item.reference}</p>
      <EpisodeLink item={item} projectId={projectId} />
    </div>
  );
  return (
    <section aria-labelledby="velocity-effects" className="min-w-0">
      <SectionTitle id="velocity-effects">{words.effect}</SectionTitle>
      <p className="mt-1 text-ui text-ink-2">{count}</p>
      {assessments.length ? assessments.slice(0, 2).map(render) : <p className="mt-1">{words.noAssessment}</p>}
      {assessments.length > 2 ? (
        <details>
          <summary className={summary}>{weekly.more(assessments.length - 2, formatCount(assessments.length - 2))}</summary>
          {assessments.slice(2).map(render)}
        </details>
      ) : null}
    </section>
  );
}

/** Sur toutes les Epics du Projet. Une preuve sans source ou sans date ne reçoit jamais la période consultée. */
export function Coverage({ quality, projectId }: { quality: LearningVelocity['quality']; projectId: string }) {
  const { velocity: words, weekly } = useT().metrics;
  const { formatCount } = useFormat();
  const { readable, epicCount, invalid, historyUnavailable, unplaced } = quality;
  return (
    <section aria-labelledby="velocity-quality" className="flex min-w-0 flex-col gap-1.5 border-t border-line pt-4 text-ui leading-relaxed text-ink-2">
      <SectionTitle id="velocity-quality">{words.project}</SectionTitle>
      <p>{weekly.coverage(formatCount(readable), formatCount(epicCount))}</p>
      {invalid ? <p>{weekly.invalid(formatCount(invalid))}</p> : null}
      {historyUnavailable ? <p>{weekly.missingHistory}</p> : null}
      {unplaced.length ? (
        <details>
          <summary className={summary}>{words.unplaced(formatCount(unplaced.length))}</summary>
          {unplaced.map((item) => (
            <div key={keyOf(item)} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span>{item.evidenceId} · {item.reason === 'date' ? weekly.unknownDate : words.source}</span>
              <EpisodeLink item={item} projectId={projectId} />
            </div>
          ))}
        </details>
      ) : null}
      <p>{weekly.basis} {words.reading}</p>
    </section>
  );
}
