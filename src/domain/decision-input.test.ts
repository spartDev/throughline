import { describe, expect, it } from 'vitest';
import example from '../../docs/adr/examples/throughline_decision.json';
import { parseDecision } from './decision-input';

const declaration = example.throughline_decision;
const { version, question, requestedAt, options, recommendation } = declaration;
const minimal = { version, question, requestedAt, options: [] };
const option = options[0]!;

describe('Demande structurée v1 (ADR 0020)', () => {
  it('lit l’exemple de l’ADR et ne rend que les champs de la File, sans les pièces ni leurs références', () => {
    const expected = { source: 'structured', question, requestedAt, optionCount: 3, recommendation: { label: 'Les placer en tête', reason: recommendation.reason } };
    expect(parseDecision(declaration)).toEqual(expected);
    expect(parseDecision(JSON.stringify(declaration))).toEqual(expected);
    expect(parseDecision({ ...declaration, options: [...options].reverse() })).toEqual(expected);
  });

  it('autorise une demande sans choix proposé, recommandation ni pièce', () => {
    expect(parseDecision(minimal)).toEqual({ source: 'structured', question, requestedAt, optionCount: 0 });
  });

  it('préserve les caractères du contenu et accepte un décalage horaire explicite', () => {
    const literal = { ...minimal, question: '<em>Ou\n\\non ?</em>', requestedAt: '2024-02-29T23:59:59.001-04:00' };
    expect(parseDecision(literal)).toMatchObject({ source: 'structured', question: literal.question, requestedAt: literal.requestedAt });
  });

  it('lit la même demande en objet, en JSON compact et avec six caractères par chevron échappé', () => {
    const entry = { ...minimal, missing: Array(30).fill('<'.repeat(2048)) };
    const compact = JSON.stringify(entry);
    const expected = { source: 'structured', question, requestedAt, optionCount: 0 };
    expect(parseDecision(entry)).toEqual(expected);
    expect(parseDecision(compact)).toEqual(expected);
    expect(parseDecision(compact.replaceAll('<', '\\u003c'))).toEqual(expected);
  });

  it('borne le JSON avant décodage et l’objet compact à 65 536 unités UTF-16 après décodage', () => {
    const entry = { ...minimal, missing: [...Array<string>(31).fill('😀'.repeat(1024)), ''] };
    entry.missing[31] = 'a'.repeat(65_536 - JSON.stringify(entry).length);
    expect(parseDecision(JSON.stringify(entry)).source).toBe('structured');
    entry.missing[31] += 'a';
    expect(parseDecision(entry).source).toBe('invalid');
    expect(parseDecision(JSON.stringify(entry)).source).toBe('invalid');
    expect(parseDecision(' '.repeat(6 * 65_536) + JSON.stringify(minimal)).source).toBe('invalid');
  });

  it.each([
    ['autre version', { version: 2 }],
    ['version texte', { version: '1' }],
    ['champ inconnu', { approved: true }],
    ['question absente', { question: undefined }],
    ['question invisible', { question: '\u2800 \u200B' }],
    ['question trop longue', { question: 'a'.repeat(2049) }],
    ['date absente', { requestedAt: undefined }],
    ['jour impossible', { requestedAt: '2026-02-29T12:00:00Z' }],
    ['heure impossible', { requestedAt: '2026-12-16T24:00:00Z' }],
    ['sans fuseau', { requestedAt: '2026-12-16T12:00:00' }],
    ['options absentes', { options: undefined }],
    ['options hors liste', { options: {} }],
    ['trop d’options', { options: Array.from({ length: 65 }, (_, i) => ({ ...option, id: String(i) })) }],
    ['objet trop long', { missing: Array(33).fill('x'.repeat(2048)) }],
    ['option sans id', { options: [{ ...option, id: '' }] }],
    ['option sans conséquence', { options: [{ ...option, consequence: null }] }],
    ['option inconnue', { options: [{ ...option, priority: 1 }] }],
    ['options homonymes', { options: [option, option] }],
    ['recommandation orpheline', { recommendation: { ...recommendation, optionId: 'absent' } }],
    ['recommandation sans raison', { recommendation: { optionId: 'tri' } }],
    ['pièce incomplète', { provided: [{ type: 'test', label: 'Essai' }] }],
    ['pièce manquante illisible', { missing: [null] }],
  ])('garde le ticket et refuse toute la demande si %s', (_name, change) => {
    expect(parseDecision({ ...declaration, ...change })).toEqual({ source: 'invalid' });
  });

  it('refuse aussi un objet illisible, sans interrompre les autres tickets', () => {
    for (const value of [null, {}, [], 1, 'texte', JSON.stringify('autre'), false]) {
      expect(parseDecision(value)).toEqual({ source: 'invalid' });
    }
  });
});
