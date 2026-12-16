import { useCallback, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router';
import type { LearningEpisode, LearningStep } from '../../domain/learning';
import type { Evidence } from '../../domain/learning-input';
import type { useLearning } from '../data/hooks';
import { useFormat, useT } from '../i18n';
import { useVisits } from '../issue/HistoryTrail';
import { focusContainer, focusElement, focusIsAdrift, revealOnReturn } from '../lib/focus';
import { keepFocusInContent, locationOf } from '../lib/zoneFocus';
import { useRetryFocus } from '../lib/useRetryFocus';
import { SectionTitle } from '../pages/Page';
import { paths, requestsVelocity, returnToBrief, returnToOutcomes } from '../paths';
import { ErrorNotice, Skeleton } from '../ui/states';
import { returnToAnalysis } from '../weekly/WeeklyLink';
import { Elapsed } from './Figure';

function Instant({ date }: { date: string | null | undefined }) {
  const { formatInstant } = useFormat();
  const words = useT().epics.learning;
  return date ? <time dateTime={date}>{formatInstant(date)}</time> : <>{words.missing}</>;
}

function ObservationSource({ evidence }: { evidence: Evidence }) {
  const words = useT().epics.learning;
  const { sourceKind, reference, availableAt } = evidence;
  const sources = new Map([
    ['user_observation', words.userObservation], ['metric', words.metric],
    ['test_result', words.testResult], ['interview', words.interview],
  ]);
  const source = sourceKind && (sources.get(sourceKind) ?? sourceKind);
  return (
    <p>
      <strong>{words.available}</strong> · {words.declared} <Instant date={availableAt} /> · {source ?? words.missing} · {reference ?? words.missing}
    </p>
  );
}

/** Seule une référence confirmée par l'historique du Projet devient un lien. Les autres restent du texte. */
function Action({ projectId, episodeId, change, step }: { projectId: string; episodeId: string; step: LearningStep; change: LearningStep['changes'][number] }) {
  const words = useT().epics.learning;
  const { kind, reference, effectiveAt, status } = change;
  const target = `${episodeId}/${change.id}/${reference}`;
  const several = step.changes.length > 1;
  const first = several && 'changeId' in step && step.changeId === change.id;
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-ink-2">
      {first ? <strong className="text-ink">{words.firstChange}</strong> : null}
      <span className="font-semibold text-ink">{kind ? words.change[kind] : words.missing}</span>
      {status === 'verified' && reference ? (
        <Link
          className="inline-flex min-h-[44px] min-w-[44px] max-w-full scroll-mt-14 scroll-mb-[calc(4rem+env(safe-area-inset-bottom))] items-center justify-center rounded-md px-1 font-mono font-medium text-accent underline underline-offset-2 hover:bg-hover md:scroll-mb-2"
          to={paths.issue(projectId, reference)}
          state={{ returnTarget: target }}
          data-learning-link={target}
        >
          {reference}
        </Link>
      ) : <span>{reference ?? words.missing}</span>}
      <Instant date={effectiveAt} />
      {several || step.state !== status ? <span>{words.state[status]}</span> : null}
    </p>
  );
}

function Step({ step, evidence, episode, projectId }: { step: LearningStep; evidence: Evidence; episode: LearningEpisode; projectId: string }) {
  const words = useT().epics.learning;
  const { arbitration, state, changes } = step;
  return (
    <div className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs font-medium text-ink-2">
        <span className="rounded-md bg-accent-soft px-2 py-1 font-semibold text-accent">{words.state[state]}</span>
        {'ageMs' in step ? <span>{words.waiting} <Elapsed ms={step.ageMs} /></span> : null}
        {'adaptationMs' in step ? (
          <span>{words.elapsed} <strong className="tnum ml-1 text-base text-ink"><Elapsed ms={step.adaptationMs} /></strong></span>
        ) : null}
      </div>
      <h3 className="whitespace-pre-line text-lg leading-snug font-semibold tracking-[-0.02em]">{evidence.observation ?? words.evidence.missing}</h3>
      <p className="text-ink-2">
        <strong className="font-semibold text-ink">{words.evidence[evidence.verdict ?? 'pending']}</strong> · {episode.hypothesis ?? words.missing}
      </p>
      {arbitration ? (
        <>
          <p><strong>{words.choice[arbitration.choice]}</strong> · {arbitration.reason ?? words.reasonMissing}</p>
          {arbitration.planBefore || arbitration.planAfter ? (
            <dl className="grid gap-3 rounded-xl bg-well p-4 sm:grid-cols-2 sm:gap-5">
              <div className="min-w-0">
                <dt className="mb-1 text-xs font-medium text-ink-2">{words.before}</dt>
                <dd>{arbitration.planBefore ?? words.missing}</dd>
              </div>
              <div className="min-w-0">
                <dt className="mb-1 text-xs font-medium text-accent">{state === 'maintained' ? words.state.maintained : words.after}</dt>
                <dd className="font-semibold text-accent">{arbitration.planAfter ?? words.missing}</dd>
              </div>
            </dl>
          ) : null}
        </>
      ) : null}
      {changes.map((change) => <Action key={change.id} change={change} projectId={projectId} episodeId={episode.id} step={step} />)}
      {'decisionMs' in step ? (
        <p className="tnum text-xs text-ink-2">
          <Elapsed ms={step.decisionMs} /> {words.deciding}
          {'applicationMs' in step ? <> + <Elapsed ms={step.applicationMs} /> {words.applying}</> : null}
        </p>
      ) : null}
    </div>
  );
}

