import { describe, expect, it } from 'vitest';
import { ReadAborted } from '../abort';
import { readsOutsideHead } from '../testing/reads-at-head';
import { type DoltDatabase, DoltQueryError, type QueryOptions, type Row } from './client';
import { readLearning, readProjectLearning } from './learning';
import { assertReadOnly } from './read-only';

const now = Date.parse('2026-11-27T10:00:00Z');
const change = { id: 'c', arbitrationId: 'a', kind: 'delivered_ticket', reference: 's-2', basis: 'history', effectiveAt: '2026-11-22T12:00:00Z' };
const episode = {
  id: 'premier',
  evidence: [{ id: 'p', availableAt: '2026-11-20T12:00:00Z', reference: 'R1', sourceKind: 'metric', observation: 'Une erreur.' }],
  arbitrations: [{
    id: 'a', evidenceIds: ['p'], decisiveEvidenceId: 'p', choice: 'adjust', decidedAt: '2026-11-21T16:00:00Z',
    planBefore: 'Déployer', planAfter: 'Effectuer un essai', reason: 'Erreur inattendue',
  }],
  changes: [change],
};
const log = [
  { commit_hash: 'a', date: '2026-11-20 12:00:00' },
  { commit_hash: 'b', date: '2026-11-22 12:00:00' },
  { commit_hash: 'c', date: '2026-11-23 12:00:00' },
];
const records = [
  { id: 's-1', status: 'open', issue_type: 'epic', seq: '0', learning_kind: 'OBJECT' },
  { id: 's-2', status: 'closed', issue_type: 'task', seq: '0' },
  { id: 's-2', status: 'closed', issue_type: 'task', seq: '1' },
  { id: 's-2', status: 'open', issue_type: 'task', seq: '2' },
];

function database(history: Row[][] | Error, learning: unknown = { version: 1, episodes: [episode] }) {
  const calls: { sqls: readonly string[]; options?: QueryOptions }[] = [];
  const db: DoltDatabase = {
    dir: 'atelier',
    async query(sql, options) {
      calls.push({ sqls: [sql], options });
      return [{ id: 's-1', issue_type: 'epic', head: 'c', learning_kind: 'OBJECT', learning }];
    },
    async queryAll(sqls, options) {
      calls.push({ sqls, options });
      if (history instanceof Error) throw history;
      return history;
    },
  };
  return { db, calls };
}

describe('lecture à la demande de l’apprentissage', () => {
  it('groupe les références dans une seule lecture d’analyse et ne suit aucun lien externe', async () => {
    const { db, calls } = database([log, records], { version: 1, episodes: [episode, {
      ...episode, id: 'autre', changes: [{ ...change, reference: 'https://example.org/a' }, { ...change, id: 'c2', reference: 's-3' }],
    }] });
    const got = await readLearning(db, 's-1', now);
    expect(got?.episodes[0]?.steps[0]?.state).toBe('verified');
    expect(calls).toHaveLength(2);
    expect(calls[1]?.options?.lane).toBe('analysis');
    expect(calls[1]?.sqls.join(' ')).toContain("'s-2', 's-3'");
    expect(calls[1]?.sqls.join(' ')).not.toContain('example.org');
    const sqls = calls.flatMap((call) => call.sqls);
    expect(readsOutsideHead(sqls)).toEqual([]);
    for (const sql of sqls) assertReadOnly(sql);
  });

  it('ne lit pas l’historique pour une version inconnue', async () => {
    const { db, calls } = database([], { version: -1 });
    expect(await readLearning(db, 's-1', now)).toEqual({ episodes: [], invalid: true });
    expect(calls).toHaveLength(1);
  });

  it.each([
    ['une lecture indisponible', new DoltQueryError('indisponible')],
    ['une lignée différente', [log.slice(1, 2), records]],
    ['une création après suppression', [log, records.filter((record) => record.seq !== '1')]],
    ['une horloge corrigée', [[log[0]!, { ...log[1], date: '2026-11-19 12:00:00' }, log[2]!], records]],
    ['une cause de clôture changée', [log, records, [{ issue_id: 's-2', label: 'declined', seq: 1 }]]],
    ['une étiquette illisible à la clôture', [log, records, [{ issue_id: 's-2', seq: 1 }]]],
    ['un lien illisible depuis la clôture', [log, records, [], [{ issue_id: 's-2', seq: 0 }]]],
    ['un Renoncement sans identifiant', [log, records, [{ label: 'declined', seq: 1 }]]],
    ['un Abandon sans identifiant', [log, records, [], [{ type: 'supersedes', seq: 1 }]]],
  ] as [string, Row[][] | Error][])('conserve l’observation et l’arbitrage sans vérifier l’action avec %s', async (_, history) => {
    const got = await readLearning(database(history).db, 's-1', now);
    expect(got?.episodes[0]?.evidence[0]?.observation).toBe('Une erreur.');
    expect(got?.episodes[0]?.steps[0]).toMatchObject({ state: 'unverified', arbitration: { choice: 'adjust' } });
    expect(got?.episodes[0]?.steps[0]).not.toHaveProperty('adaptationMs');
  });

  it('une cause illisible avant la clôture ne retire pas sa preuve', async () => {
    const got = await readLearning(database([log, records, [{ seq: 2 }], [{ seq: 2 }]]).db, 's-1', now);
    expect(got?.episodes[0]?.steps[0]?.state).toBe('verified');
  });

  it('laisse l’abandon du client interrompre la lecture', async () => {
    await expect(readLearning(database(new ReadAborted()).db, 's-1', now)).rejects.toBeInstanceOf(ReadAborted);
  });
});

