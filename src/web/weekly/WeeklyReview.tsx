import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { reviewWeek, weeklyLearning, type ReviewWeek } from '../../domain/weekly';
import { useProjectLearning } from '../data/hooks';
import type { Project } from '../data/types';
import { useFormat, useLanguage, useT } from '../i18n';
import { focusContainer, focusIsAdrift } from '../lib/focus';
import { browserTimeZone } from '../lib/instant';
import { useNow } from '../lib/useNow';
import { useRetryFocus } from '../lib/useRetryFocus';
import { keepFocusInContent } from '../lib/zoneFocus';
import { Page, SectionTitle } from '../pages/Page';
import { paths } from '../paths';
import { ErrorNotice, Skeleton } from '../ui/states';
import { anonymousText, fullText, readReview, type Account, type Line } from './reading';
import { ReviewCopies } from './ReviewCopies';
import { episodePath, VelocityLink } from './WeeklyLink';

const button = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2 text-ui font-semibold text-accent hover:bg-panel aria-disabled:cursor-default aria-disabled:bg-panel aria-disabled:text-ink-2';

function WeekPicker({ week }: { week: ReviewWeek }) {
  const [, setParams] = useSearchParams();
  const words = useT().metrics.weekly;
  const { formatDayRange } = useFormat();
  function go(day: string | undefined) {
    if (!day) return;
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('week', day);
      return next;
    });
  }
  const current = !week.next && !week.invalid;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div aria-live="polite" aria-atomic="true" className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <strong className="tnum text-xl font-semibold tracking-tight">{formatDayRange(week.from, week.to)}</strong>
          <span className="rounded-lg bg-accent-soft px-2 py-1 text-xs font-semibold text-accent">{week.next ? words.finished : words.current}</span>
        </div>
        <div role="group" aria-label={words.period} className="flex max-w-full flex-wrap items-center gap-1 rounded-xl bg-well p-1">
          <button type="button" onClick={() => go(week.previous)} aria-disabled={!week.previous} aria-label={words.previous} title={words.previous} className={button}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => !current && go(week.currentMonday)} aria-disabled={current} className={button}>{words.today}</button>
          <button type="button" onClick={() => go(week.next)} aria-disabled={!week.next} aria-label={words.next} title={words.next} className={button}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      {week.invalid ? <p role="status" aria-label={words.wrong} className="text-ink-2">{words.wrong}</p> : null}
    </div>
  );
}

function EpisodeLink({ account, projectId }: { account: Account; projectId: string }) {
  const [params] = useSearchParams();
  return (
    <Link
      to={episodePath(projectId, account.epicId, account.episode, params)}
      className="inline-flex min-h-11 w-fit max-w-full scroll-mt-16 scroll-mb-20 items-center gap-2 rounded-md text-ui font-semibold text-accent underline-offset-4 hover:underline"
    >
      <span>{account.link}</span>
      <ArrowUpRight aria-hidden="true" size={14} className="shrink-0" />
    </Link>
  );
}

function Lines({ lines }: { lines: Line[] }) {
  return (
    <div className="grid min-w-0 gap-x-2 gap-y-1.5 leading-relaxed sm:grid-cols-2">
      {lines.map(({ tone, text, label, spoken }, index) => {
        const content = <>{label ? <strong className="font-semibold text-ink">{label} · </strong> : null}{text}</>;
        if (tone === 'fact') return (
          <p key={index} className="col-span-full text-lg font-bold leading-snug whitespace-pre-line">
            {label ? <span className="text-xs font-medium text-ink-2">{label} · </span> : null}
            {text}
          </p>
        );
        if (tone === 'before' || tone === 'after') return (
          <div key={index} className="min-w-0 rounded-lg bg-well px-3 py-2">
            <p className="text-xs font-medium text-ink-2">{label}</p>
            <p className={tone === 'after' ? 'font-semibold' : undefined}>{text}</p>
          </div>
        );
        if (tone === 'timing') return (
          <p key={index} className="tnum col-span-full text-ui font-medium text-ink-2">
            <span aria-hidden="true">{text}</span><span className="sr-only">{spoken}</span>
          </p>
        );
        return <p key={index} className={tone === 'reason' ? 'col-span-full' : 'col-span-full text-ui text-ink-2'}>{content}</p>;
      })}
    </div>
  );
}

function Episode({ account, projectId, next }: { account: Account; projectId: string; next?: Account }) {
  const words = useT().metrics.weekly;
  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-panel px-4 pt-4 pb-1 shadow-panel sm:px-5">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="rounded-md bg-accent-soft px-2 py-1 text-xs font-semibold text-accent">{account.status}</span>
        <h3 className="text-base font-semibold text-ink">{account.title}</h3>
      </header>
      <Lines lines={account.lines} />
      {account.details.length ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-ui font-medium text-accent hover:underline">{words.moreSources}</summary>
          <Lines lines={account.details} />
        </details>
      ) : null}
      {account !== next && account.question ? <p><strong>{words.question}</strong> {account.question}</p> : null}
      <div className="border-t border-line"><EpisodeLink account={account} projectId={projectId} /></div>
    </article>
  );
}

