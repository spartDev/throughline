import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { IssuesResponse, LearningResponse } from '../../shared/api';
import { yieldToEventLoop } from '../../testing/event-loop';
import { buildServer } from '../server';
import { createDatabase, hasBinary, isolatedDoltEnv } from '../testing/dolt-fixture';
import { startSqlServer } from '../testing/dolt-server';
import { scratchDir } from '../testing/scratch';
import { sqlString } from './client';

const effectiveAt = '2026-10-02T10:00:00Z';
const proof = { id: 'p', observation: 'Des « A »\nà relire', sourceKind: 'user_observation', reference: 'fiche 19', availableAt: '2026-10-01T09:00:00Z' };
const decision = { id: 'd', choice: 'adjust', reason: 'Des coquilles subsistent.', planBefore: 'Imprimer', planAfter: 'Relire', evidenceIds: ['p'], decisiveEvidenceId: 'p', decidedAt: '2026-10-01T14:00:00Z' };
function episode(id: string, reference: string, kind = 'delivered_ticket', date = effectiveAt) {
  const change = { id: 'c', kind, basis: 'history', effectiveAt: date, reference, arbitrationId: 'd' };
  return { id, evidence: [proof], arbitrations: [decision], changes: [change], champInconnu: 'secret' };
}
const learning = {
  version: 1,
  episodes: [
    episode('livré', 'f-1'), episode('renoncé', 'f-2', 'declined_ticket'), episode('tardif', 'f-3', 'declined_ticket'),
    episode('doublon', 'f-4'), episode('remplacé', 'f-5'), episode('rouvert', 'f-6'), episode('supprimé', 'f-7'),
    episode('barrière', 'f-8'), episode('introuvable', 'x-1'), episode('autreDate', 'f-1', 'delivered_ticket', '2026-10-02T10:00:00.001Z'),
    episode('néFermé', 'f-9'), episode('autreCause', 'f-1', 'declined_ticket'),
  ],
};
const metadata = (value: unknown) => sqlString(JSON.stringify({ throughline_learning: value, autre: 'secret', outcome: '  Réduire le délai  ' }));

/** La date de fiche (le 8) diffère volontairement de la vraie clôture du 2. Le 4, l'Epic adopte le contrat. */
async function build(root: string, env: NodeJS.ProcessEnv) {
  const beads = join(root, 'atelier', '.beads');
  mkdirSync(beads, { recursive: true });
  writeFileSync(join(beads, 'metadata.json'), JSON.stringify({ backend: 'dolt', database: 'dolt', dolt_mode: 'embedded', dolt_database: 'tdb' }));
  const dir = join(beads, 'embeddeddolt', 'tdb');
  const base = createDatabase(env, dir);
  await yieldToEventLoop();
  base.sql(`
    create table issues (
      id varchar(255) primary key, title varchar(500) not null, status varchar(32) not null default 'open',
      priority int not null default 2, issue_type varchar(32) not null default 'task', assignee varchar(255),
      created_at datetime not null, updated_at datetime not null, closed_at datetime, metadata json);
    create table dependencies (issue_id varchar(255), depends_on_issue_id varchar(255), type varchar(32), primary key(issue_id, depends_on_issue_id));
    create table labels (issue_id varchar(255), label varchar(255), primary key (issue_id, label));
    create table comments (id int primary key);
    create table config (\`key\` varchar(255) primary key, value text not null);
    insert into config values ('issue_prefix', 'f');
    insert into issues (id, title, issue_type, created_at, updated_at) values
      ${Array.from({ length: 13 }, (_, i) => `('f-${i}', 'Fiche ${i}', '${i === 8 ? 'gate' : i === 0 || i >= 10 ? 'epic' : 'task'}', '2026-10-01 09:00:00', '2026-10-01 09:00:00')`).join(', ')};
    update issues set status = 'closed' where id = 'f-9';`);
  base.commit(1, 'création');
  await yieldToEventLoop();
  base.sql(`
    update issues set status = 'closed', closed_at = '2026-10-08 10:00:00' where id in ('f-1','f-2','f-3','f-4','f-5','f-6','f-7','f-8');
    insert into labels values ('f-2', 'declined');
    insert into dependencies values ('f-4','f-1','duplicates'), ('f-5','f-1','supersedes');`);
  base.commit(2, 'clôtures');
  await yieldToEventLoop();
  base.sql(`
    update issues set status = 'open' where id = 'f-6';
    delete from issues where id = 'f-7';
    insert into labels values ('f-3', 'declined');`);
  base.commit(3, 'label tardif et réouverture');
  await yieldToEventLoop();
  base.sql(`
    update issues set metadata = ${metadata(learning)} where id in ('f-0', 'f-1');
    update issues set metadata = ${metadata(JSON.stringify(learning))} where id = 'f-10';
    update issues set metadata = ${metadata({ version: 2 })} where id = 'f-11';`);
  base.commit(4, 'première inscription');
  await yieldToEventLoop();
  base.sql(`update issues set title = 'Nouvelle fiche' where id = 'f-0'`);
  base.commit(5, 'après le relevé');
  base.sql("update issues set metadata = null where id = 'f-0'; delete from labels; update issues set status = 'open' where id = 'f-1'");
  return dir;
}

