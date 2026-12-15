import { addDays, calendarElapsed, dayOf, MIN_CUSTOM_DAY, startOfDay, weeksUntil } from './calendar';
import { analyzeLearning, type LearningEpisode, type LearningStep, type ProjectedEpisode, type TicketTrace } from './learning';
import { type Change, closureReference, type Episode, type LearningInput } from './learning-input';

/** Au Dernier commit. Le serveur ne transmet que les clés décodées et les clôtures des tickets cités (ADR 0013). */
export interface ProjectLearning {
  epicCount: number;
  epics: { id: string; title: string; input: LearningInput }[];
  traces: TicketTrace[];
  historyUnavailable?: true;
}

export interface ReviewWeek {
  from: string;
  to: string;
  start: number;
  end: number;
  asOf: number;
  timeZone: string;
  currentMonday: string;
  previous?: string;
  next?: string;
  invalid: boolean;
}

/** Un lien partage un lundi du calendrier local. Une erreur ramène à cette semaine en la signalant. */
export function reviewWeek(requested: string | undefined, now: number, timeZone: string): ReviewWeek {
  const currentMonday = weeksUntil(now, 1, timeZone)[0]!.from;
  const day = requested ?? currentMonday;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= MIN_CUSTOM_DAY && day <= currentMonday
    && addDays(day, 0) === day && new Date(day).getUTCDay() === 1;
  const from = valid ? day : currentMonday;
  const previous = addDays(from, -7);
  const next = addDays(from, 7);
  const end = startOfDay(next, timeZone);
  return {
    from, to: addDays(from, 6), start: startOfDay(from, timeZone), end, asOf: Math.min(now, end),
    currentMonday, timeZone, invalid: !valid,
    previous: previous >= MIN_CUSTOM_DAY ? previous : undefined,
    next: next <= currentMonday ? next : undefined,
  };
}

type DateField = string | undefined | null;
/** Seul le Bilan a une fin de semaine exclue. Sans elle, Learning Velocity suit les cas jusqu'à la lecture incluse. */
type Cutoff = { asOf: number; end?: number };
const later = (date: DateField, week: Cutoff) => !!date && (Date.parse(date) > week.asOf || (week.end !== undefined && Date.parse(date) >= week.end));
export const inWeek = (date: DateField, week: ReviewWeek) => !!date && !later(date, week) && Date.parse(date) >= week.start;

/** Un épisode ne figure que sous une rubrique. Un arbitrage peut s'appuyer sur plusieurs observations. */
export const categories = [
  'verified', 'declared', 'assessment', 'maintained', 'to_apply', 'to_decide', 'due', 'unverified', 'uncertain', 'trial', 'pending',
] as const;
export type Category = (typeof categories)[number];

interface ReviewEpisode extends LearningEpisode {
  steps: (LearningStep & { evidenceIds: string[] })[];
}

export interface Story extends ReviewEpisode {
  epic: { id: string; title: string };
  category: Category;
  due?: { day: string; days: number };
  /** Une application datée avant le choix qui devait la déclencher. Ne pas révéler le choix à venir. */
  premature: Change[];
}

export interface WeeklyLearning {
  week: ReviewWeek;
  facts: Story[];
  open: Story[];
  quality: {
    epicCount: number;
    readable: number;
    invalid: number;
    uncertain: number;
    unverified: number;
    historyUnavailable: boolean;
  };
}

/**
 * Écarter les étapes postérieures AVANT de mesurer. Sinon une observation du dimanche déjà traitée le lundi
 * apparaîtrait incohérente, sans âge. Une date inconnue reste inconnue. Si une preuve manque à un arbitrage
 * déjà daté, garder un témoin illisible pour qu'il ne puisse pas devenir un changement vérifié.
 */
