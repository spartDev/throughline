import { describe, expect, it } from 'vitest';
import { analyzeLearning, type TicketTrace } from './learning';
import { parseLearning } from './learning-input';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-10-26T12:00:00Z');
const observation = {
  id: 'levée', availableAt: '2026-10-24T10:00:00+02:00', sourceKind: 'user_observation',
  observation: 'Aucun des colis perdus n’avait une étiquette illisible.', reference: 'relevé-12', verdict: 'refuted',
};
const choice = {
  id: 'stop', evidenceIds: ['levée'], decisiveEvidenceId: 'levée', decidedAt: '2026-10-24T15:00:00+02:00', choice: 'stop',
  reason: 'La lecture fonctionne.', planBefore: 'Changer le papier.', planAfter: 'Contrôler la collecte.',
};
const action = { id: 'c', arbitrationId: 'stop', kind: 'declined_ticket', basis: 'history', reference: 'p-4', effectiveAt: '2026-10-25T10:00:00+01:00' };
const check = {
  question: 'Moins de deux pertes pour mille colis ?', observedAt: '2026-10-26T09:00:00Z',
  observation: 'Une perte sur les 1 200 envois suivants.', reference: 'suivi-13', verdict: 'achieved',
};
const episode = {
  id: 'papier', targetAtStart: 'Réduire les pertes de colis', hypothesis: 'Le papier devient illisible.',
  evidence: [observation], arbitrations: [choice], changes: [action], followUp: check,
};
const traces: TicketTrace[] = [{ id: 'p-4', kind: 'declined_ticket', at: Date.parse(action.effectiveAt) }];
const parse = (...episodes: unknown[]) => parseLearning(JSON.stringify({ version: 1, episodes }));
const result = (patch: object = {}, history = traces) => analyzeLearning(parse({ ...episode, ...patch }), NOW, history).episodes[0];
const step = (patch: object = {}, history = traces) => result(patch, history)?.steps[0];