function Effect({ check, initial }: { check: LearningEpisode['followUp']; initial?: string }) {
  const { followUp: words, initial: initialLabel } = useT().epics.learning;
  if (!check) return <p className="px-4 py-3 text-ink-2 sm:px-5">{words.unknown}</p>;
  const observed = check.state === 'observed';
  return (
    <div className="flex flex-col gap-1.5 bg-canvas px-4 py-3 sm:px-5">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <strong>{observed ? words[check.verdict] : words.pending}</strong>
        <span className="text-ink-2">{check.question}</span>
      </p>
      {initial ? <p className="text-xs text-ink-2">{initialLabel} · <span>{initial}</span></p> : null}
      {observed ? (
        <>
          <p>{check.observation}</p>
          <p className="text-xs text-ink-2">{words.reported} · <Instant date={check.observedAt} /> · {check.reference}</p>
        </>
      ) : check.state === 'invalid' ? <p className="text-ink-2">{words.invalid}</p> : null}
    </div>
  );
}

function Sources({ episode, recorded }: { episode: LearningEpisode; recorded?: string }) {
  const { formatCount } = useFormat();
  const words = useT().epics.learning;
  const { steps, targetAtStart, decisionRule, experiment, evidence } = episode;
  const days = experiment?.observeAfterDays;
  return (
    <details className="min-w-0 px-4 text-xs text-ink-2 sm:px-5">
      <summary className="min-h-11 w-full cursor-pointer py-3 text-ui font-semibold text-accent hover:underline">{words.details}</summary>
      <div className="flex flex-col gap-1 pb-3">
        {targetAtStart && !episode.followUp ? <p><strong>{words.initial}</strong> · {targetAtStart}</p> : null}
        {decisionRule ? <p><strong>{words.rule}</strong> · {decisionRule}</p> : null}
        {experiment?.description ? <p><strong>{words.experiment}</strong> · {experiment.description}</p> : null}
        {experiment?.startedAt !== undefined ? <p>{words.started} · <Instant date={experiment.startedAt} /></p> : null}
        {experiment?.observationAnchorAt !== undefined ? <p>{words.anchor} · <Instant date={experiment.observationAnchorAt} /></p> : null}
        {days !== undefined ? <p>{words.observeAfter(days, formatCount(days))}</p> : null}
        {steps.map(({ evidenceId, arbitration }) => (
          <div key={evidenceId} className="flex flex-col gap-1">
            <ObservationSource evidence={evidence.find((item) => item.id === evidenceId)!} />
            {evidence.filter((item) => item.id !== evidenceId && arbitration?.evidenceIds.includes(item.id)).map((item) => (
              <div key={item.id} className="border-l-2 border-line-strong pl-2">
                <p>{words.context} · {item.observation ?? words.missing}</p>
                <p>{words.evidence[item.verdict ?? 'pending']}</p>
                <ObservationSource evidence={item} />
              </div>
            ))}
            {arbitration ? <p><strong>{words.decided}</strong> · {words.choice[arbitration.choice]} · {words.declared} <Instant date={arbitration.decidedAt} /></p> : null}
          </div>
        ))}
        {steps.some((step) => step.changes.some((change) => change.status === 'verified')) ? <p>{words.attribution}</p> : null}
        {recorded ? <p>{words.recorded} · <Instant date={recorded} /></p> : null}
      </div>
    </details>
  );
}

/** Si la trace disparaît, rester dans la section. Si la section entière disparaît, continuer à l'Avancement. */
const keepLearningFocus = keepFocusInContent((area, gone) => {
  if (gone) return focusContainer(area.querySelector('h2'));
  // StrictMode rejoue le nettoyage de la ref au montage. Attendre le retrait réel, sur la même page.
  const page = locationOf(area);
  const progress = document.getElementById('epic-progress');
  queueMicrotask(() => {
    if (!area.isConnected && focusIsAdrift() && progress && locationOf(progress) === page) focusContainer(progress);
  });
  return false;
});

