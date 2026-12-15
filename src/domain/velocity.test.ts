import { describe, expect, it } from 'vitest';
import { resolvePeriod } from './calendar';
import { parseLearning } from './learning-input';
import { learningVelocity } from './velocity';
import { reviewWeek, weeklyLearning, type ProjectLearning } from './weekly';

const hour = 3_600_000;
const start = Date.parse('2026-10-25T20:00:00Z'); // dimanche à 21 h à Paris
const at = (hours: number) => new Date(start + hours * hour).toISOString();
const week = reviewWeek('2026-10-19', start, 'Europe/Paris');

const proof = {
  id: 'sonde', observation: 'La chaleur atteint la réserve.', sourceKind: 'metric',
  reference: 'thermomètre 5', availableAt: at(0),
};
const decision = {
  id: 'choix', choice: 'adjust', reason: 'Isoler les semis.', planBefore: 'Ouvrir la serre.', planAfter: 'Déplacer les pots.',
  evidenceIds: [proof.id], decisiveEvidenceId: proof.id, decidedAt: at(5),
};
const change = {
  id: 'abri', arbitrationId: decision.id, basis: 'history', kind: 'delivered_ticket' as const, reference: 'semis-29', effectiveAt: at(25),
};
const assessment = {
  question: 'Les semis ont-ils germé ?', observedAt: at(80), reference: 'serre 18',
  observation: 'Deux pousses seulement.', verdict: 'missed',
};
const observed = { id: 'serre', evidence: [proof] };
const verified = { ...observed, arbitrations: [decision], changes: [change], followUp: assessment };
const declared = { ...verified, id: 'ombre', changes: [{ ...change, basis: 'declared', reference: 'journal 4' }] };
const waiting = { ...observed, id: 'eau', arbitrations: [{ ...decision, decidedAt: at(12) }] };
const maintained = { ...observed, id: 'terre', arbitrations: [{ ...decision, choice: 'maintain', planAfter: decision.planBefore }] };
const inverted = { ...verified, id: 'soleil', arbitrations: [{ ...decision, decidedAt: at(-1) }] };
function project(...episodes: unknown[]): ProjectLearning {
  return {
    epicCount: 3,
    epics: [{ id: 'semis-1', title: 'Culture sous abri', input: parseLearning({ version: 1, episodes }) }],
    traces: [{ id: change.reference, kind: change.kind, at: start + 25 * hour }],
  };
}

