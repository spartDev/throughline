import { describe, expect, it } from 'vitest';
import { parseLearning } from './learning-input';
import { reviewWeek, weeklyLearning, type ProjectLearning } from './weekly';

const hour = 3_600_000;
const zone = 'Europe/Paris';
const now = Date.parse('2026-11-18T08:30:00Z');
const proof = {
  id: 'p', observation: 'Trois départs retardés.', verdict: 'refuted', reference: 'registre 45',
  sourceKind: 'metric', availableAt: '2026-11-01T18:00:00Z',
};
const decision = {
  id: 'd', choice: 'adjust', reason: 'Il manque le manifeste.', planBefore: 'Partir', planAfter: 'Vérifier la liste',
  evidenceIds: ['p'], decisiveEvidenceId: 'p', decidedAt: '2026-11-01T23:00:00Z', // lundi à minuit
};
const change = {
  id: 'c', arbitrationId: 'd', effectiveAt: '2026-11-02T19:00:00Z',
  basis: 'history', reference: 'port-3', kind: 'declined_ticket' as const,
};
const followUp = {
  question: 'Les départs sont-ils à l’heure ?', observation: 'Deux reports.', reference: 'registre 48',
  observedAt: '2026-11-08T23:00:00Z', verdict: 'missed', // lundi suivant
};
const episode = { id: 'quai', evidence: [proof], arbitrations: [decision], changes: [change], followUp };
function source(...episodes: unknown[]): ProjectLearning {
  return {
    epicCount: 3,
    epics: [{ id: 'port-1', title: 'Départs', input: parseLearning({ version: 1, episodes }) }],
    traces: [{ id: change.reference, kind: change.kind, at: Date.parse(change.effectiveAt) }],
  };
}
function review(monday: string, data = source(episode), clock = now) {
  return weeklyLearning(data, reviewWeek(monday, clock, zone));
}

describe('les semaines du bilan dans le fuseau de lecture', () => {
  it.each([['2026-03-23', 167], ['2026-10-19', 169]] as const)('la semaine du %s dure %i h', (day, hours) => {
    const week = reviewWeek(day, now, zone);
    expect(week.end - week.start).toBe(hours * hour);
    expect(week.asOf).toBe(week.end);
    expect(week.next).toBe(reviewWeek(week.next, now, zone).from);
  });
  it.each(['2026-02-30', '2026-11-17', '2026-11-23', '0001-01-01', '1969-12-29', '', '2026-1-5', '∞'])('signale %s et montre la semaine en cours', (requested) => {
    expect(reviewWeek(requested, now, zone)).toMatchObject({ from: '2026-11-16', invalid: true, asOf: now });
  });
  it('ne propose aucune semaine hors des bornes', () => {
    expect(reviewWeek('1970-01-05', now, zone).previous).toBeUndefined();
    expect(reviewWeek(undefined, now, zone)).toMatchObject({ invalid: false, previous: '2026-11-09' });
    expect(reviewWeek(undefined, now, zone).next).toBeUndefined();
  });
});