describe('Épisode d’apprentissage (ADR 0012)', () => {
  it('décompose le premier changement effectif en Durées écoulées, changement d’heure compris, et garde la preuve déterminante', () => {
    const later = { ...action, id: 'ensuite', reference: 'relevé-13', basis: 'declared', kind: 'control_applied', effectiveAt: '2026-10-25T19:00:00Z' };
    const learning = result({ changes: [later, action] });
    expect(learning?.steps).toMatchObject([{
      evidenceId: 'levée', state: 'verified', decisionMs: 5 * HOUR, applicationMs: 20 * HOUR, adaptationMs: 25 * HOUR, changeId: 'c',
    }]);
    expect(learning?.evidence[0]?.verdict).toBe('refuted');
    expect(learning?.followUp).toMatchObject({ state: 'observed', verdict: 'achieved' });
  });

  it('distingue les deux attentes, même sans verdict, et ne fabrique jamais de changement pour un maintien', () => {
    expect(step({ evidence: [{ ...observation, verdict: undefined }], arbitrations: [], changes: [] })).toMatchObject({ state: 'to_decide', ageMs: 52 * HOUR });
    expect(step({ changes: [] })).toMatchObject({ state: 'to_apply', ageMs: 47 * HOUR, decisionMs: 5 * HOUR });
    const maintained = step({ changes: [], arbitrations: [{ ...choice, choice: 'maintain', planAfter: choice.planBefore }] });
    expect(maintained).toMatchObject({ state: 'maintained' });
    expect(maintained).not.toHaveProperty('adaptationMs');
    expect(step({ arbitrations: [{ ...choice, choice: 'maintain' }] })?.state).toBe('inconsistent');
  });

  it('ne prête pas au maintien une modification de plan, même sans changement cité', () => {
    expect(step({ arbitrations: [{ ...choice, choice: 'maintain' }], changes: [] })?.state).toBe('inconsistent');
  });

  it.each(['reason', 'planBefore', 'planAfter'])('ne date pas une adaptation attribuée sans %s', (field) => {
    const got = step({ arbitrations: [{ ...choice, [field]: ' ' }] });
    expect(got).toMatchObject({ state: 'incomplete', changes: [{ status: 'verified' }] });
    expect(got).not.toHaveProperty('adaptationMs');
  });

  it('admet une trace déclarée et datée, sans jamais la dire vérifiée', () => {
    const declared = { ...action, basis: 'declared', kind: 'control_applied', reference: 'registre 3' };
    expect(step({ changes: [declared] })).toMatchObject({ state: 'declared', adaptationMs: 25 * HOUR });
    expect(step({ changes: [{ ...declared, reference: ' ' }] })?.state).toBe('incomplete');
    expect(step({ changes: [{ ...declared, basis: 'history' }] })?.state).toBe('unverified');
  });

  it.each([
    ['aucun ticket', []],
    ['autre ticket', [{ ...traces[0]!, id: 'p-3' }]],
    ['Livraison', [{ ...traces[0]!, kind: 'delivered_ticket' as const }]],
    ['une milliseconde plus tard', [{ ...traces[0]!, at: Date.parse(action.effectiveAt) + 1 }]],
  ] as const)('ne se fie pas à la déclaration « history » seule : %s', (_, history) => {
    const got = step({}, [...history]);
    expect(got).toMatchObject({ state: 'unverified', arbitration: { choice: 'stop' } });
    expect(got).not.toHaveProperty('adaptationMs');
  });

  it.each([
    [undefined, 'incomplete'], ['2026-10-24', 'inconsistent'], ['2026-10-24T15:00:00', 'inconsistent'],
    ['2026-02-29T12:00:00Z', 'inconsistent'], ['2026-10-24T24:00:00Z', 'inconsistent'],
    ['2026-10-24T08:00:00Z', 'uncertain'], ['2026-10-24T07:59:59Z', 'inconsistent'],
    ['2026-10-24T15:00:00+22:00', 'inconsistent'], ['2026-10-27T10:00:00Z', 'inconsistent'],
  ])('un arbitrage daté %s ne donne ni délai ni âge inventés', (decidedAt, state) => {
    const got = step({ arbitrations: [{ ...choice, decidedAt }] });
    expect(got?.state).toBe(state);
    expect(got).not.toHaveProperty('ageMs');
    expect(got).not.toHaveProperty('adaptationMs');
  });

  it('ne choisit pas arbitrairement entre deux premiers changements le même instant, ni devant un changement non daté', () => {
    const other = { ...action, id: 'autre', kind: 'control_applied', basis: 'declared', reference: 'journal' };
    expect(step({ changes: [action, other] })?.state).toBe('uncertain');
    expect(step({ changes: [action, { ...other, effectiveAt: undefined }] })?.state).toBe('incomplete');
    expect(step({ changes: [{ ...action, effectiveAt: choice.decidedAt }] })?.state).toBe('uncertain');
    expect(step({ evidence: [{ ...observation, availableAt: '2066-10-25T10:00:00Z' }], changes: [], arbitrations: [] })?.state).toBe('inconsistent');
  });

  it('ne compte pas une preuve de contexte comme une deuxième attente, et vérifie sa chronologie', () => {
    const context = { ...observation, id: 'appui', availableAt: '2026-10-24T12:00:00Z' };
    const arbitrations = [{ ...choice, evidenceIds: ['appui', 'levée'] }];
    const got = result({ evidence: [context, observation], arbitrations });
    expect(got?.steps).toHaveLength(1);
    expect(got?.steps[0]).toMatchObject({ evidenceId: 'levée', adaptationMs: 25 * HOUR });
    expect(step({ evidence: [observation, { ...context, availableAt: action.effectiveAt }], arbitrations })?.state).toBe('inconsistent');
  });

  it('ne déduit jamais le résultat sur l’Outcome visé de la preuve, du choix ou du changement', () => {
    expect(result({ followUp: undefined })?.followUp).toBeUndefined();
    expect(result({ followUp: { question: check.question } })?.followUp).toEqual({ question: check.question, state: 'pending' });
    for (const verdict of ['missed', 'inconclusive']) {
      expect(result({ followUp: { ...check, verdict } })?.followUp).toMatchObject({ state: 'observed', verdict });
    }
    for (const patch of [{ reference: '' }, { observedAt: action.effectiveAt }, { observedAt: choice.decidedAt }, { observedAt: '2060-10-25T15:00:00Z' }]) {
      const got = result({ followUp: { ...check, ...patch } });
      expect(got?.followUp).toEqual({ question: check.question, state: 'invalid' });
      expect(got?.steps[0]?.state).toBe('verified');
    }
  });

  it('garde le bilan humain après une date d’application connue mais non vérifiée', () => {
    const got = result({}, []);
    expect(got?.followUp).toMatchObject({ state: 'observed', verdict: 'achieved' });
    expect(got?.steps[0]?.state).toBe('unverified');
    expect(got?.steps[0]).not.toHaveProperty('adaptationMs');
  });

  it('ne calcule aucun délai depuis une preuve antérieure à l’essai ou une source invisible', () => {
    expect(step({ experiment: { startedAt: choice.decidedAt } })?.state).toBe('inconsistent');
    expect(step({ evidence: [{ ...observation, reference: '\u200b' }] })?.state).toBe('incomplete');
  });

  it('préserve les épisodes sans preuve et les champs facultatifs, sans copier de clé étrangère', () => {
    const experiment = { description: 'Lecture en aveugle', startedAt: observation.availableAt, observationAnchorAt: observation.availableAt, observeAfterDays: 7 };
    const parsed = parse({ id: 'futur', experiment, evidence: [], arbitrations: [], changes: [], secret: 'caché' }, { id: 'seul', evidence: [{ ...observation, extra: 'caché' }] });
    const got = analyzeLearning(parsed, NOW);
    expect(got.episodes).toMatchObject([{ id: 'futur', experiment, steps: [] }, { id: 'seul', steps: [{ state: 'to_decide' }] }]);
    expect(JSON.stringify(got)).not.toContain('caché');
  });

  it.each([
    { changes: [action, action] },
    { changes: [{ ...action, project: 'ailleurs' }] },
    { changes: [{ ...action, projectId: 'ailleurs' }] },
    { changes: [{ ...action, arbitrationId: 'ailleurs' }] },
    { evidence: [observation, observation] },
    { arbitrations: [choice, { ...choice, id: 'autre' }] },
    { arbitrations: [{ ...choice, decisiveEvidenceId: 'autre' }] },
    { arbitrations: [{ ...choice, evidenceIds: ['levée', 'levée'] }] },
    { arbitrations: [{ ...choice, evidenceIds: ['levée', 'fantôme'] }] },
    { evidence: [observation, { ...observation, id: 'suite', supersedesId: 'levée' }] },
    { changes: [{ ...action, supersedesId: 'avant' }] },
    { hypothesis: 'x'.repeat(2049) },
  ])('isole une ambiguïté ou une correction sans faire perdre un autre épisode (%#)', (bad) => {
    const got = analyzeLearning(parse({ ...episode, ...bad }, { id: 'intact' }), NOW, traces);
    expect(got.invalid).toBe(true);
    expect(got.episodes.map(({ id }) => id)).toEqual(['intact']);
  });

  it('refuse tous les homonymes et n’interprète pas une version inconnue, une chaîne ou une entrée volumineuse', () => {
    expect(parse(episode, episode)).toMatchObject({ episodes: [], invalid: true });
    for (const source of ['{', 'null', '{"version":2,"episodes":[]}', JSON.stringify('{"version":1,"episodes":[]}'), '{"version":1,"episodes":[],"x":"' + 'x'.repeat(70_000) + '"}']) {
      expect(parseLearning(source)).toEqual({ episodes: [], invalid: true });
    }
  });
});