async function read(root: string) {
  const app = buildServer({ config: { roots: [root], projects: [], hiddenProjects: [] }, live: { intervalMs: 3_600_000 } });
  try {
    const url = '/api/projects/atelier/issues';
    const board = await app.inject({ url });
    expect(board.statusCode, board.body).toBe(200);
    const get = async (id: string) => {
      const response = await app.inject({ url: `${url}/${id}/learning` });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<LearningResponse>().learning;
    };
    for (const id of ['f-1', 'f-99']) expect((await app.inject({ url: `${url}/${id}/learning` })).statusCode).toBe(404);
    return { board: board.json<IssuesResponse>(), record: await get('f-0'), string: await get('f-10'), unknown: await get('f-11'), absent: await get('f-12') };
  } finally {
    await app.close();
  }
}

describe.skipIf(!hasBinary('dolt'))('Apprentissage d’une Epic au Dernier commit (ADR 0012)', { timeout: 120_000 }, () => {
  let root: string;
  let dir: string;
  let direct: Awaited<ReturnType<typeof read>>;
  let env: NodeJS.ProcessEnv;
  beforeAll(async () => {
    root = realpathSync(scratchDir('bdesk-learning-'));
    env = isolatedDoltEnv();
    dir = await build(root, env);
    direct = await read(root);
  }, 180_000);

  it('ne rend au tableau que l’Outcome visé et la présence sur les seules Epics, sans les autres clés', () => {
    expect(direct.board.issues.filter((issue) => issue.hasLearning).map((issue) => issue.id)).toEqual(['f-0', 'f-10', 'f-11']);
    expect(direct.board.issues.find((issue) => issue.id === 'f-0')?.targetOutcome).toBe('Réduire le délai');
    expect(JSON.stringify(direct)).not.toContain('secret');
    expect(JSON.stringify(direct.board)).not.toContain('fiche 19');
  });

  it('ne confirme que les deux vraies Transitions sur le bon ticket, à la bonne date et avec le label dès la clôture', () => {
    expect(direct.record?.episodes.map((row) => row.steps[0]?.state)).toEqual(['verified', 'verified', ...Array(10).fill('unverified')]);
    expect(direct.record?.episodes[1]?.steps[0]).toMatchObject({ adaptationMs: 25 * 3_600_000 });
    expect(direct.record?.episodes[0]?.evidence[0]?.observation).toBe(proof.observation);
    expect(direct.record?.firstRecordedAt).toBe('2026-10-04T10:00:00.000Z');
  });

  it('distingue une chaîne JSON et une version inconnue d’une absence', () => {
    expect(direct.string).toEqual({ episodes: [], invalid: true });
    expect(direct.unknown).toEqual(direct.string);
    expect(direct.absent).toBeNull();
  });

  it('donne les mêmes lectures dans les fichiers et derrière un serveur', async () => {
    const server = await startSqlServer(env, dir);
    try {
      expect(await read(root)).toEqual(direct);
    } finally {
      await server.stop();
    }
  });
});
