import type { LearningStep } from '../../domain/learning';
import type { Evidence } from '../../domain/learning-input';
import { categories, inWeek, uncertainApplication, uncertainStep, type Category, type ReviewWeek, type Story, type WeeklyLearning } from '../../domain/weekly';
import { CATALOGS, FORMATS_BY_LANGUAGE, type Language, type Messages } from '../i18n';
import { epicName } from '../kanban/epics';

type Tone = 'fact' | 'note' | 'reason' | 'before' | 'after' | 'timing';
export interface Line {
  tone: Tone;
  text: string;
  label?: string;
  spoken?: string;
}

export interface Account {
  epicId: string;
  episode: string;
  title: string;
  status: string;
  link: string;
  lines: Line[];
  details: Line[];
  question?: string;
}

const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');

function labels(t: Messages): Record<Category, string> {
  const words = t.metrics.weekly;
  const learning = t.epics.learning;
  return {
    ...learning.state, pending: learning.followUp.pending, assessment: learning.followUp.reported,
    uncertain: words.cautious, due: words.due, trial: words.trial,
  };
}

/** Écrire la somme en heures, même au-delà d'un jour, comme sur la page Epic. */
function timing(step: LearningStep, language: Language, spoken: boolean) {
  const words = CATALOGS[language].epics.learning;
  const format = FORMATS_BY_LANGUAGE[language];
  const duration = spoken ? format.spokenDuration : format.formatDuration;
  const elapsed = (ms: number) => {
    const minutes = Math.round(ms / 60_000);
    if (minutes < 1440) return duration(ms);
    const count = format.formatCount(Math.floor(minutes / 60));
    const hours = spoken ? words.hoursSpoken(count) : words.hours(count);
    return minutes % 60 ? `${hours} ${duration((minutes % 60) * 60_000)}` : hours;
  };
  return join(
    'decisionMs' in step && `${elapsed(step.decisionMs)} ${words.deciding}`,
    'applicationMs' in step && `${elapsed(step.applicationMs)} ${words.applying}`,
    'adaptationMs' in step && `${words.elapsed} ${elapsed(step.adaptationMs)}`,
    'ageMs' in step && `${words.waiting} ${duration(step.ageMs)}`,
  );
}

