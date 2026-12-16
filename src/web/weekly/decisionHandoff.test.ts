import { describe, expect, it } from 'vitest';
import { parseLearning } from '../../domain/learning-input';
import type { ProjectLearning } from '../../domain/weekly';
import { CATALOGS } from '../i18n';
import { agentText, fragment, locateDecision, type Decided } from './decisionHandoff';

const item: Decided = {
  revision: 'interne', episode: { epic: 'port-7', id: 'charges' }, day: '2026-02-19',
  sourceKind: 'test_result', reference: 'Registre 10', observation: '  Deux colis\n<img src="test">\u2028~~~  ',
  decision: {
    evidenceId: 'e-1', id: 'a-1', choice: 'stop', reason: 'Aucun résultat', planBefore: 'Peser', planAfter: 'Mesurer',
    question: 'Combien de colis ?', availableAt: '2026-02-21T10:05:00.000Z', decidedAt: '2026-02-23T12:40:00.000Z',
  },
};
const fragmentOf = fragment(item);
const evidence = fragmentOf.evidence[0]!;
const arbitration = fragmentOf.arbitrations[0]!;
const episode = { id: 'charges', evidence: [evidence], arbitrations: [arbitration] };
const source = (entry: unknown, id = 'port-7'): ProjectLearning['epics'][number] => ({
  id, title: 'Chargement', input: parseLearning({ version: 1, episodes: [entry] }),
});

describe('La décision et la preuve sur l’Epic', () => {
  it.each(['fr', 'en'] as const)('transmet des valeurs littérales, une question distincte et un fragment lisible (%s)', (language) => {
    const t = CATALOGS[language];
    const text = agentText(item, t);
    expect(text).toContain('metadata.throughline_learning');
    expect(text).toContain(t.evening.decision.literal);
    for (const secret of [item.day, item.revision, 'followUp', 'changes', 'effectiveAt', 'verdict', '\u2028']) expect(text).not.toContain(secret);
    const json = text.slice(text.indexOf('{'));
    const data = JSON.parse(json);
    expect(data).toEqual({ epic: 'port-7', episode: 'charges', evidence: [evidence], arbitrations: [arbitration], question: item.decision.question });
    const { invalid, episodes } = source({ id: data.episode, evidence: data.evidence, arbitrations: data.arbitrations }).input;
    expect(invalid).toBe(false);
    expect(episodes[0]?.evidence[0]?.observation).toBe(item.observation.trim());
    expect(episodes[0]?.arbitrations[0]).toMatchObject(arbitration);
    const unknown = { ...item, episode: null, decision: { ...item.decision, availableAt: undefined, question: undefined } };
    const next = agentText(unknown, t);
    expect(next).toContain(t.evening.decision.ask);
    expect(next).not.toContain('"availableAt"');
    expect(next).not.toContain('"question"');
    expect(fragment(unknown)).toMatchObject({ epic: null, episode: null });
  });

  it('retrouve le couple unique même sans cible préalable, avec des dates exprimées sous un autre décalage', () => {
    const epic = source({ ...episode, arbitrations: [{ ...arbitration, decidedAt: '2026-02-23T13:40:00+01:00' }] });
    expect(locateDecision(item, [epic])).toEqual(item.episode);
    expect(locateDecision({ ...item, episode: null }, [epic])).toEqual(item.episode);
    expect(locateDecision(item, [])).toBe('local');
    expect(locateDecision(item, [source({ id: 'charges' })])).toBe('local');
    const elsewhere = source(episode, 'port-9');
    expect(locateDecision(item, [elsewhere])).toBe('mismatch');
    expect(locateDecision(item, [epic, elsewhere])).toBe('mismatch');
    expect(locateDecision({ ...item, episode: null }, [epic, elsewhere])).toBe('mismatch');
    expect(locateDecision(item, [source({ ...episode, id: 'autre' })])).toBe('mismatch');
  });

  it('ne confond pas deux choix ou deux preuves qui partagent un identifiant', () => {
    for (const changed of [
      { id: 'a-2' }, { reason: 'Erroné' }, { choice: 'investigate' }, { planBefore: 'Différent' },
      { planAfter: 'Différent' }, { decidedAt: '2026-02-23T12:40:00.001Z' },
    ]) expect(locateDecision(item, [source({ ...episode, arbitrations: [{ ...arbitration, ...changed }] })])).toBe('mismatch');
    for (const changed of [
      { sourceKind: 'metric' }, { reference: 'Registre 11' }, { observation: 'Trois colis' },
      { availableAt: undefined }, { availableAt: '2026-02-21T10:06:00.000Z' },
    ]) expect(locateDecision(item, [source({ ...episode, evidence: [{ ...evidence, ...changed }] })])).toBe('mismatch');
    const other = { ...evidence, id: 'e-2' };
    const support = { ...arbitration, evidenceIds: [evidence.id, other.id], decisiveEvidenceId: other.id };
    expect(locateDecision(item, [source({ ...episode, evidence: [evidence, other], arbitrations: [support] })])).toBe('mismatch');
  });
});