/** Comme au retour vers la File de décisions, le Panneau a rendu le focus au contenu principal. Un autre focus reste intact. */
function useReturnToChange(loading: boolean) {
  const section = useRef<HTMLElement>(null);
  const served = useRef<string | null>(null);
  const { key } = useLocation();
  const target = useVisits()?.get(key)?.returnTarget;
  const navigation = useNavigationType();
  useEffect(() => {
    const area = section.current;
    if (!area || loading) return;
    if (served.current !== key && navigation === 'POP' && target) {
      served.current = key;
      if (focusIsAdrift() || document.activeElement === document.querySelector('main')) {
        const link = area.querySelector(`[data-learning-link="${CSS.escape(target)}"]`);
        if (link && focusElement(link)) revealOnReturn(link, 'center');
        else focusContainer(area.querySelector('h2'));
      }
    }
  }, [key, loading, navigation, target]);
  // La section peut apparaître bien après la première lecture, si celle-ci était vide.
  return useCallback((node: HTMLElement | null) => {
    section.current = node;
    const stop = keepLearningFocus(node);
    return () => {
      section.current = null;
      stop?.();
    };
  }, []);
}

/** Une Epic sans clé ne monte pas la section. Les requêtes du tableau et de ses Enfants ne dépendent jamais de cette lecture. */
export function LearningSection({ projectId, epicId, query }: { projectId: string; epicId: string; query: ReturnType<typeof useLearning> }) {
  const { learning: words, outcomes } = useT().epics;
  const retry = useRetryFocus(query);
  const section = useReturnToChange(query.isPending);
  const data = query.data;
  const [params] = useSearchParams();
  const requested = params.get('episode');
  const { state } = useLocation();
  const fromVelocity = requestsVelocity(params);
  const brief = returnToBrief(projectId, params);
  const tracking = returnToOutcomes(projectId, params);
  const back = useT().shell.brief.actions.back;
  const { weekly, velocity } = useT().metrics;
  const selected = data?.episodes.find((item) => item.id === requested)?.id;
  // Depuis le suivi, un réessai peut rendre le focus au titre de la fiche ou de la section.
  // Si la preuve arrive ensuite, quitter ce repère sans reprendre le focus à un autre contrôle.
  const fromOutcome = !!tracking && !!requested;
  useEffect(() => {
    if (query.isPending || (!selected && !fromOutcome)) return;
    const title = document.getElementById('epic-learning');
    const active = document.activeElement;
    const target = document.getElementById('epic-target-outcome');
    const onHeading = fromOutcome && (active === document.querySelector('main h1') || active === target || active === title);
    if (!focusIsAdrift() && active !== document.querySelector('main') && !onHeading) return;
    const anchor = selected ? document.getElementById(`episode-${selected}`) : title ?? target;
    if (anchor && focusContainer(anchor)) revealOnReturn(anchor, 'start');
  }, [selected, epicId, query.isPending, fromOutcome]);
  if (data === null || (data && !data.invalid && data.episodes.length === 0)) return null;
  return (
    <section ref={section} aria-labelledby="epic-learning" data-focus-zone="" className="flex min-w-0 flex-col gap-3 wrap-anywhere">
      <SectionTitle id="epic-learning">{words.title}</SectionTitle>
      {data ? (
        <>
          {data.invalid ? <p className="text-ink-2">{words.invalid}</p> : null}
          {data.episodes.map((episode, index) => (
            <article
              key={episode.id}
              id={`episode-${episode.id}`}
              aria-label={weekly.episode(episode.id)}
              className="min-w-0 scroll-mt-4 divide-y divide-line rounded-2xl border border-line bg-panel shadow-panel"
            >
              {selected === episode.id && (tracking || brief || fromVelocity || params.has('week')) ? (
                <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-t-2xl bg-accent-soft px-4 text-ui font-semibold text-accent sm:px-5">
                  <span>{weekly.episode(episode.id)}</span>
                  <Link
                    className="inline-flex min-h-11 items-center underline"
                    to={tracking?.to ?? brief?.to ?? returnToAnalysis(projectId, params)}
                    state={tracking?.state ?? brief?.state ?? (fromVelocity ? { velocityTarget: state?.returnTarget } : undefined)}
                  >
                    {tracking ? outcomes.back : brief ? back : fromVelocity ? velocity.back : weekly.back}
                  </Link>
                </div>
              ) : null}
              {episode.steps.length ? episode.steps.map((step) => (
                <Step key={step.evidenceId} step={step} episode={episode} evidence={episode.evidence.find((item) => item.id === step.evidenceId)!} projectId={projectId} />
              )) : (
                <div className="p-4 sm:p-5">
                  <h3 className="font-semibold">{words.noEvidence}</h3>
                  {episode.hypothesis ? <p>{words.evidence.hypothesis} · {episode.hypothesis}</p> : null}
                </div>
              )}
              <Effect check={episode.followUp} initial={episode.targetAtStart} />
              <Sources episode={episode} recorded={index === 0 ? data.firstRecordedAt : undefined} />
            </article>
          ))}
        </>
      ) : query.isError ? (
        <ErrorNotice error={query.error} title={words.error} onRetry={retry} />
      ) : (
        <div role="status" aria-busy="true" aria-label={words.loading}><Skeleton className="h-24 w-full" /></div>
      )}
    </section>
  );
}
