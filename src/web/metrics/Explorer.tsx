import { ArrowDown, ChevronDown, ChevronRight, Clock3, Fingerprint, GitFork, GitPullRequest, ListTree, ShieldCheck, Target } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import type { MetricsCfdPoint, MetricsResponse } from '../../shared/api';
import { OutcomesLink } from '../epics/OutcomesLink';
import { useFormat, useLanguage, useT } from '../i18n';
import { failureRateReason } from './failureReason';
import { describeJourney, workStock } from './journey';
import type { MetricsTab } from './params';
import { DurationText, SpokenText } from './SpokenText';
import { formatEfficiency, spokenEfficiency } from './trend';

const icons = { attention: Fingerprint, flow: GitFork, time: Clock3, review: GitPullRequest, quality: ShieldCheck, goals: Target, all: ListTree };
type Topic = keyof typeof icons;
type Family = Exclude<Topic, 'all'>;
const families: readonly Family[] = ['attention', 'flow', 'time', 'review', 'quality', 'goals'];
const basic: readonly Family[] = ['flow', 'time', 'quality', 'goals'];

/** Le détail reste dans les deux onglets d'origine. Un Projet sans relais n’expose pas de validation fictive. */
export function tabFor(topic: Topic): MetricsTab {
  return topic === 'attention' || topic === 'goals' ? 'decisions' : 'flow';
}

// Une adresse créée sans relais peut porter une famille sans onglet. Seul un onglet explicite contraint la famille.
export function selectedTopic(requested: string | null, withTabs: boolean, tab?: MetricsTab): Topic {
  if (requested === 'all') return requested;
  const available = withTabs ? families : basic;
  const family = available.find((key) => key === requested);
  if (family && (!withTabs || !tab || tabFor(family) === tab)) return family;
  return withTabs && tab !== 'flow' ? 'attention' : 'flow';
}

interface Choice {
  topic: Topic;
  withTabs: boolean;
  choose: (key: Topic) => void;
}

export function TopicPicker({ topic, withTabs, choose }: Choice) {
  const { topics, browse, select, topicsByKey: labels } = useT().metrics.explorer;
  const keys: Topic[] = [...(withTabs ? families : basic), 'all'];
  return (
    <div className="analysis-picker">
      <nav aria-label={topics}>
        <p className="analysis-caption">{browse}</p>
        {keys.map((key) => {
          const Icon = icons[key];
          return (
            <button type="button" key={key} aria-current={topic === key ? 'true' : undefined} onClick={() => choose(key)}>
              <Icon size={16} aria-hidden="true" />
              {labels[key]}
            </button>
          );
        })}
      </nav>
      <select aria-label={select} value={topic} onChange={(event) => choose(keys[event.currentTarget.selectedIndex]!)}>
        {keys.map((key) => <option key={key} value={key}>{labels[key]}</option>)}
      </select>
    </div>
  );
}

interface Reading {
  title: string;
  value: ReactNode;
  explanation: string;
}

interface Summary {
  value: string | null;
  caption: string;
  /** Jamais de jauge sans dénominateur. Les relevés ponctuels et les parts d’une période restent distincts. */
  share?: number | null;
  chart?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  note: string;
  rows: Reading[];
}

/** Les colonnes du Kanban, hors Terminé. Les tickets en pause, même ouverts, sont absents du flux cumulé. */
const visibleCount = (point: MetricsCfdPoint) => point.backlog + point.ready + workStock(point);