describe('lecture groupée de l’apprentissage du Projet', () => {
  it('une lecture des clés et une de la lignée sur la voie analysis, même avec plusieurs Epics', async () => {
    const { db, calls } = database([log, records]);
    const query = db.query;
    db.query = async (...args) => {
      const [first] = await query(...args);
      return [first!, { ...first, id: 's-3' }, { ...first, id: 's-4', issue_type: 'Épic' }, { id: 's-5', issue_type: 'epic' }];
    };
    const data = await readProjectLearning(db, now);
    expect(data.epics.map((item) => item.id)).toEqual(['s-1', 's-3']);
    expect(data.epicCount).toBe(3);
    expect(data.traces).toEqual([{ id: 's-2', kind: 'delivered_ticket', at: Date.parse(change.effectiveAt) }]);
    expect(calls.map((call) => call.options?.lane)).toEqual(['analysis', 'analysis']);
    expect(calls[1]?.sqls[1]).toContain("in ('s-2')");
    expect(calls[1]?.sqls[1]).not.toContain('metadata');
    const sqls = calls.flatMap((call) => call.sqls);
    expect(readsOutsideHead(sqls)).toEqual([]);
    for (const sql of sqls) assertReadOnly(sql);
  });

  it('ne consulte aucune lignée sans ticket vérifiable et ne publie aucun champ inconnu', async () => {
    const { db, calls } = database([], { version: 1, episodes: [{ ...episode, changes: [], secret: 'interdit' }], secret: 1 });
    const data = await readProjectLearning(db, now);
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain('secret');
    expect(data.epics[0]?.input.episodes[0]?.evidence[0]?.observation).toBe('Une erreur.');
  });

  it.each([['une autre lignée', [log.slice(0, 2), records]], ['un échec', new DoltQueryError('illisible')]] as const)(
    'ne confirme rien après %s et conserve la déclaration', async (_, rows) => {
      const data = await readProjectLearning(database(rows instanceof Error ? rows : [...rows]).db, now);
      expect(data).toMatchObject({ historyUnavailable: true, traces: [] });
      expect(data.epics[0]?.input.episodes[0]?.changes[0]).toMatchObject(change);
    },
  );

  it('relaie aussi l’abandon en cours d’analyse', async () => {
    await expect(readProjectLearning(database(new ReadAborted()).db, now)).rejects.toBeInstanceOf(ReadAborted);
  });
});