describe('un récit par Épisode, à la borne d’analyse', () => {
  it('la preuve du dimanche attend encore, sans aucun arbitrage, changement ou verdict humain postérieur', () => {
    const data = review('2026-10-26');
    expect(data.facts).toHaveLength(1);
    expect(data.facts[0]).toMatchObject({
      category: 'to_decide', steps: [{ state: 'to_decide', ageMs: 5 * hour }], followUp: { state: 'pending', question: followUp.question },
    });
    const text = JSON.stringify(data);
    for (const hidden of [decision.reason, change.reference, followUp.reference, followUp.observation]) expect(text).not.toContain(hidden);
  });
  it('avant le choix, réunit les appuis disponibles sans absorber les observations indépendantes', () => {
    const support = { ...proof, id: 'appui', availableAt: '2026-10-23T11:00:00Z' };
    const data = source({
      ...episode, evidence: [support, proof, { ...proof, id: 'autre' }],
      arbitrations: [{ ...decision, evidenceIds: ['appui', 'p'] }],
    });
    const first = review('2026-10-19', data).facts[0]!;
    expect(first.evidence).toEqual([support]);
    expect(first.steps).toMatchObject([{ evidenceId: 'appui', state: 'to_decide' }]);
    const sunday = review('2026-10-26', data).facts[0]!;
    expect(sunday.steps.map((step) => step.evidenceId)).toEqual(['p', 'autre']);
    expect(sunday.steps[0]).toMatchObject({ state: 'to_decide', ageMs: 5 * hour });
    expect(sunday.evidence).toContainEqual(support);
    expect(JSON.stringify(sunday)).not.toContain(decision.reason);
  });
  it('l’arrivée d’un appui est un fait même si la preuve déterminante est plus ancienne', () => {
    const data = source({
      ...episode, evidence: [{ ...proof, availableAt: '2026-10-23T11:00:00Z' }, { ...proof, id: 'appui' }],
      arbitrations: [{ ...decision, evidenceIds: ['appui', 'p'] }],
    });
    expect(review('2026-10-26', data)).toMatchObject({ facts: [{ category: 'to_decide', steps: [{ evidenceId: 'p' }] }], open: [] });
  });
  it('le lundi, rassemble arbitrage et application avec le contexte du dimanche et les trois durées', () => {
    const data = review('2026-11-02');
    expect(data.facts).toHaveLength(1);
    expect(data.open).toEqual([]);
    expect(data.facts[0]).toMatchObject({
      category: 'verified', steps: [{ state: 'verified', decisionMs: 5 * hour, applicationMs: 20 * hour, adaptationMs: 25 * hour }],
      evidence: [proof], followUp: { state: 'pending' },
    });
    expect(JSON.stringify(data)).not.toContain(followUp.observation);
  });
  it('le bilan humain arrive seul dans sa propre semaine, puis ne reparaît pas', () => {
    expect(review('2026-11-09').facts[0]).toMatchObject({ category: 'assessment', followUp: { state: 'observed', verdict: 'missed' } });
    expect(review('2026-11-16')).toMatchObject({ facts: [], open: [] });
  });
  it('inclut maintenant, exclut la milliseconde suivante et fait vieillir les attentes jusqu’à la bonne borne', () => {
    const clock = Date.parse(decision.decidedAt);
    expect(review('2026-11-02', source(episode), clock).facts[0]?.steps[0]).toMatchObject({ state: 'to_apply', ageMs: 0 });
    const later = source({ ...episode, changes: [{ ...change, effectiveAt: '2026-11-19T12:00:00Z' }], followUp: undefined });
    expect(review('2026-11-09', later)).toMatchObject({ facts: [], open: [{ category: 'to_apply', steps: [{ ageMs: 336 * hour }] }] });
    expect(review('2026-11-16', later).open[0]?.steps[0]).toMatchObject({ ageMs: now - clock });
    expect(review('2026-11-02', source(episode), Date.parse(change.effectiveAt) - 1).facts[0]?.category).toBe('to_apply');
  });
  it('une seule histoire avec appuis, un maintien motivé sans délai et un bilan non concluant', () => {
    const data = source({
      ...episode, changes: [], evidence: [proof, { ...proof, id: 'p2', verdict: 'inconclusive' }],
      arbitrations: [{ ...decision, choice: 'maintain', evidenceIds: ['p', 'p2'], planAfter: decision.planBefore }],
      followUp: { ...followUp, verdict: 'inconclusive' },
    });
    expect(review('2026-11-02', data)).toMatchObject({ facts: [{ category: 'maintained', steps: [{ state: 'maintained' }] }], open: [] });
    expect(review('2026-11-02', data).facts[0]?.steps).toHaveLength(1);
    expect(review('2026-11-09', data).facts[0]?.followUp).toMatchObject({ state: 'observed', verdict: 'inconclusive' });
  });
  it('place les changements vérifiés puis déclarés en premier, sans promouvoir les non vérifiables', () => {
    const data = source(
      { ...episode, id: 'inconnu', changes: [{ ...change, reference: 'autre' }] },
      { ...episode, id: 'déclaré', changes: [{ ...change, basis: 'declared' }] }, episode,
    );
    expect(review('2026-11-02', data).facts.map((story) => story.category)).toEqual(['verified', 'declared', 'unverified']);
  });
  it('la clôture connue d’une application annoncée plus tard peut contredire la première, sans dévoiler la suite', () => {
    const later = { ...change, id: 'suite', reference: 'port-4', effectiveAt: '2026-11-10T11:00:00Z' };
    const data = source({ ...episode, changes: [change, later] });
    const first = data.traces[0]!;
    for (const at of [first.at - 1, first.at]) {
      const report = review('2026-11-02', { ...data, traces: [first, { ...first, id: later.reference, at }] });
      expect(report.facts[0]?.steps[0]).toMatchObject({ state: 'uncertain', changes: [{ status: 'verified' }] });
      expect(report.facts[0]?.steps[0]).not.toHaveProperty('adaptationMs');
      expect(report.quality.uncertain).toBe(1);
      expect(JSON.stringify(report)).not.toContain(later.reference);
      expect(JSON.stringify(report)).not.toContain(later.effectiveAt);
    }
    data.traces.push({ ...first, id: later.reference, at: first.at + 1 });
    expect(review('2026-11-02', data).facts[0]?.steps[0]).toMatchObject({ adaptationMs: 25 * hour });
  });
  it('deux applications simultanées peuvent être vérifiées sans attribuer de délai, uniquement après le choix', () => {
    const other = { ...change, id: 'suite', reference: 'port-4' };
    const data = source({ ...episode, changes: [change, other] });
    data.traces.push({ ...data.traces[0]!, id: other.reference });
    const report = review('2026-11-02', data);
    expect(report.facts[0]).toMatchObject({
      category: 'verified', steps: [{ state: 'uncertain', changes: [{ status: 'verified' }, { status: 'verified' }] }],
    });
    expect(report.facts[0]?.steps[0]).not.toHaveProperty('adaptationMs');
    expect(report.quality.uncertain).toBe(1);
    for (const decidedAt of [proof.availableAt, change.effectiveAt]) {
      const early = source({ ...episode, changes: [change, other], arbitrations: [{ ...decision, decidedAt }] });
      expect(review('2026-11-02', { ...early, traces: data.traces }).facts[0]?.category).toBe('uncertain');
    }
  });
  it('une clôture non vérifiée ne contredit pas les premiers changements simultanés si elle est strictement postérieure', () => {
    const second = { ...change, id: 'aussi', reference: 'port-4' };
    const later = { ...change, id: 'suite', reference: 'port-5', effectiveAt: '2026-11-04T11:00:00Z' };
    const data = source({ ...episode, changes: [later, change, second] });
    const first = data.traces[0]!;
    data.traces.push({ ...first, id: second.reference });
    const withClosure = (at: number) => review('2026-11-02', { ...data, traces: [...data.traces, { id: later.reference, at }] });
    const report = withClosure(Date.parse(later.effectiveAt));
    expect(report.facts[0]).toMatchObject({
      category: 'verified', steps: [{ state: 'uncertain', changes: [{ status: 'unverified' }, { status: 'verified' }, { status: 'verified' }] }],
    });
    expect(report.facts[0]?.steps[0]).not.toHaveProperty('adaptationMs');
    expect(report.quality).toMatchObject({ uncertain: 1, unverified: 1 });
    for (const at of [first.at, first.at - 1]) expect(withClosure(at).facts[0]?.category).toBe('uncertain');
    expect(review('2026-11-02', data).facts[0]?.category).toBe('uncertain');
  });
  it('ne transforme ni un ordre inversé, ni une preuve sans date en succès', () => {
    const data = source(
      { ...episode, arbitrations: [{ ...decision, decidedAt: change.effectiveAt }] },
      { ...episode, id: 'incomplet', evidence: [{ ...proof, availableAt: '2026-02-30' }] },
      { id: 'cassé', evidence: '???' },
    );
    const report = review('2026-11-02', data);
    expect(report.facts.map((story) => story.category)).toEqual(['uncertain', 'uncertain']);
    expect(report.quality).toMatchObject({ invalid: 1, uncertain: 2 });
  });
  it('une échéance suit le calendrier local malgré l’heure d’hiver, uniquement après le délai, sans verdict', () => {
    const trial = { id: 'essai', experiment: { observationAnchorAt: '2026-10-24T08:00:00Z', observeAfterDays: 1 } };
    const at = Date.parse('2026-10-25T09:00:00Z');
    const due = (clock: number) => review('2026-10-19', source(trial), clock).facts[0]?.due;
    expect(due(at)).toBeUndefined();
    expect(due(at + 1)).toMatchObject({ day: '2026-10-25' });
    expect(review('2026-11-02', source(trial)).open[0]?.category).toBe('due');
    expect(review('2026-11-02', source({ ...trial, evidence: [proof] })).open[0]?.due).toBeUndefined();
    expect(review('2026-11-02', source({ ...trial, experiment: { observeAfterDays: 0 } })).open).toEqual([]);
  });
  it('le saut de minuit à Téhéran ne fait pas apparaître une échéance du lundi dans la semaine précédente', () => {
    const data = source({ id: 'essai', experiment: { observationAnchorAt: '2021-03-08T00:30:00+03:30', observeAfterDays: 14 } });
    const week = reviewWeek('2021-03-15', now, 'Asia/Tehran');
    expect(weeklyLearning(data, week)).toMatchObject({ facts: [], open: [] });
    const monday = reviewWeek('2021-03-22', week.end, week.timeZone);
    expect(weeklyLearning(data, monday).facts[0]?.due).toMatchObject({ day: '2021-03-22' });
  });
  it('garde une application antérieure à son arbitrage pour signaler l’incohérence, sans révéler le choix futur', () => {
    const outOfOrder = source({ ...episode, arbitrations: [{ ...decision, decidedAt: '2026-11-09T12:00:00Z' }] });
    const report = review('2026-11-02', outOfOrder);
    expect(report.facts[0]?.category).toBe('uncertain');
    expect(JSON.stringify(report)).not.toContain(decision.reason);
    expect(report.quality.uncertain).toBe(1);
    expect(review('2026-11-09', outOfOrder).facts[0]?.followUp?.state).toBe('invalid');
  });
  it('n’avance ni une preuve ni son verdict pour justifier un arbitrage prématuré', () => {
    const outOfOrder = source({ ...episode, evidence: [{ ...proof, availableAt: '2026-11-12T12:00:00Z' }] });
    const report = review('2026-11-02', outOfOrder);
    expect(report.facts[0]?.category).toBe('uncertain');
    expect(JSON.stringify(report)).not.toContain(proof.observation);
    expect(JSON.stringify(report)).not.toContain(proof.verdict);
  });
  it('plusieurs changements la même semaine ne créent qu’un récit, deux Epics aux identifiants d’épisode égaux en créent deux', () => {
    const data = source({
      ...episode, changes: [change, { ...change, id: 'autre', basis: 'declared', reference: 'registre 51', effectiveAt: '2026-11-04T11:00:00Z' }],
    });
    data.epics.push({ ...data.epics[0]!, id: 'port-5' });
    const report = review('2026-11-02', data);
    expect(report.facts.map((item) => item.epic.id)).toEqual(['port-1', 'port-5']);
    expect(report.facts[0]?.steps[0]?.changes).toHaveLength(2);
    expect(report.facts[0]?.steps[0]).toMatchObject({ adaptationMs: 25 * hour });
  });
  it('un relevé humain prématuré ne donne aucune atteinte dans la semaine qui précède l’application', () => {
    const early = source({
      ...episode, followUp: { ...followUp, observedAt: '2026-11-03T09:00:00Z', verdict: 'achieved' },
      changes: [{ ...change, effectiveAt: '2026-11-10T08:00:00Z' }],
    });
    expect(review('2026-11-02', early).facts[0]?.followUp?.state).toBe('invalid');
  });
  it('une date d’essai illisible n’est pas une preuve d’activité', () => {
    const data = source({ id: 'essai', experiment: { observationAnchorAt: 'XX', observeAfterDays: 1 } });
    expect(review('2026-11-02', data)).toMatchObject({ facts: [], open: [], quality: { uncertain: 1 } });
  });
  it('distingue rien de daté, aucun apprentissage, source illisible et aucun fait cette semaine', () => {
    expect(review('2026-11-09', source({ id: 'attente', evidence: [proof] }))).toMatchObject({ facts: [], open: [{ category: 'to_decide' }] });
    expect(review('2026-11-09', source({ id: 'essai' })).quality.readable).toBe(1);
    expect(review('2026-11-09', source()).quality.readable).toBe(0);
    expect(review('2026-11-09', source(null)).quality.invalid).toBe(1);
  });
});