/** Les points quotidiens du flux cumulé. Le détail des colonnes et leurs valeurs restent dans le graphique du Flux. */
function VisibleTickets({ points }: { points: MetricsCfdPoint[] }) {
  if (points.length < 2) return null;
  const counts = points.map(visibleCount);
  const max = Math.max(1, ...counts);
  const path = counts.map((n, i) => `${100 * i / (counts.length - 1)},${30 - 28 * n / max}`).join(' ');
  return (
    <svg aria-hidden="true" viewBox="0 0 100 32" preserveAspectRatio="none" className="mb-1.5 h-12 w-full text-seed">
      <polygon points={`0,32 ${path} 100,32`} fill="currentColor" opacity=".13" />
      <polyline points={path} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/** Une seule réponse du serveur pour la synthèse, le détail et la copie du rapport, y compris pendant un recalcul. */
function useSummaries(data: MetricsResponse): Record<Family, Summary> {
  const { language, t } = useLanguage();
  const { formatCount: count, formatPercent, formatDecimal } = useFormat();
  const { explorer: words, metricHelp: help, tiles: labels, healthTiles, agentChain, humanWait } = t.metrics;
  const { tiles, health, decisions, review, cycleTimeBreakdown: cycle, cfd } = data;
  const { humanWaits: waits } = cycle;
  const { review: reviewPart } = t.metrics.cycleTimeBreakdown.parts;
  const efficiency = health.efficiency.ratio;
  const { firstPassAcceptance: first, sendBacks } = review;
  const { targetOutcomes: targets, attentionCost: cost, evidencedDeliveries: proven } = decisions;
  const { failureRate: failure, throughput } = tiles;
  const { coverage } = failure;
  const journey = describeJourney(data, language);
  const last = cfd.at(-1);
  const stock = last ? visibleCount(last) : null;
  const shown = (value: number | null) => formatPercent(value, { precise: true });
  const ratio = (part: number, total: number) => total ? `${count(part)} / ${count(total)}` : null;
  const row = (title: string, value: ReactNode, explanation: string): Reading => ({ title, value, explanation });
  const deliveries = (n: number) => labels.deliveries(n, count(n));
  const returns = first.reviewed - first.accepted;

  return {
    attention: waits.share === null ? {
      value: count(decisions.total),
      caption: decisions.total === 1 ? words.recordedOne : words.recorded,
      left: <>{t.metrics.decisionSenses.senses.greenLights} · {count(decisions.greenLights.total)}</>,
      right: <>{t.metrics.decisionSenses.senses.rejections} · {count(decisions.rejections.total)}</>,
      note: words.noCycle,
      rows: [
        row(t.metrics.decisionSenses.senses.reruns, count(decisions.reruns), help.decisionSenses),
        row(t.metrics.decisionSenses.senses.postponements, count(decisions.postponements), help.decisionSenses),
        row(t.metrics.evidenced.title, shown(proven.share), help.evidencedDeliveries),
      ],
    } : {
      value: shown(waits.share),
      caption: words.waiting,
      share: waits.share,
      left: cycle.humanWait > 0
        ? <><DurationText ms={cycle.humanWait} /> / <DurationText ms={cycle.total} /></>
        : <>{labels.cycleTime} · <DurationText ms={cycle.total} /></>,
      right: deliveries(cycle.deliveries),
      note: waits.waited ? `${words.waitingCount(count(waits.waited), waits.waited)} ${words.blocked}` : humanWait.none,
      rows: [
        row(words.medianWait, <DurationText ms={waits.stats.median} />,
          waits.waited && !waits.reliable ? humanWait.unreliable(count(waits.minDeliveries)) : help.humanWait),
        row(words.decisionCount, count(decisions.total), help.decisionSenses),
        row(t.metrics.attentionCost.title, cost.perDelivery === null ? '—' : words.perDelivery(formatDecimal(cost.perDelivery, 1)), help.attentionCost),
        row(t.metrics.evidenced.title, shown(proven.share), help.evidencedDeliveries),
      ],
    },
    flow: {
      value: stock === null ? null : count(stock),
      chart: <VisibleTickets points={cfd} />,
      caption: stock === 1 ? words.flowOne : words.flow,
      left: healthTiles.arrivals(tiles.arrivals.total, count(tiles.arrivals.total)),
      right: deliveries(throughput.total),
      note: cfd.length
        ? `${cfd.length > 1 ? words.flowStart(count(visibleCount(cfd[0]!))) : words.lastDay} ${words.flowScope}`
        : words.flowScope,
      rows: [
        row(labels.throughput, count(throughput.total), help.throughput),
        row(labels.wip, count(tiles.wip.current), help.wip),
        row(healthTiles.ready, count(health.readyAges.stagnant), help.ready),
        row(healthTiles.efficiency,
          <SpokenText written={formatEfficiency(efficiency, language)} spoken={spokenEfficiency(efficiency, language)} />, help.efficiency),
      ],
    },
    time: {
      value: journey.waitShare === null ? null : shown(journey.waitShare),
      caption: words.time,
      share: journey.waitShare,
      left: <DurationText ms={journey.total} />,
      right: deliveries(journey.deliveries),
      note: journey.empty ? t.metrics.journeyPanel.empty : words.timeBasis,
      rows: [
        row(words.medianLead, <DurationText ms={tiles.leadTime.median} />, help.leadTime),
        row(words.medianCycle, <DurationText ms={tiles.cycleTime.median} />, help.cycleTime),
        row(labels.recoveryTime, <DurationText ms={tiles.recoveryTime.median} />, help.recoveryTime),
      ],
    },
    review: {
      value: ratio(first.accepted, first.reviewed),
      caption: first.reviewed === 1 ? words.reviewOne : words.review,
      share: first.rate,
      left: shown(first.rate),
      right: words.returns(count(returns), returns),
      note: !first.reviewed ? agentChain.noReviewed : !first.significant
        ? agentChain.fewReviewed(count(first.reviewed), count(first.minReviewed)) : help.firstPassAcceptance,
      rows: [
        row(agentChain.reviewCoverage, shown(review.coverage), help.reviewCoverage),
        row(agentChain.sendBacks, count(sendBacks.review + sendBacks.integration + sendBacks.validation), help.sendBacks),
        row(reviewPart.label, cycle.review > 0 ? <DurationText ms={cycle.review} /> : reviewPart.none, reviewPart.description),
      ],
    },
    quality: {
      value: ratio(coverage.linked, coverage.bugs),
      caption: coverage.bugs === 1 ? words.qualityOne : words.quality,
      share: coverage.ratio,
      left: labels.coverage(shown(coverage.ratio)),
      note: failureRateReason(failure, language) ?? words.qualityBasis,
      rows: [
        row(labels.failureRate, failure.significant ? shown(failure.rate) : labels.notSignificant, help.failureRate),
        row(healthTiles.reopening, shown(health.reopening.rate), help.reopening),
        row(healthTiles.abandonment, shown(health.abandonment.rate), help.abandonment),
      ],
    },
    goals: {
      value: ratio(targets.withTargetOutcome, targets.startedEpics),
      caption: targets.startedEpics === 1 ? words.goalsOne : words.goals,
      share: targets.share,
      left: shown(targets.share),
      note: targets.startedEpics ? words.goalsBasis : t.metrics.targetOutcomes.none,
      rows: [
        row(t.metrics.targetOutcomes.title, count(targets.withTargetOutcome), help.targetOutcomes),
        row(words.objectivesMissing, count(targets.startedEpics - targets.withTargetOutcome), words.goalsBasis),
      ],
    },
  };
}

function Highlight({ summary, detail }: { summary: Summary; detail?: string }) {
  const words = useT().metrics.explorer;
  const { value, caption, share, left, right, note } = summary;
  const jump = () => {
    const section = document.querySelector<HTMLElement>(`[data-analysis-detail="${detail}"]`);
    if (!section) return;
    const details = section.closest('details');
    if (details) details.open = true;
    section.focus({ preventScroll: true });
    section.scrollIntoView?.({ block: 'start' });
  };
  return (
    <div className="analysis-feature">
      {value === null ? <p className="font-semibold">{words.empty}</p> : <>
        <div className="analysis-answer"><strong>{value.endsWith('%') ? <>{value.slice(0, -1)}<small>%</small></> : value}</strong><p>{caption}</p></div>
        <div>
          {summary.chart}
          {share != null ? <div className="analysis-gauge" aria-hidden="true"><span style={{ width: `${share * 100}%` }} /></div> : null}
          <div className="analysis-bounds tnum"><span>{left}</span><span>{right}</span></div>
        </div>
      </>}
      <div className="analysis-note">
        <p>{note}</p>
        {detail ? <button type="button" onClick={jump}>{words.jump}<ArrowDown aria-hidden="true" size={14} /></button> : null}
      </div>
    </div>
  );
}

export function Overview({ data, topic, choose, withTabs, action }: Choice & { data: MetricsResponse; action: ReactNode }) {
  const words = useT().metrics.explorer;
  const heading = useId();
  const summaries = useSummaries(data);
  const noDetail = (topic === 'goals' && !withTabs) || (topic === 'review' && data.review.handedOff === 0);
  return (
    <section aria-labelledby={heading} className="analysis-overview">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={heading} tabIndex={-1} className="analysis-question" aria-live="polite">{words.questions[topic]}</h2>
        {action}
      </header>
      {topic === 'all' ? (
        <div className="analysis-index">
          {(withTabs ? families : basic).map((key) => (
            <div key={key}>
              <button type="button" onClick={() => choose(key)}>{words.topicsByKey[key]}<ChevronRight aria-hidden="true" size={16} /></button>
              <Readings rows={summaries[key].rows} />
            </div>
          ))}
        </div>
      ) : <>
        <Highlight summary={summaries[topic]} detail={noDetail ? undefined : topic} />
        {topic === 'goals' ? <OutcomesLink entry="goals" /> : null}
        <Readings key={topic} rows={summaries[topic].rows} />
      </>}
    </section>
  );
}

function Readings({ rows }: { rows: readonly Reading[] }) {
  return (
    <div className="analysis-readings">
      {rows.map(({ title, value, explanation }) => (
        <details key={title}>
          <summary>
            <span>{title}</span>
            <strong className="tnum">{value}</strong>
            <ChevronDown aria-hidden="true" size={15} />
          </summary>
          <p>{explanation}</p>
        </details>
      ))}
    </div>
  );
}