/** Une seule écriture pour la page, le texte et l'aperçu. Un fait antérieur garde sa date et sa place de contexte. */
function describe(story: Story, week: ReviewWeek, language: Language): Account {
  const t = CATALOGS[language];
  const words = t.metrics.weekly;
  const learning = t.epics.learning;
  const format = FORMATS_BY_LANGUAGE[language];
  const lines: Line[] = [];
  const details: Line[] = [];
  const { category, evidence, experiment, followUp, due } = story;
  const prior = (value?: string | null) => !!value && !inWeek(value, week) && words.previousFact;
  const date = (value?: string | null) => value ? join(prior(value), format.formatInstant(value)) : words.unknownDate;
  const sources = new Map([
    ['user_observation', learning.userObservation], ['metric', learning.metric],
    ['test_result', learning.testResult], ['interview', learning.interview],
  ]);
  const cited = new Set<string>();
  function observation(item: Evidence, into: Line[], support = false) {
    if (cited.has(item.id)) return;
    cited.add(item.id);
    const source = item.sourceKind && (sources.get(item.sourceKind) ?? item.sourceKind);
    const context = prior(item.availableAt);
    into.push({
      tone: support ? 'reason' : 'fact', label: support ? learning.context : context || undefined,
      text: item.observation ?? learning.evidence.missing,
    });
    details.push({ tone: 'note', label: learning.available, text: join(date(item.availableAt), source ?? learning.missing, item.reference ?? learning.missing) });
    const where = category === 'to_decide' && item.verdict ? into : details;
    where.push({ tone: 'note', label: learning.evidence[item.verdict ?? 'pending'], text: story.hypothesis ?? learning.missing });
  }

  if (due) lines.push({ tone: 'fact', text: words.dueDate(format.formatDay(due.day, { year: true })) });
  if (experiment && (experiment.startedAt || experiment.observationAnchorAt)) {
    const into = category === 'trial' || due ? lines : details;
    if (experiment.description || story.hypothesis) {
      into.push({ tone: 'reason', label: learning.experiment, text: experiment.description ?? story.hypothesis! });
    }
    if (experiment.startedAt) into.push({ tone: 'note', text: join(learning.started, date(experiment.startedAt)) });
    if (experiment.observationAnchorAt) into.push({ tone: 'note', text: join(learning.anchor, date(experiment.observationAnchorAt)) });
    if (experiment.observeAfterDays !== undefined) {
      into.push({ tone: 'note', text: learning.observeAfter(experiment.observeAfterDays, format.formatCount(experiment.observeAfterDays)) });
    }
  }

  function describeStep(step: Story['steps'][number], into: Line[]) {
    const { state, arbitration, changes } = step;
    const proof = evidence.find((item) => item.id === step.evidenceId)!;
    observation(proof, into);
    if (arbitration) {
      const { choice, reason, planBefore, planAfter, decidedAt } = arbitration;
      into.push({ tone: 'reason', label: join(prior(decidedAt), learning.choice[choice]), text: reason ?? learning.reasonMissing });
      details.push({ tone: 'note', label: learning.decided, text: join(learning.choice[choice], date(decidedAt)) });
      if (state === 'maintained') {
        const plan = planBefore ?? planAfter;
        if (plan) into.push({ tone: 'before', label: learning.state.maintained, text: plan });
      } else if (planBefore || planAfter) {
        into.push({ tone: 'before', label: learning.before, text: planBefore ?? learning.missing });
        into.push({ tone: 'after', label: learning.after, text: planAfter ?? learning.missing });
      }
    }
    for (const item of evidence) {
      if (!step.evidenceIds.includes(item.id) || story.steps.some((other) => other.evidenceId === item.id)) continue;
      const newSupport = !arbitration && !inWeek(proof.availableAt, week) && inWeek(item.availableAt, week);
      observation(item, newSupport ? lines : details, true);
    }
    if ((uncertainStep(step) || !changes.length) && category !== state) into.push({ tone: 'note', text: learning.state[state] });
    for (const change of changes) {
      // La clôture d'un ticket peut être attestée même si l'ordre de l'arbitrage ne tient pas. Ne pas la promouvoir.
      const status = uncertainApplication(step) ? words.cautious : learning.state[change.status];
      const first = changes.length > 1 && 'changeId' in step && change.id === step.changeId;
      details.push({
        tone: 'reason', label: join(first && learning.firstChange, status),
        text: join(change.kind && learning.change[change.kind], change.reference ?? learning.missing, date(change.effectiveAt)),
      });
    }
    const delay = timing(step, language, false);
    if (delay) into.push({ tone: 'timing', text: delay, spoken: timing(step, language, true) });
  }

  function assessment() {
    if (followUp?.state === 'observed') {
      const into = inWeek(followUp.observedAt, week) ? lines : details;
      details.push({ tone: 'note', text: join(learning.followUp.reported, date(followUp.observedAt), followUp.reference) });
      into.push(
        { tone: 'fact', text: followUp.observation },
        { tone: 'reason', label: learning.followUp[followUp.verdict], text: followUp.question },
      );
      if (story.targetAtStart) into.push({ tone: 'note', label: learning.initial, text: story.targetAtStart });
    } else if (followUp?.state === 'invalid') lines.push({ tone: 'note', text: learning.followUp.invalid });
  }

  for (const change of story.premature) {
    lines.push({ tone: 'note', label: learning.state.inconsistent, text: join(change.reference, date(change.effectiveAt)) });
  }
  if (category === 'assessment') assessment();
  const primary = story.steps.find((step) => !uncertainApplication(step) && step.changes.some((item) => item.status === category && inWeek(item.effectiveAt, week)));
  const application = primary?.changes.find((item) => item.status === category && inWeek(item.effectiveAt, week));
  const ordered = primary ? [primary, ...story.steps.filter((step) => step !== primary)] : story.steps;
  for (const step of ordered) {
    const recent = evidence.some((item) => step.evidenceIds.includes(item.id) && inWeek(item.availableAt, week))
      || inWeek(step.arbitration?.decidedAt, week) || step.changes.some((item) => inWeek(item.effectiveAt, week));
    const waiting = 'ageMs' in step;
    if (waiting && !recent && category !== step.state) lines.push({ tone: 'note', text: words.open });
    describeStep(step, recent || waiting ? lines : details);
  }
  if (category !== 'assessment') assessment();
  if (story.targetAtStart && followUp?.state !== 'observed') details.push({ tone: 'note', label: learning.initial, text: story.targetAtStart });
  if (story.decisionRule) details.push({ tone: 'note', label: learning.rule, text: story.decisionRule });
  if (category === 'pending' && !lines.length) lines.push({ tone: 'fact', text: story.hypothesis ?? learning.followUp.unknown });

  return {
    epicId: story.epic.id, episode: story.id, title: epicName(story.epic),
    status: join(labels(t)[category], application?.kind && learning.change[application.kind]), link: words.see(story.id, story.epic.id), lines, details,
    question: followUp?.state !== 'observed' ? followUp?.question : undefined,
  };
}