function atCutoff(episode: Episode, week: Cutoff): ProjectedEpisode {
  const { experiment, followUp } = episode;
  const arbitrations = episode.arbitrations.filter((item) => !later(item.decidedAt, week));
  const pendingEvidenceIds = new Set(episode.arbitrations
    .filter((item) => later(item.decidedAt, week)).map((item) => item.decisiveEvidenceId));
  const cited = new Set(arbitrations.flatMap((item) => item.evidenceIds));
  const evidence = episode.evidence.flatMap((item) => {
    if (!later(item.availableAt, week)) return [item];
    return cited.has(item.id) ? [{
      id: item.id, availableAt: null, sourceKind: undefined, reference: undefined, verdict: undefined, observation: undefined,
    }] : [];
  });
  const changes = episode.changes.filter((item) => !later(item.effectiveAt, week));
  const checkLater = later(followUp?.observedAt, week);
  // Un relevé qui précède une application de l'épisode ne devient pas recevable simplement parce qu'on l'a masquée.
  const tooEarly = arbitrations.length < episode.arbitrations.length || changes.length < episode.changes.length;
  return {
    ...episode, evidence, arbitrations, changes, pendingEvidenceIds,
    experiment: experiment && {
      ...experiment,
      startedAt: later(experiment.startedAt, week) ? null : experiment.startedAt,
      // Une ancre postérieure à la semaine est masquée. À la lecture, une ancre encore future contredit l'observation (ADR 0012).
      observationAnchorAt: later(experiment.observationAnchorAt, week)
        ? (week.end === undefined ? null : undefined) : experiment.observationAnchorAt,
    },
    followUp: !followUp ? undefined : checkLater ? {
      question: followUp.question, observedAt: undefined, observation: undefined, reference: undefined, verdict: undefined,
    } : tooEarly && followUp.observedAt ? { ...followUp, verdict: undefined } : followUp,
  };
}

/** Même avant la preuve ou le choix, une clôture déjà connue contredit une application annoncée pour plus tard. */
function conflictingClosures(original: Episode, week: Cutoff, closures: ReadonlyMap<string, number>) {
  const byArbitration = new Map<string, number>();
  for (const change of original.changes) {
    if (!later(change.effectiveAt, week)) continue;
    const reference = closureReference(change);
    if (!reference) continue;
    const closed = closures.get(reference);
    if (closed === undefined || closed > week.asOf || closed === week.end) continue;
    const id = change.arbitrationId;
    byArbitration.set(id, Math.min(closed, byArbitration.get(id) ?? Infinity));
  }
  return byArbitration;
}

/** Conserver les contraintes du Dernier commit sans remettre un choix ou une application à venir dans le récit. */
function reviewEpisode(episode: LearningEpisode, original: Episode, week: Cutoff, closures: ReadonlyMap<string, number>) {
  // Avant le choix, ne réunir les appuis qu’à partir du moment où la preuve déterminante est disponible.
  const available = new Set(episode.evidence.filter((item) => item.availableAt).map((item) => item.id));
  const groups = original.arbitrations.filter((item) => available.has(item.decisiveEvidenceId));
  const cited = new Set(groups.flatMap((item) => item.evidenceIds));
  const steps: ReviewEpisode['steps'] = [];
  const conflicts = conflictingClosures(original, week, closures);
  for (const step of episode.steps) {
    const { evidenceId, arbitration, changes } = step;
    const group = arbitration ?? groups.find((item) => item.decisiveEvidenceId === evidenceId);
    if (!group && available.has(evidenceId) && cited.has(evidenceId)) continue;
    const evidenceIds = arbitration?.evidenceIds ?? group?.evidenceIds.filter((id) => available.has(id)) ?? [evidenceId];
    // Une clôture déjà connue contredit l'attente ou les premiers changements, ex æquo compris.
    // Strictement postérieure, elle laisse le premier changement fiable mais le Brief signale le désaccord.
    const applied = 'changeId' in step || (step.state === 'uncertain' && step.simultaneous);
    const closed = arbitration && conflicts.get(arbitration.id);
    if (closed !== undefined && (applied || (week.end === undefined && step.state === 'to_apply'))) {
      const at = applied ? Math.min(...changes.map((change) => Date.parse(change.effectiveAt!))) : week.asOf;
      if (closed <= at) {
        steps.push({ evidenceId, evidenceIds, arbitration, changes, state: 'uncertain' });
        continue;
      }
    }
    steps.push({ ...step, evidenceIds });
  }
  return { episode: { ...episode, steps }, conflictingClosure: conflicts.size > 0 };
}

/** Le délai prévu suit l'heure du mur (ADR 0004). Il ne date ni un résultat ni une preuve. */
function overdue(episode: LearningEpisode, week: ReviewWeek): Story['due'] {
  const { observationAnchorAt, observeAfterDays } = episode.experiment ?? {};
  if (!observationAnchorAt || observeAfterDays === undefined || episode.evidence.some((proof) => proof.verdict)) return;
  const start = Date.parse(observationAnchorAt);
  if (calendarElapsed(start, week.asOf, week.timeZone) <= observeAfterDays * 86_400_000) return;
  const day = addDays(dayOf(start, week.timeZone), observeAfterDays);
  // Si minuit saute, la borne exclue peut déjà lire 1 h le lundi.
  if (day > week.to) return;
  return { day, days: observeAfterDays };
}

export const uncertainStep = ({ state }: LearningStep) => state === 'uncertain' || state === 'inconsistent' || state === 'incomplete';

