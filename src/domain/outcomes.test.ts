import { describe, expect, it } from 'vitest';
import { analyzeLearning } from './learning';
import { parseLearning } from './learning-input';
import { assessTargetOutcome, summarizeOutcomes } from './outcomes';

const target = 'Livrer le lot en 10 min.';
const day = (d: number) => `2026-11-0${d}T12:00:00Z`;
const followUp = { question: 'Sous dix minutes ?', observedAt: day(5), observation: 'Neuf minutes.', reference: 'fiche 8', verdict: 'achieved' };
const episode = {
  id: 'lot', targetAtStart: '  ' + target,
  evidence: [{ id: 'p', availableAt: day(1), observation: 'Tri rapide.', sourceKind: 'metric', reference: 'registre 2', verdict: 'refuted' }],
  arbitrations: [{ id: 'a', choice: 'maintain', evidenceIds: ['p'], decisiveEvidenceId: 'p', decidedAt: day(2) }],
  followUp,
};
const assess = (episodes: unknown[], status = 'closed', closedAt?: number) =>
  assessTargetOutcome(target + '\n', status, analyzeLearning(parseLearning({ version: 1, episodes }), Date.parse(day(8))), closedAt)!;

describe('le dernier bilan humain d’une cible (ADR 0019)', () => {
  it('exige une cible et une correspondance explicite, sans assouplir le texte', () => {
    expect(assessTargetOutcome(' \n ', 'closed')).toBeUndefined();
    expect(assessTargetOutcome(undefined, 'open')).toBeUndefined();
    expect(assessTargetOutcome(target, 'closed')?.assessment.state).toBe('pending');
    const others = [undefined, 'Mesurer le tri', target.toLowerCase(), target.replace('10 ', '10  ')].map((targetAtStart, i) =>
      ({ ...episode, id: String(i), targetAtStart }));
    const unmatched = { different: 3, unspecified: 1 };
    expect(assess(others)).toMatchObject({ unmatched, assessment: { state: 'pending' } });
    expect(assess([...others, episode])).toMatchObject({ unmatched, assessment: { state: 'observed', verdict: 'achieved' } });
  });

  it('retient le dernier instant et sa propre source, jamais le verdict d’hypothèse', () => {
    const newer = { ...episode, id: 'test', followUp: { ...followUp, observedAt: day(6), reference: 'fiche 9', verdict: 'missed' } };
    const waiting = { ...episode, id: 'prochain', followUp: { question: 'Et demain ?' } };
    const older = { ...episode, id: 'ex-aequo' };
    const result = assess([newer, episode, older, waiting]);
    expect(result.assessment).toMatchObject({ state: 'observed', episodeId: 'test', reference: 'fiche 9', verdict: 'missed' });
    expect(assess([waiting, episode, older, newer])).toEqual(result);
    expect(assess([waiting]).assessment.state).toBe('pending');
  });

  it('ne tranche pas un ex æquo, un bilan invalide ni une lecture partielle', () => {
    const other = { ...episode, id: 'second' };
    const check = (fields: object) => assess([episode, { ...other, followUp: { ...followUp, ...fields } }]).assessment;
    expect(check({ observedAt: '2026-11-05T13:00:00+01:00', verdict: 'missed' })).toEqual({ state: 'tie' });
    for (const observedAt of [day(9), day(2), '2026-02-30T12:00:00Z', undefined]) expect(check({ observedAt })).toEqual({ state: 'invalid' });
    expect(check({ reference: ' ' })).toEqual({ state: 'invalid' });
    expect(check({ verdict: 'confirmed' })).toEqual({ state: 'partial' });
    expect(assess([episode, { id: 'autre', project: 'ailleurs' }]).assessment).toEqual({ state: 'partial' });
  });

  it('compte le constat même avant la clôture et mesure uniquement après celle-ci', () => {
    const at = Date.parse(day(5));
    for (const [closedAt, order] of [[at + 1, 'before'], [at, 'same'], [undefined, 'undated']] as const) {
      const { assessment } = assess([episode], 'closed', closedAt);
      expect(assessment).toMatchObject({ state: 'observed', timing: { order } });
      expect(assessment).not.toHaveProperty('timing.delayMs');
    }
    expect(assess([episode], 'closed', at - 1).assessment).toMatchObject({ timing: { order: 'after', delayMs: 1 } });
    expect(assess([episode], 'open', at - 1).assessment).not.toHaveProperty('timing');
  });

  it('compte chaque Epic fermée une fois et distingue le non concluant de l’absence de constat', () => {
    const outcomes = ['achieved', 'missed', 'inconclusive'].map((verdict) => assess([{ ...episode, followUp: { ...followUp, verdict } }]));
    const unknown = [null, undefined, ' \t '].map((status) => assessTargetOutcome(target, status)!);
    const rows = [...outcomes, assess([]), assess([episode], 'en_attente'), ...unknown].map((o, i) => ({ ...o, id: String(i), title: '' }));
    expect(summarizeOutcomes(rows)).toEqual({
      closed: 4, waiting: [rows[3]], assessed: rows.slice(0, 3), open: [rows[4]], unknown: rows.slice(5),
      verdicts: { achieved: 1, missed: 1, inconclusive: 1 },
    });
    expect(summarizeOutcomes(rows.slice(4)).closed).toBe(0);
  });
});
