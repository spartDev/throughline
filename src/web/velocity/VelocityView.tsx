import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router';
import { learningVelocity, MIN_MEDIAN, MIN_P85, type LearningVelocity } from '../../domain/velocity';
import { useProjectLearning } from '../data/hooks';
import type { Project } from '../data/types';
import { useFormat, useLanguage, useT } from '../i18n';
import { useVisits } from '../issue/HistoryTrail';
import { focusContainer, focusElement, focusIsAdrift, revealOnReturn } from '../lib/focus';
import { browserTimeZone } from '../lib/instant';
import { useNow } from '../lib/useNow';
import { useRetryFocus } from '../lib/useRetryFocus';
import { keepFocusInContent } from '../lib/zoneFocus';
import { PRESET_DAYS, PRESETS } from '../metrics/params';
import { Page, SectionTitle } from '../pages/Page';
import { paths } from '../paths';
import { ErrorNotice, Skeleton } from '../ui/states';
import { Age, CaseList, Coverage, Delay, Effects } from './Cases';
import { velocityPeriod } from './period';

function PeriodPicker({ choice }: { choice: ReturnType<typeof velocityPeriod> }) {
  const { velocity: words, metricsToolbar } = useT().metrics;
  const { formatCount, formatDayRange } = useFormat();
  const [, setParams] = useSearchParams();
  const { base, period, selected, notices } = choice;
  const options = PRESETS.map((range) => ({ value: String(range), label: metricsToolbar.presetDays(formatCount(PRESET_DAYS[range])) }));
  if (base === 'week' || base === 'custom') options.unshift({ value: base, label: words[base] });
  function choose(value: string) {
    setParams((params) => {
      const next = new URLSearchParams(params);
      if (value === base) next.delete('velocityRange');
      else next.set('velocityRange', value);
      return next;
    });
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="tnum text-xl font-semibold tracking-tight" aria-live="polite" aria-atomic="true">
          <span className="sr-only">{words.period} · </span>{formatDayRange(period.from, period.to)}
        </p>
        <div role="group" aria-label={words.period} className="flex max-w-full flex-wrap gap-0.5 rounded-xl bg-well p-1">
          {options.map(({ label, value }) => (
            <button
              key={value}
              type="button"
              className="min-h-11 rounded-lg px-2.5 text-ui font-semibold text-ink-2 hover:bg-hover aria-pressed:bg-panel aria-pressed:text-accent aria-pressed:shadow-panel forced-colors:aria-pressed:outline"
              aria-pressed={value === selected}
              onClick={() => choose(value)}
            >{label}</button>
          ))}
        </div>
      </div>
      {notices.length ? <p role="status" aria-label={words.period} className="text-ui text-ink-2">{notices.join(' ')}</p> : null}
    </div>
  );
}

function Answer({ group, verified }: { group: LearningVelocity['verified']; verified: boolean }) {
  const words = useT().metrics.velocity;
  const { formatCount } = useFormat();
  const { medianMs, cases } = group;
  if (!cases.length) return null;
  const count = formatCount(cases.length);
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 text-ui">
      <strong className="tnum inline-flex flex-wrap gap-x-1 font-book text-3xl font-normal tracking-tight text-seed sm:text-4xl">
        {medianMs !== null ? <Delay ms={medianMs} /> : cases.map((item, index) => (
          <span key={index}>{index ? ' · ' : null}<Delay ms={item.adaptationMs} /></span>
        ))}
      </strong>{' '}
      {medianMs !== null ? words.medianDelay(count, verified) : words.delays(count, cases.length, verified)}
    </p>
  );
}

function Overview({ report }: { report: LearningVelocity }) {
  const { velocity: words, weekly } = useT().metrics;
  const { formatCount, formatInstant } = useFormat();
  const { cases, open, maintained, excluded, minFollowUpMs, maxFollowUpMs, now, quality } = report;
  const changes = report.verified.cases.length + report.declared.cases.length;
  const empty = quality.readable ? words.empty : quality.invalid ? weekly.unreadable : weekly.noLearning;
  const other = [
    open.length && words.waiting(formatCount(open.length)),
    maintained.length && words.maintained(formatCount(maintained.length), maintained.length),
    excluded.length && words.uncertain(formatCount(excluded.length)),
  ].filter(Boolean).join(' · ');
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-2xl bg-forest p-5 text-faint sm:px-6">
      <div className="tnum flex flex-wrap justify-between gap-x-3 gap-y-1 text-ui text-faint">
        {cases.length ? (
          <p>
            <strong className="text-seed">{words.observations(formatCount(cases.length), cases.length)}</strong> · {words.followUp} <Age ms={minFollowUpMs!} />
            {minFollowUpMs !== maxFollowUpMs ? <> – <Age ms={maxFollowUpMs!} /></> : null}
          </p>
        ) : null}
        <p>{words.asOf(formatInstant(new Date(now).toISOString()))}</p>
      </div>
      <p className="text-lg font-semibold leading-snug tracking-tight text-white">{cases.length ? words.changed(formatCount(changes), changes) : empty}</p>
      <Answer group={report.verified} verified />
      <Answer group={report.declared} verified={false} />
      {other ? <p className="border-t border-faint/30 pt-2 text-ui text-faint">{other}</p> : null}
    </div>
  );
}