/** Garder une première lecture courte. Les épisodes repliés sont aussi dans la copie. */
function Episodes({ accounts, projectId, next, limit }: { accounts: Account[]; projectId: string; next?: Account; limit: number }) {
  const { formatCount } = useFormat();
  const words = useT().metrics.weekly;
  const remaining = accounts.length - limit;
  const item = (account: Account) => (
    <Episode key={JSON.stringify([account.epicId, account.episode])} account={account} projectId={projectId} next={next} />
  );
  return (
    <>
      {accounts.slice(0, limit).map(item)}
      {remaining > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-accent hover:underline">{words.more(remaining, formatCount(remaining))}</summary>
          <div className="flex min-w-0 flex-col gap-3">{accounts.slice(limit).map(item)}</div>
        </details>
      ) : null}
    </>
  );
}

const keepReviewFocus = keepFocusInContent((area, gone) => !!gone && focusContainer(area.closest('main')?.querySelector('h1') ?? null));

function Review({ project, week, query }: { project: Project; week: ReviewWeek; query: ReturnType<typeof useProjectLearning> }) {
  const { language, t } = useLanguage();
  const words = t.metrics.weekly;
  const retry = useRetryFocus(query);
  const data = query.data;
  const report = useMemo(() => data && weeklyLearning(data, week), [data, week]);
  if (!report) {
    return query.isError ? <ErrorNotice error={query.error} title={words.error} onRetry={retry} /> : (
      <div role="status" aria-label={words.loading} aria-busy="true"><Skeleton className="h-48 w-full" /></div>
    );
  }
  const reading = readReview(report, language, query.isRefetchError);
  const { facts, open, notes, next } = reading;
  const projectId = project.id;
  return (
    <div ref={keepReviewFocus} className="flex min-w-0 flex-col gap-6 wrap-anywhere">
      <section aria-labelledby="weekly-facts" className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1 rounded-2xl bg-forest px-5 py-5 text-faint sm:px-6">
          <h2 id="weekly-facts" className="text-xs font-semibold tracking-widest text-seed uppercase">{words.facts}</h2>
          {reading.overview ? <p className="font-book text-2xl leading-tight tracking-tight text-white sm:text-3xl">{reading.overview}</p> : null}
          {!facts.length ? <p className="mt-1 text-base">{reading.empty}</p> : null}
        </div>
        {facts.length ? <Episodes key={week.from} accounts={facts} projectId={projectId} next={next} limit={2} /> : null}
      </section>
      {open.length ? (
        <section aria-labelledby="weekly-open" className="flex min-w-0 flex-col gap-3">
          <SectionTitle id="weekly-open">{words.open}</SectionTitle>
          <Episodes key={week.from} accounts={open} projectId={projectId} next={next} limit={1} />
        </section>
      ) : null}
      {next ? (
        <section aria-labelledby="weekly-next" className="min-w-0 rounded-2xl bg-accent-soft px-5 pt-4 pb-1">
          <SectionTitle id="weekly-next">{words.question}</SectionTitle>
          <p className="mt-2 text-lg font-semibold leading-snug">{next.question}</p>
          <EpisodeLink account={next} projectId={projectId} />
        </section>
      ) : null}
      <section aria-labelledby="weekly-quality" className="flex min-w-0 flex-col gap-2 rounded-2xl bg-well px-5 py-4 text-ui leading-relaxed text-ink-2">
        <SectionTitle id="weekly-quality">{words.quality}</SectionTitle>
        {notes.map((note) => <p key={note}>{note}</p>)}
      </section>
      <ReviewCopies project={project} week={week} epics={data?.epics ?? []} learningOrigin={data?.projectOrigin}
        full={fullText(reading, project.name, language)} anonymous={anonymousText(report, language)} />
    </div>
  );
}

export default function WeeklyReview({ project }: { project: Project }) {
  const [params] = useSearchParams();
  const { weekly: words, velocity } = useT().metrics;
  const selected = params.getAll('week');
  const day = selected.length === 1 ? selected[0] : '';
  const query = useProjectLearning(project.id);
  // Réveiller la page à chaque minute. Une relecture entre deux réveils a aussi droit à l'instant du nouveau rendu.
  useNow();
  const week = reviewWeek(day, Date.now(), browserTimeZone());
  const filters = new URLSearchParams(params);
  filters.delete('week');

  useEffect(() => {
    if (!focusIsAdrift() && document.activeElement !== document.querySelector('main')) return;
    const title = document.querySelector('main h1');
    if (focusContainer(title)) title?.scrollIntoView?.({ block: 'center' });
  }, [project.id]);

  return (
    <Page
      title={words.title}
      eyebrow={
        <div className="-my-2 flex flex-wrap items-center justify-between gap-x-3">
          <Link to={{ pathname: paths.metrics(project.id), search: filters.toString() }} className="inline-flex min-h-11 items-center gap-2 font-medium text-accent hover:underline">
            <ArrowLeft size={16} aria-hidden="true" />
            {words.metrics}
          </Link>
          <span className="wrap-anywhere text-ink-2">{project.name}</span>
        </div>
      }
    >
      <div className="mx-auto flex w-full max-w-[56rem] min-w-0 flex-col gap-4">
        <WeekPicker week={week} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui text-ink-2">
          <VelocityLink projectId={project.id} />
          {velocity.fromWeek}
        </div>
        <Review project={project} week={week} query={query} />
      </div>
    </Page>
  );
}