export function readReview(report: WeeklyLearning, language: Language, stale: boolean) {
  const { quality, week } = report;
  const words = CATALOGS[language].metrics.weekly;
  const { formatCount, formatDayRange } = FORMATS_BY_LANGUAGE[language];
  const facts = report.facts.map((story) => describe(story, week, language));
  const open = report.open.map((story) => describe(story, week, language));
  const empty = quality.readable ? words.quiet : quality.invalid ? words.unreadable : words.noLearning;
  const changed = report.facts.filter(({ category }) => category === 'verified' || category === 'declared').length;
  const summary = [
    facts.length && words.summary(formatCount(facts.length), facts.length),
    changed && (facts.length === 1 ? labels(CATALOGS[language])[report.facts[0]!.category] : words.changes(formatCount(changed))),
  ].filter(Boolean).join(', ');
  const overview = join(summary, open.length > 0 && words.waiting(formatCount(open.length), open.length));
  const notes = [words.reading, words.coverage(formatCount(quality.readable), formatCount(quality.epicCount))];
  if (quality.invalid) notes.push(words.invalid(formatCount(quality.invalid)));
  if (quality.uncertain) notes.push(words.uncertain(formatCount(quality.uncertain)));
  if (quality.unverified) notes.push(words.unverified(formatCount(quality.unverified)));
  if (quality.historyUnavailable) notes.push(words.missingHistory);
  notes.push(words.basis);
  if (stale) notes.push(words.stale);
  return {
    period: join(formatDayRange(week.from, week.to), week.next ? words.finished : words.current),
    facts, open, overview, empty, notes, next: [...facts, ...open].find((account) => account.question),
  };
}

export type Reading = ReturnType<typeof readReview>;

export function fullText(review: Reading, project: string, language: Language) {
  const words = CATALOGS[language].metrics.weekly;
  const accountText = (account: Account) => [
    join(account.status, account.title), account.link,
    ...[...account.lines, ...account.details].map((line) => join(line.label, line.text)),
    account !== review.next && account.question ? join(words.question, account.question) : '',
  ].filter(Boolean).join('\n');
  return [
    words.title, project, review.period, review.overview,
    '', words.facts, ...(review.facts.length ? review.facts.map(accountText) : [review.empty]),
    ...(review.open.length ? ['', words.open, ...review.open.map(accountText)] : []),
    ...(review.next ? ['', words.question, review.next.question, review.next.link] : []),
    '', words.quality, ...review.notes,
  ].join('\n');
}

/** Liste blanche séparée. Seuls les jours validés et des effectifs quittent le domaine. Aucun texte libre n'est expurgé après coup. */
export function anonymousText({ week, facts, open }: WeeklyLearning, language: Language) {
  const t = CATALOGS[language];
  const words = t.metrics.weekly;
  const { formatDayRange, formatCount } = FORMATS_BY_LANGUAGE[language];
  const names = labels(t);
  const counts = (stories: Story[]) => categories.flatMap((kind) => {
    const count = stories.filter(({ category }) => category === kind).length;
    return count ? [join(names[kind], formatCount(count))] : [];
  });
  return [
    formatDayRange(week.from, week.to),
    '', join(words.facts, formatCount(facts.length)), ...counts(facts),
    '', join(words.open, formatCount(open.length)), ...counts(open),
  ].join('\n');
}