function Distribution({ report, kind, projectId }: { report: LearningVelocity; kind: 'declared' | 'verified'; projectId: string }) {
  const { metrics: { velocity: words }, epics: { learning } } = useT();
  const { formatCount } = useFormat();
  const { cases, medianMs, p85Ms, decisionMedianMs, applicationMedianMs } = report[kind];
  if (!cases.length) return null;
  return (
    <CaseList items={cases} projectId={projectId}>
      <div className="flex min-w-0 flex-col gap-1 px-3 py-3 sm:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="font-bold">{words[kind]} · {words.cases(formatCount(cases.length))}</h3>
          {medianMs !== null ? (
            <p className="tnum text-ui">{words.median} <strong className="text-lg"><Delay ms={medianMs} /></strong>
              {p85Ms !== null ? <> · {words.p85} <strong className="text-lg"><Delay ms={p85Ms} /></strong></> : null}
            </p>
          ) : null}
        </div>
        {decisionMedianMs !== null && applicationMedianMs !== null ? (
          <p className="tnum text-ui text-ink-2">
            {words.stages} · <Delay ms={decisionMedianMs} /> {learning.deciding} · <Delay ms={applicationMedianMs} /> {learning.applying}
          </p>
        ) : null}
      </div>
    </CaseList>
  );
}

function SevenDays({ counts }: { counts: LearningVelocity['sevenDays'] }) {
  const { velocity: words } = useT().metrics;
  const { formatCount } = useFormat();
  const { eligible, verified, declared, waiting, late, recent, undecided, maintained, excluded } = counts;
  const omissions = [
    recent && `${words.recent} · ${formatCount(recent)}`,
    undecided && `${words.undecided} · ${formatCount(undecided)}`,
    maintained && words.maintained(formatCount(maintained), maintained),
    excluded && `${words.excluded} · ${formatCount(excluded)}`,
  ].filter(Boolean).join(' / ');
  return (
    <section aria-labelledby="velocity-seven" className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-line bg-panel p-4 shadow-panel sm:px-5">
      <SectionTitle id="velocity-seven">{words.horizon}</SectionTitle>
      {eligible ? (
        <>
          <p className="tnum flex flex-wrap items-baseline gap-x-4">
            <strong className="text-xl">{words.eligible(formatCount(verified + declared), formatCount(eligible))}</strong>
            <span className="text-ui font-semibold text-accent">{words.byOrigin(formatCount(verified), formatCount(declared))}</span>
          </p>
          {late || waiting ? <p className="text-ui">{words.late} · {formatCount(late)} / {words.pending} · {formatCount(waiting)}</p> : null}
        </>
      ) : <p>{recent ? words.insufficient : words.none}</p>}
      <p className="text-ui leading-relaxed text-ink-2">{words.horizonRule}</p>
      {omissions ? <p className="text-ui text-ink-2"><strong>{words.outside}</strong> · {omissions}</p> : null}
    </section>
  );
}

const keepFocus = keepFocusInContent((area, gone) => !!gone && focusContainer(area.closest('main')?.querySelector('h1') ?? null));

