import { describe, expect, it } from 'vitest';
import { briefOf } from './brief';
import { parseLearning } from './learning-input';
import { SEVEN_DAYS } from './velocity';
import type { ProjectLearning } from './weekly';

const decision = Date.parse('2026-03-26T12:00:00Z'); // Le changement d'heure en Europe ne décale pas le seuil.
const now = decision + SEVEN_DAYS;
const at = (offset: number) => new Date(decision + offset).toISOString();
const proof = { id: 'p', availableAt: '2024-10-02T10:15:00Z', sourceKind: 'metric', reference: 'carnet privé', observation: '25 minutes.', verdict: 'refuted' };
const choice = {
  id: 'tri', choice: 'adjust', decidedAt: at(0), reason: 'Les lots attendent.', planBefore: 'Vérifier en bout de chaîne.',
  planAfter: 'Vérifier les lots à l’arrivée.', evidenceIds: ['p', 'appui'], decisiveEvidenceId: 'p',
};
const second = { ...choice, id: 'scan', decisiveEvidenceId: 'appui', planAfter: 'Scanner le bordereau.' };
const waiting = { id: 'départ', evidence: [proof, { ...proof, id: 'appui' }], arbitrations: [choice] };
const change = { id: 'c', arbitrationId: choice.id, basis: 'history', kind: 'delivered_ticket' as const, reference: 'lot-1', effectiveAt: at(10) };
const declared = { ...change, id: 'd', basis: 'declared', reference: 'fiche 2', effectiveAt: at(30) };
const applied = { ...waiting, changes: [change] };
const followUp = { question: 'Moins de retards ?', observation: 'Deux incidents.', reference: 'registre secret', verdict: 'missed', observedAt: at(100) };
const epic = { id: 'lot-2', title: 'Contrôles au départ' };
const origin = { project: 'hangar', epic, episodeId: waiting.id };

function source(...episodes: unknown[]): ProjectLearning {
  return {
    epicCount: 1, epics: [{ ...epic, input: parseLearning({ version: 1, episodes }) }],
    traces: [{ id: change.reference, kind: change.kind, at: decision + 10 }],
  };
}

const read = (learning: ProjectLearning, instant = now) => briefOf([{ id: origin.project, learning }], instant);
const empty = { apply: [], effects: [], partial: false };

describe('Brief du matin, depuis le choix et non depuis la preuve', () => {
  it('mesure 168 h écoulées à la milliseconde près depuis un seul Arbitrage, même sur une ancienne preuve et plusieurs appuis', () => {
    const data = source(waiting);
    expect(read(data, now - 1)).toEqual(empty);
    for (const offset of [0, 1]) {
      expect(read(data, now + offset)).toEqual({
        ...empty, apply: [{ ...origin, arbitrationId: choice.id, planAfter: choice.planAfter, ageMs: SEVEN_DAYS + offset }],
      });
    }
  });

  it('ignore les preuves sans choix, les maintiens et les choix à venir', () => {
    expect(read(source(
      { ...waiting, id: 'libre', arbitrations: [] },
      { ...waiting, id: 'maintien', arbitrations: [{ ...choice, choice: 'maintain', planAfter: choice.planBefore }] },
      { ...waiting, arbitrations: [{ ...choice, decidedAt: at(SEVEN_DAYS + 1) }] },
    ))).toEqual(empty);
  });

  it('remplace le rappel à l’instant de l’application et masque jusque-là les changements futurs', () => {
    const data = source({ ...waiting, changes: [{ ...declared, effectiveAt: at(SEVEN_DAYS + 1) }] });
    expect(read(data)).toEqual(read(source(waiting)));
    expect(read(data, now + 1)).toMatchObject({ apply: [], effects: [{ ageMs: 0, status: 'declared' }] });
    expect(read(data, now + 2).effects[0]?.ageMs).toBe(1);
  });

  it('ne propose rien si une clôture déjà connue contredit l’attente, si la chronologie est douteuse ou si une vérification manque', () => {
    for (const item of [
      { ...applied, changes: [{ ...change, effectiveAt: at(SEVEN_DAYS + 1) }] },
      { ...applied, changes: [{ ...declared, effectiveAt: at(0) }] },
      { ...applied, changes: [{ ...change, reference: 'inconnu' }, declared] },
      { ...waiting, arbitrations: [{ ...choice, decidedAt: proof.availableAt }] },
      { ...waiting, experiment: { observationAnchorAt: at(SEVEN_DAYS + 1) } },
      { ...waiting, arbitrations: [{ ...choice, planAfter: ' ' }] },
      { ...waiting, evidence: [proof, { ...proof, id: 'appui', reference: undefined }] },
      { ...applied, arbitrations: [{ ...choice, decidedAt: at(SEVEN_DAYS + 1) }] },
    ]) expect(read(source(item))).toEqual({ ...empty, partial: true });
  });
});