export const uncertainApplication = (step: LearningStep) => uncertainStep(step) && !(step.state === 'uncertain' && step.simultaneous);

function classify(episode: ReviewEpisode, input: Episode, due: Story['due'], week: ReviewWeek) {
  const facts = new Set<Category>();
  const open = new Set<Category>();
  const during = (date: DateField) => inWeek(date, week);
  const { evidence, steps, followUp, experiment } = episode;
  const premature = input.changes.filter((change) => !input.arbitrations.some((item) => item.id === change.arbitrationId));
  if (premature.some((change) => during(change.effectiveAt))) facts.add('uncertain');
  const observed = input.followUp?.observedAt;
  if (during(observed)) facts.add(followUp?.state === 'observed' ? 'assessment' : 'uncertain');
  if (during(experiment?.startedAt) || during(experiment?.observationAnchorAt)) facts.add('trial');
  if (due) (due.day >= week.from ? facts : open).add('due');
  for (const step of steps) {
    const { arbitration, state } = step;
    const recent = evidence.some((item) => step.evidenceIds.includes(item.id) && during(item.availableAt)) || during(arbitration?.decidedAt);
    if (state === 'to_decide' || state === 'to_apply') (recent ? facts : open).add(state);
    else if (recent && state === 'maintained') facts.add('maintained');
    else if (recent && uncertainStep(step)) facts.add('uncertain');
    for (const change of step.changes) {
      if (!during(change.effectiveAt)) continue;
      facts.add(uncertainApplication(step) || change.status === 'incomplete' ? 'uncertain' : change.status);
    }
  }
  // La question n'a pas de date propre. On la rappelle dès qu'un fait daté de l'épisode est connu.
  if (followUp?.state === 'pending' && (experiment?.startedAt || experiment?.observationAnchorAt || evidence.some((item) => item.availableAt))) {
    open.add('pending');
  }
  const recent = facts.size > 0;
  const category = categories.find((kind) => (recent ? facts : open).has(kind));
  return { recent, category, premature };
}

/** Une seule vérification de toutes les références. La borne est celle du Bilan ou l'instant de lecture pour Learning Velocity. */
export function projectedEpisodes(source: ProjectLearning, cutoff: Cutoff) {
  const entries = source.epics.flatMap(({ id, title, input }) => input.episodes.map((original) => ({
    epic: { id, title }, original, input: atCutoff(original, cutoff),
  })));
  const { episodes } = analyzeLearning({ episodes: entries.map((entry) => entry.input), invalid: false }, cutoff.asOf, source.traces);
  const closures = new Map(source.traces.map((trace) => [trace.id, trace.at]));
  return entries.map((entry, index) => ({
    ...entry, ...reviewEpisode(episodes[index]!, entry.original, cutoff, closures),
  }));
}

/** Jusqu’à l’instant de lecture inclus, pour Learning Velocity et le Brief. Une lignée indisponible ne vérifie aucune application. */
export function episodesAt(source: ProjectLearning, now: number) {
  const traces = source.historyUnavailable ? [] : source.traces.filter((trace) => trace.at <= now);
  return projectedEpisodes({ ...source, traces }, { asOf: now });
}

/** L'horloge est celle de la semaine demandée. Le calcul ne lit ni l'heure de la machine, ni un journal parallèle. */
export function weeklyLearning(source: ProjectLearning, week: ReviewWeek): WeeklyLearning {
  const facts: Story[] = [];
  const open: Story[] = [];
  const quality = {
    epicCount: source.epicCount, readable: source.epics.filter(({ input }) => input.episodes.length).length,
    invalid: source.epics.filter(({ input }) => input.invalid).length, uncertain: 0, unverified: 0,
    historyUnavailable: !!source.historyUnavailable,
  };
  for (const { input, original, epic, episode } of projectedEpisodes(source, week)) {
    const invalidDate = original.experiment?.startedAt === null || original.experiment?.observationAnchorAt === null;
    const due = overdue(episode, week);
    const { category, recent, premature } = classify(episode, input, due, week);
    if (invalidDate || premature.length || episode.steps.some(uncertainStep) || episode.followUp?.state === 'invalid') quality.uncertain++;
    if (episode.steps.some((step) => step.changes.some((change) => change.status === 'unverified'))) quality.unverified++;
    if (category) (recent ? facts : open).push({ ...episode, epic, category, due, premature });
  }
  const byCategory = (a: Story, b: Story) => categories.indexOf(a.category) - categories.indexOf(b.category);
  return { week, facts: facts.sort(byCategory), open: open.sort(byCategory), quality };
}