describe('de l’observation au premier changement de plan', () => {
  it('suit les observations du dimanche après la semaine, jusqu’au calcul inclus, sans changer le Bilan', () => {
    const data = project(verified);
    expect(weeklyLearning(data, week).facts[0]?.category).toBe('to_decide');
    const read = (hours: number) => learningVelocity(data, week, start + hours * hour);
    expect(read(0).cases).toMatchObject([{ state: 'to_decide', ageMs: 0 }]);
    expect(read(5).cases).toMatchObject([{ state: 'to_apply', ageMs: 0, decisionMs: 5 * hour }]);
    expect(read(25).cases).toMatchObject([{ state: 'verified', adaptationMs: 25 * hour, decisionMs: 5 * hour, applicationMs: 20 * hour }]);
    expect(read(80).assessments).toMatchObject([{ episodeId: observed.id, verdict: 'missed' }]);
    for (const [hours, secret] of [[4, decision.reason], [24, change.reference], [79, assessment.observation], [79, assessment.verdict]] as const) {
      expect(JSON.stringify(read(hours))).not.toContain(secret);
    }
    expect(learningVelocity(data, week, start - 1).cases).toEqual([]);
  });

  it('réconcilie six cas à six jours de recul, sans centile ni part à sept jours', () => {
    const data = project(verified, declared, waiting, { ...observed, id: 'pluie' }, maintained, inverted);
    const report = learningVelocity(data, week, start + 144 * hour);
    expect(report.cases.map((item) => item.state)).toEqual(['verified', 'declared', 'to_apply', 'to_decide', 'maintained', 'inconsistent']);
    expect(report.open).toMatchObject([{ state: 'to_decide', ageMs: 144 * hour }, { state: 'to_apply', ageMs: 132 * hour, decisionMs: 12 * hour }]);
    expect(report.maintained).toMatchObject([{ state: 'maintained', decisionMs: 5 * hour }]);
    expect(report.maintained[0]).not.toHaveProperty('adaptationMs');
    expect(report.excluded).toMatchObject([{ state: 'inconsistent' }]);
    expect(report).toMatchObject({ minFollowUpMs: 144 * hour, maxFollowUpMs: 144 * hour });
    for (const group of [report.verified, report.declared]) {
      expect(group.cases).toHaveLength(1);
      expect(group).toMatchObject({ medianMs: null, p85Ms: null });
    }
    expect(report.sevenDays).toMatchObject({ eligible: 0, recent: 3, undecided: 1, maintained: 1, excluded: 1 });
  });

  it.each([
    ['2026-03-29', '2026-03-28T23:00:00Z', 23],
    ['2026-10-25', '2026-10-24T22:00:00Z', 25],
  ] as const)('découpe le jour local du %s et mesure sept jours de 24 heures', (day, midnight, hours) => {
    const first = Date.parse(midnight);
    const offset = (ms: number) => new Date(first + ms).toISOString();
    const now = first + 168 * hour;
    const period = resolvePeriod({ from: day, to: day }, now, 'Europe/Paris').current;
    const data = project(...[-1, 0, hours * hour - 1, hours * hour].map((ms, index) => ({
      id: String(index), evidence: [{ ...proof, availableAt: offset(ms) }],
      arbitrations: [{ ...decision, decidedAt: offset(ms + hour) }],
    })));
    expect(learningVelocity(data, period, now - 1).sevenDays.eligible).toBe(0);
    const report = learningVelocity(data, period, now);
    expect(report.cases.map((item) => item.episodeId)).toEqual(['1', '2']);
    expect(report.sevenDays).toMatchObject({ eligible: 1, waiting: 1, recent: 1 });
    expect(report.minFollowUpMs).toBe((168 - hours) * hour + 1);
    expect(report.maxFollowUpMs).toBe(168 * hour);
  });

  it('conserve au dénominateur les attentes et choix tardifs, accepte 168 h pile, écarte une milliseconde de plus', () => {
    const data = project(
      verified, waiting, { ...waiting, id: 'tard', arbitrations: [{ ...decision, decidedAt: at(180) }] },
      { ...declared, changes: [{ ...change, basis: 'declared', effectiveAt: at(168) }] },
      { ...declared, id: 'hors', changes: [{ ...change, basis: 'declared', effectiveAt: new Date(start + 168 * hour + 1).toISOString() }] },
      maintained, inverted, { ...observed, id: 'autre' },
    );
    expect(learningVelocity(data, week, start + 200 * hour).sevenDays).toEqual({
      eligible: 5, verified: 1, declared: 1, late: 1, waiting: 2, recent: 0, undecided: 1, maintained: 1, excluded: 1,
    });
  });

  it('ne compte que les preuves déterminantes et les observations indépendantes, un seul bilan par épisode', () => {
    const data = project({
      ...verified, evidence: [proof, { ...proof, id: 'bis' }, { ...proof, id: 'appui' }, { ...proof, id: 'libre' }],
      arbitrations: [
        { ...decision, evidenceIds: [proof.id, 'bis', 'appui'] },
        { ...maintained.arbitrations[0], id: 'second', decisiveEvidenceId: 'bis', evidenceIds: ['bis'], decidedAt: at(70) },
      ],
    });
    expect(learningVelocity(data, week, start + 60 * hour).cases).toMatchObject([
      { evidenceId: proof.id }, { evidenceId: 'bis', state: 'to_decide' }, { evidenceId: 'libre' },
    ]);
    const report = learningVelocity(data, week, start + 200 * hour);
    expect(report.cases.map((item) => item.state)).toEqual(['verified', 'maintained', 'to_decide']);
    expect(report.assessments).toHaveLength(1);
    expect(report.episodeCount).toBe(1);
  });

  it('recense une preuve déterminante sans date même quand son choix reste masqué et qu’elle sert déjà d’appui', () => {
    const data = project({
      ...verified, evidence: [proof, { ...proof, id: 'bis', availableAt: undefined }, { ...proof, id: 'appui' }],
      arbitrations: [
        { ...decision, evidenceIds: [proof.id, 'bis', 'appui'] },
        { ...decision, id: 'second', decisiveEvidenceId: 'bis', evidenceIds: ['bis'], decidedAt: at(250) },
      ],
    });
    for (const hours of [200, 250]) {
      const report = learningVelocity(data, week, start + hours * hour);
      expect(report.quality.unplaced).toMatchObject([{ evidenceId: 'bis', reason: 'date' }]);
      expect(report.cases).toMatchObject([{ evidenceId: proof.id, state: 'incomplete' }]);
    }
  });

  it('écarte le délai et le bilan humain quand l’ancre d’observation est encore à venir', () => {
    const experiment = { startedAt: at(-1), observationAnchorAt: at(250), observeAfterDays: 7 };
    const data = project({ ...verified, experiment });
    const report = learningVelocity(data, week, start + 200 * hour);
    expect(report).toMatchObject({
      cases: [{ state: 'inconsistent' }], verified: { cases: [] }, assessments: [], sevenDays: { eligible: 0, excluded: 1 },
    });
    expect(report.cases[0]).not.toHaveProperty('adaptationMs');
    expect(JSON.stringify(report)).not.toContain(experiment.observationAnchorAt);
    expect(weeklyLearning(data, week).facts[0]?.category).toBe('to_decide');
    expect(learningVelocity(data, week, start + 250 * hour).verified.cases).toHaveLength(1);
  });

  it.each([3, 5, 25, 200])('ne fait pas attendre une application future déjà contredite par une clôture à %i h', (closed) => {
    const future = { ...change, effectiveAt: at(250) };
    const data = project({ ...verified, changes: [future] });
    data.traces[0]!.at = start + closed * hour;
    const report = learningVelocity(data, week, start + 200 * hour);
    expect(report).toMatchObject({ open: [], sevenDays: { eligible: 0, waiting: 0, excluded: 1 } });
    expect(report.cases[0]).not.toHaveProperty('ageMs');
    expect(JSON.stringify(report)).not.toContain(future.reference);
    expect(JSON.stringify(report)).not.toContain(future.effectiveAt);
  });

  it('oppose la clôture connue par un autre épisode à une application future même sans type de changement', () => {
    const future = { ...change, id: 'futur', kind: undefined, effectiveAt: at(250) };
    const data = project(verified, { ...waiting, changes: [future] }, { ...declared, changes: [...declared.changes, future] });
    const now = start + 200 * hour;
    expect(learningVelocity(data, week, now).sevenDays).toMatchObject({ eligible: 1, verified: 1, waiting: 0, declared: 0, excluded: 2 });
    const review = weeklyLearning(data, reviewWeek('2026-10-26', now, 'Europe/Paris'));
    expect(review.facts.find((item) => item.id === declared.id)?.category).toBe('uncertain');
  });

  it('conserve une attente avant la clôture et un premier changement antérieur à une autre clôture', () => {
    const future = { ...change, effectiveAt: at(250) };
    const data = project({ ...verified, changes: [future] });
    expect(learningVelocity(data, week, start + 24 * hour).open).toMatchObject([{ state: 'to_apply' }]);
    const earlier = { ...change, id: 'filet', basis: 'declared', reference: 'journal 9', effectiveAt: at(20) };
    const report = learningVelocity(project({ ...verified, changes: [future, earlier] }), week, start + 200 * hour);
    expect(report.cases).toMatchObject([{ state: 'declared', adaptationMs: 20 * hour }]);
    expect(JSON.stringify(report)).not.toContain(future.reference);
  });

  it('ne remplace jamais un premier changement incertain, même si une autre application est vérifiable', () => {
    const action = { ...change, id: 'autre', basis: 'declared', reference: 'relevé 2' };
    const read = (...changes: unknown[]) => learningVelocity(project({ ...verified, changes }), week, start + 96 * hour).cases[0]!;
    expect(read({ ...action, effectiveAt: at(28) }, change)).toMatchObject({ state: 'verified', adaptationMs: 25 * hour });
    expect(read(change, { ...action, effectiveAt: at(7) })).toMatchObject({ state: 'declared', adaptationMs: 7 * hour });
    for (const [first, state] of [
      [action, 'uncertain'], [{ ...action, effectiveAt: at(5) }, 'uncertain'], [{ ...action, effectiveAt: at(4) }, 'inconsistent'],
      [{ ...action, effectiveAt: undefined }, 'incomplete'], [{ ...action, basis: 'history', effectiveAt: at(8) }, 'unverified'],
    ] as const) {
      const item = read(change, first);
      expect(item.state).toBe(state);
      expect(item).not.toHaveProperty('adaptationMs');
    }
    const data = project({ ...verified, changes: [change, { ...change, id: 'suite', reference: 'semis-5', effectiveAt: at(140) }] });
    data.traces.push({ ...data.traces[0]!, id: 'semis-5', at: start + 20 * hour });
    const report = learningVelocity(data, week, start + 96 * hour);
    expect(report.cases).toMatchObject([{ state: 'uncertain' }]);
    expect(JSON.stringify(report)).not.toContain('semis-5');
  });

  it.each([3, 4, 9, 10])('réserve chaque centile à son groupe de %i durées, sans additionner les médianes', (n) => {
    const sample = (basis: string, length: number) => Array.from({ length }, (_, i) => ({
      ...verified, id: basis + i,
      arbitrations: [{ ...decision, decidedAt: at(i % 2 === 0 ? 1 : 9) }],
      changes: [{ ...change, basis, reference: basis + i, effectiveAt: at(10 + i) }],
    }));
    const data = project(...sample('history', n), ...sample('declared', n - 1));
    data.traces = Array.from({ length: n }, (_, i) => ({ id: 'history' + i, kind: change.kind, at: start + (10 + i) * hour }));
    const { verified: history, declared: reports } = learningVelocity(data, week, start + 200 * hour);
    expect(history.medianMs).toBe(n < 4 ? null : (10 + (n - 1) / 2) * hour);
    expect(history.p85Ms).toBe(n < 10 ? null : 17 * hour + 39 * 60_000);
    expect(reports.medianMs).toBe(n < 5 ? null : (10 + (n - 2) / 2) * hour);
    expect(reports.p85Ms).toBeNull();
    if (n === 9) expect(history.medianMs).not.toBe(history.decisionMedianMs! + history.applicationMedianMs!);
  });

  it('isole les preuves inexploitables et les Epics illisibles, sans dater les lacunes par défaut', () => {
    const data = project(
      { ...observed, evidence: [{ ...proof, availableAt: undefined }, { ...proof, id: 'b', reference: '' }, { ...proof, id: 'c', availableAt: 'hier' }] },
      { id: 'erreur', changes: ['illisible'] },
      { ...verified, id: 'incertain' },
    );
    data.traces = [];
    data.historyUnavailable = true;
    const report = learningVelocity(data, week, start + 200 * hour);
    expect(report.quality).toMatchObject({ epicCount: 3, readable: 1, invalid: 1, historyUnavailable: true });
    expect(report.quality.unplaced.map((item) => item.reason)).toEqual(['date', 'source', 'date']);
    expect(report.cases).toMatchObject([{ state: 'unverified' }]);
    expect(report.sevenDays).toMatchObject({ eligible: 0, excluded: 1 });
  });
});