function Analysis({ report, projectId }: { report: LearningVelocity; projectId: string }) {
  const { metrics: { velocity: words }, epics: { learning } } = useT();
  const { formatCount } = useFormat();
  const { open, maintained, excluded, verified, declared, sevenDays } = report;
  return (
    <div ref={keepFocus} className="flex min-w-0 flex-col gap-5">
      <Overview report={report} />
      {open.length ? (
        <section aria-labelledby="velocity-open" className="flex min-w-0 flex-col gap-2">
          <SectionTitle id="velocity-open">{words.open} · {formatCount(open.length)}</SectionTitle>
          <CaseList items={open} projectId={projectId} />
        </section>
      ) : null}
      {verified.cases.length || declared.cases.length ? (
        <section aria-labelledby="velocity-changes" className="flex min-w-0 flex-col gap-3">
          <div>
            <SectionTitle id="velocity-changes">{learning.elapsed}</SectionTitle>
            <p className="mt-1 text-ui text-ink-2">{words.threshold(formatCount(MIN_MEDIAN), formatCount(MIN_P85))}</p>
          </div>
          <Distribution report={report} kind="verified" projectId={projectId} />
          <Distribution report={report} kind="declared" projectId={projectId} />
        </section>
      ) : null}
      {report.cases.length ? <SevenDays counts={sevenDays} /> : null}
      {maintained.length || excluded.length ? (
        <section aria-labelledby="velocity-other" className="flex min-w-0 flex-col gap-2">
          <SectionTitle id="velocity-other">{words.other} · {formatCount(maintained.length + excluded.length)}</SectionTitle>
          <CaseList items={[...maintained, ...excluded]} projectId={projectId} />
        </section>
      ) : null}
      {report.cases.length ? <Effects report={report} projectId={projectId} /> : null}
      <Coverage quality={report.quality} projectId={projectId} />
    </div>
  );
}

/** Rouvrir la bonne liste au retour de l'Epic, sans prendre le focus à une personne qui a déjà repris sa lecture. */
function useArrival(pending: boolean) {
  const { key, state } = useLocation();
  const navigation = useNavigationType();
  const visit = useVisits()?.get(key);
  const target = navigation === 'POP' ? visit?.returnTarget : state?.velocityTarget;
  const served = useRef<string | null>(null);
  useEffect(() => {
    if (served.current === key || (target && pending)) return;
    served.current = key;
    if (!focusIsAdrift() && document.activeElement !== document.querySelector('main')) return;
    const link = target && Array.from(document.querySelectorAll<HTMLElement>('[data-velocity-link]')).find((el) => el.dataset.velocityLink === target);
    if (link) {
      const list = link.closest('details');
      if (list) list.open = true;
      if (focusElement(link)) return revealOnReturn(link, 'center');
    }
    const title = document.querySelector('main h1');
    if (focusContainer(title)) title?.scrollIntoView?.({ block: 'center' });
  }, [key, pending, target]);
}

export default function VelocityView({ project }: { project: Project }) {
  const { language, t } = useLanguage();
  const { weekly, velocity: words } = t.metrics;
  const [params] = useSearchParams();
  const query = useProjectLearning(project.id);
  const retry = useRetryFocus(query);
  useArrival(query.isPending);
  // Comme pour le Bilan, une relecture du Projet entre deux réveils inclut les faits de la minute en cours.
  useNow();
  const now = Date.now();
  const choice = velocityPeriod(params, now, browserTimeZone(), language);
  const back = new URLSearchParams(params);
  back.delete('velocity');
  back.delete('velocityRange');
  const report = query.data && learningVelocity(query.data, choice.period, now);
  return (
    <Page
      title={words.title}
      description={words.description}
      eyebrow={
        <div className="-my-2 flex flex-wrap items-center justify-between gap-x-3">
          <Link to={{ pathname: paths.metrics(project.id), search: back.toString() }} className="inline-flex min-h-11 items-center gap-2 font-medium text-accent hover:underline">
            <ArrowLeft size={16} aria-hidden="true" />
            {back.has('week') ? weekly.back : weekly.metrics}
          </Link>
          <span className="wrap-anywhere text-ink-2">{project.name}</span>
        </div>
      }
    >
      <div className="mx-auto flex w-full max-w-[56rem] min-w-0 flex-col gap-4 wrap-anywhere">
        <PeriodPicker choice={choice} />
        {report ? (
          <>
            {query.isFetching || query.isRefetchError ? (
              <p role="status" aria-label={words.refreshing} className="text-ui text-ink-2">{query.isFetching ? words.refreshing : weekly.stale}</p>
            ) : null}
            <Analysis key={JSON.stringify([project.id, choice.period.from, choice.period.to])} report={report} projectId={project.id} />
          </>
        ) : query.isError ? <ErrorNotice error={query.error} title={words.error} onRetry={retry} /> : (
          <div role="status" aria-busy="true" aria-label={words.loading}><Skeleton className="h-48 w-full" /></div>
        )}
      </div>
    </Page>
  );
}