describe('Une seule mesure d’effet par épisode', () => {
  it('retient la dernière application, même dans le désordre et avec plusieurs Arbitrages, sans transmettre les sources', () => {
    const data = source({ ...applied, arbitrations: [choice, second], changes: [{ ...declared, arbitrationId: second.id }, change] });
    expect(read(data)).toEqual({
      ...empty, effects: [{ ...origin, status: 'declared', ageMs: SEVEN_DAYS - 30, subject: 'plan', text: second.planAfter, invalid: false, pendingPlan: false }],
    });
    expect(read(source({ ...applied, changes: [change, declared] })).effects).toMatchObject([{ status: 'declared', ageMs: SEVEN_DAYS - 30 }]);
    expect(read(source({ ...applied, changes: [{ ...declared, effectiveAt: change.effectiveAt }, change] })).effects)
      .toMatchObject([{ status: 'both', ageMs: SEVEN_DAYS - 10 }]);
  });

  it('préfère la question en attente puis la cible de départ et enfin le plan, sans déduire une échéance de l’essai', () => {
    const withTarget = { ...applied, targetAtStart: 'Rester sous dix minutes.', experiment: { observationAnchorAt: proof.availableAt, observeAfterDays: 36500 } };
    expect(read(source(withTarget), decision + 10).effects).toMatchObject([{ status: 'verified', subject: 'target', text: withTarget.targetAtStart, ageMs: 0 }]);
    expect(read(source({ ...withTarget, followUp: { question: followUp.question } })).effects)
      .toMatchObject([{ subject: 'question', text: followUp.question, invalid: false }]);
    expect(read(source(applied)).effects).toMatchObject([{ subject: 'plan', text: choice.planAfter, invalid: false }]);
  });

  it('garde séparés un effet déjà à mesurer et un plan à appliquer, même avant ses sept jours', () => {
    const data = source({ ...applied, arbitrations: [choice, second] });
    expect(read(data, now - 1)).toMatchObject({ apply: [], effects: [{ pendingPlan: true }] });
    expect(read(data)).toMatchObject({
      apply: [{ ...origin, arbitrationId: second.id }], effects: [{ ...origin, pendingPlan: true, text: choice.planAfter }],
    });
  });

  it('exige un bilan strictement postérieur à toutes les applications et accepte chaque verdict humain', () => {
    const assess = (changes: unknown[], fields: object) => read(source({ ...applied, changes, followUp: fields }));
    for (const verdict of ['achieved', 'missed', 'inconclusive']) {
      expect(assess([declared, change], { ...followUp, verdict, observedAt: at(31) })).toEqual(empty);
    }
    for (const fields of [
      { ...followUp, observedAt: at(29) }, { ...followUp, observedAt: at(30) },
      { ...followUp, observedAt: 'hier' }, { ...followUp, reference: undefined }, {},
    ]) {
      const result = assess([change, declared], fields);
      expect(result.effects).toMatchObject([{ invalid: true, subject: 'plan' }]);
      for (const secret of Object.values(followUp)) expect(JSON.stringify(result)).not.toContain(secret);
    }
  });

  it('ne révèle ni la question d’un bilan futur ni ses résultats, et tient compte des corrections au Dernier commit', () => {
    const later = { ...applied, followUp: { ...followUp, observedAt: at(SEVEN_DAYS + 1) } };
    expect(read(source(later))).toEqual(read(source(applied)));
    expect(read(source(later), now + 1)).toEqual(empty);
    expect(read(source({ ...later, changes: [change, { ...declared, effectiveAt: at(SEVEN_DAYS + 2) }] }), now + 2).effects)
      .toMatchObject([{ invalid: true, ageMs: 0 }]);
  });

  it('garde les cas lisibles et distingue une clé illisible ou une lignée indisponible de l’absence de suite', () => {
    const data = source(waiting, { ...applied, id: 'autre' }, { ...applied, id: 'déclaré', changes: [declared] }, { id: '!' });
    expect(read(data)).toMatchObject({ partial: true, apply: [{ episodeId: waiting.id }] });
    expect(read({ ...data, historyUnavailable: true })).toMatchObject({
      partial: true, apply: [{ episodeId: waiting.id }], effects: [{ episodeId: 'déclaré', status: 'declared' }],
    });
    expect(read(source())).toEqual(empty);
  });

  it('isole les traces et départage les égalités par Projet, Epic, épisode et Arbitrage, quel que soit l’ordre de lecture', () => {
    const first = source(applied, { ...waiting, id: 'a', arbitrations: [choice, second] });
    first.epics.push({ ...first.epics[0]!, id: 'lot-10' });
    const other = { ...first, traces: [] };
    const result = briefOf([{ id: 'b', learning: other }, { id: 'a', learning: first }, { id: 'z', learning: null }], now);
    expect(result.partial).toBe(true);
    expect(result.apply.map(({ project, epic, arbitrationId }) => [project, epic.id, arbitrationId])).toEqual(
      ['a', 'b'].flatMap((project) => ['lot-10', 'lot-2'].flatMap((id) => ['scan', 'tri'].map((arb) => [project, id, arb]))),
    );
    expect(result.effects.map(({ project, epic }) => [project, epic.id])).toEqual([['a', 'lot-10'], ['a', 'lot-2']]);
  });
});
