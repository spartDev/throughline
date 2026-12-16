import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { reviewWeek, weeklyLearning, type ProjectLearning } from '../../domain/weekly';
import type { IssuesResponse, LearningResponse, ProjectOutcomesResponse } from '../../shared/api';
import { projectOrigin } from '../../shared/project-origin';
import { yieldToEventLoop } from '../../testing/event-loop';
import { buildServer } from '../server';
import { createDatabase, day, hasBinary, isolatedDoltEnv } from '../testing/dolt-fixture';
import { startSqlServer } from '../testing/dolt-server';
import { scratchDir } from '../testing/scratch';
import { sqlString } from './client';
import { readLearning, readProjectLearning, readProjectOutcomes } from './learning';
import { createCheckedDoltClient } from './stored-sql';

const effectiveAt = '2026-10-02T10:00:00Z';
const proof = { id: 'p', observation: 'Des « A »\nà relire', sourceKind: 'user_observation', reference: 'fiche 19', availableAt: '2026-10-01T09:00:00Z' };
const decision = { id: 'd', choice: 'adjust', reason: 'Des coquilles subsistent.', planBefore: 'Imprimer', planAfter: 'Relire', evidenceIds: ['p'], decisiveEvidenceId: 'p', decidedAt: '2026-10-01T14:00:00Z' };
function episode(id: string, reference: string, kind = 'delivered_ticket', date = effectiveAt) {
  const change = { id: 'c', kind, basis: 'history', effectiveAt: date, reference, arbitrationId: 'd' };
  return { id, evidence: [proof], arbitrations: [decision], changes: [change], champInconnu: 'secret' };
}
const followUp = { question: 'Moins de coquilles ?', observedAt: day(5), observation: 'Aucune erreur.', reference: 'fiche 20', verdict: 'achieved' };
// Application annoncée le 1er au soir, relevé le lendemain matin avant la clôture de 10 h.
function earlyCheck(reference: string, kind = 'delivered_ticket') {
  return {
    ...episode('avant-' + reference, reference, kind, '2026-10-01T18:00:00Z'),
    followUp: { ...followUp, observedAt: '2026-10-02T09:00:00Z' },
  };
}
const delivery = { id: 'saisie', arbitrationId: 'd', kind: 'delivered_ticket', basis: 'history', reference: 'f-1', effectiveAt };
const learning = {
  version: 1,
  episodes: [
    episode('livré', 'f-1'), episode('renoncé', 'f-2', 'declined_ticket'), episode('tardif', 'f-3', 'declined_ticket'),
    earlyCheck('f-3', 'declined_ticket'),
    episode('doublon', 'f-4'), episode('remplacé', 'f-5'), episode('rouvert', 'f-6'), episode('supprimé', 'f-7'),
    episode('barrière', 'f-8'), episode('introuvable', 'x-1'), episode('autreDate', 'f-1', 'delivered_ticket', '2026-10-02T10:00:00.001Z'),
    episode('néFermé', 'f-9'), episode('autreCause', 'f-1', 'declined_ticket'),
    { ...episode('bilan', 'f-13'), followUp: { ...followUp, observedAt: '2026-10-02T18:00:00Z' } },
    { ...episode('ordre', 'f-13'), changes: [
      { ...delivery, id: 'impression', reference: 'f-13', effectiveAt: day(3) }, { ...delivery, effectiveAt: day(4) },
    ] },
    { ...episode('ensemble', 'f-1'), changes: [delivery, { ...delivery, id: 'papier', reference: 'f-2', kind: 'declined_ticket' }], followUp },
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
    insert into issues (id, title, created_at, updated_at) values ('f-13','Imprimer','2026-10-01 09:00:00','2026-10-01 09:00:00');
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
    update issues set status = 'closed' where id = 'f-13';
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
    const weekly = await app.inject({ url: '/api/projects/atelier/learning' });
    expect(weekly.statusCode, weekly.body).toBe(200);
    const outcomes = await app.inject({ url: '/api/projects/atelier/outcomes' });
    expect(outcomes.statusCode, outcomes.body).toBe(200);
    return { outcomes: outcomes.json<ProjectOutcomesResponse>(), projectLearning: weekly.json<ProjectLearning>(), board: board.json<IssuesResponse>(), record: await get('f-0'), string: await get('f-10'), unknown: await get('f-11'), absent: await get('f-12') };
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

  it('ne confirme que les vraies Transitions sur le bon ticket, à la bonne date et avec le label dès la clôture', () => {
    expect(direct.record?.episodes.map((row) => row.steps[0]?.state)).toEqual([
      'verified', 'verified', ...Array(11).fill('unverified'), 'unverified', 'uncertain', 'uncertain',
    ]);
    expect(direct.record?.episodes[1]?.steps[0]).toMatchObject({ adaptationMs: 25 * 3_600_000 });
    expect(direct.record?.episodes[0]?.evidence[0]?.observation).toBe(proof.observation);
    expect(direct.record?.firstRecordedAt).toBe('2026-10-04T10:00:00.000Z');
  });

  it('confronte les dates du bilan et du premier changement à toutes les clôtures de la lignée', () => {
    const byId = new Map(direct.record?.episodes.map((item) => [item.id, item]));
    // Livraison déclarée le 2 au matin, relevé le 2 au soir, livraison réelle le 3.
    expect(byId.get('bilan')?.followUp).toEqual({ state: 'invalid', question: followUp.question });
    // La Livraison dite du 4 a eu lieu le 2, avant celle du 3.
    const step = byId.get('ordre')?.steps[0];
    expect(step?.changes.map((change) => change.status)).toEqual(['verified', 'unverified']);
    expect(step).not.toHaveProperty('adaptationMs');
    expect(byId.get('ensemble')?.followUp).toMatchObject({ state: 'observed', verdict: 'achieved' });
  });

  it('le label posé le 3 ne rend pas valable un bilan antérieur à la clôture du 2', () => {
    const entry = direct.record?.episodes.find((item) => item.id === 'avant-f-3');
    expect(entry?.steps[0]).not.toHaveProperty('adaptationMs');
    expect(entry?.followUp).toEqual({ state: 'invalid', question: followUp.question });
  });

  it('distingue une chaîne JSON et une version inconnue d’une absence', () => {
    expect(direct.string).toEqual({ episodes: [], invalid: true });
    expect(direct.unknown).toEqual(direct.string);
    expect(direct.absent).toBeNull();
  });

  it('ne rend que les cibles des Epics au même commit que les épisodes, sans le détail des preuves', () => {
    const { rows } = direct.outcomes;
    expect(rows.map((row) => [row.id, row.assessment.state])).toEqual([['f-0', 'pending'], ['f-10', 'partial'], ['f-11', 'partial']]);
    expect(rows[0]).toMatchObject({ title: 'Nouvelle fiche', targetOutcome: 'Réduire le délai', unmatched: { different: 0, unspecified: 1 } });
    expect(JSON.stringify(rows)).not.toContain('fiche 19');
    expect(direct.record?.outcome).toEqual(expect.objectContaining({ assessment: rows[0]!.assessment, unmatched: rows[0]!.unmatched }));
  });

  it('ne confond pas une cause de clôture illisible après migration avec une Livraison', async () => {
    const path = scratchDir('bdesk-learning-migration-');
    const base = createDatabase(env, path);
    const db = createCheckedDoltClient().open(path);
    const read = () => readLearning(db, 'e', Date.parse(day(8)));
    base.sql(`
      create table issues (id varchar(255) primary key, status varchar(32), issue_type varchar(32), title text);
      create table comments (id int primary key);
      create table config (k varchar(255) primary key);
      create table labels (issue_id varchar(255), label varchar(64), primary key(issue_id, label));
      create table dependencies (issue_id varchar(255), depends_on_id varchar(255), type varchar(32), primary key(issue_id, depends_on_id));
      insert into issues (id, status, issue_type) values ('e','open','epic'), ('a','open','task'), ('b','open','task'), ('c','open','task'), ('d','open','task');`);
    base.commit(1, 'création');
    await yieldToEventLoop();
    base.sql(`
      update issues set status = 'closed' where id in ('a','b','c');
      insert into labels values ('a','declined');
      insert into dependencies values ('b','c','duplicates');`);
    base.commit(2, 'Renoncement, Abandon et Livraison');
    await yieldToEventLoop();
    expect(await readProjectLearning(db)).toEqual({ epicCount: 1, epics: [], traces: [] });
    expect((await readProjectOutcomes(db)).rows).toEqual([]);
    const episodes = [
      { ...episode('a', 'a'), followUp }, episode('b', 'b'), episode('c', 'c'), episode('d', 'd', 'delivered_ticket', day(3)),
      earlyCheck('a'), earlyCheck('b'), earlyCheck('c'),
    ];
    base.sql(`
      alter table issues add column metadata json;
      alter table labels modify column label varchar(255);
      alter table dependencies modify column type varchar(64);
      delete from labels;
      delete from dependencies;
      update issues set status = 'closed' where id = 'd';
      update issues set metadata = ${metadata({ version: 1, episodes })} where id = 'e';`);
    base.commit(3, 'anciennes causes illisibles');
    const known = await read();
    expect(known?.episodes.slice(0, 4).map((item) => item.steps[0]?.state)).toEqual(['unverified', 'unverified', 'verified', 'verified']);
    base.sql(`
      alter table labels modify column issue_id varchar(256);
      alter table dependencies modify column issue_id varchar(256);`);
    base.commit(4, 'anciens identifiants illisibles');
    const unknown = await read();
    expect(unknown?.episodes.slice(0, 4).map((item) => item.steps[0]?.state)).toEqual(['unverified', 'unverified', 'unverified', 'verified']);
    // Ni la migration du label et du type de lien, ni celle des identifiants n’effacent la date de clôture.
    for (const result of [known, unknown]) {
      expect(result?.episodes[0]?.followUp).toMatchObject({ state: 'observed', verdict: 'achieved' });
      expect(result?.episodes.slice(4).map((item) => item.followUp?.state)).toEqual(['invalid', 'invalid', 'invalid']);
    }
    expect(unknown?.firstRecordedAt).toBe('2026-10-03T10:00:00.000Z');
  });

  it('réserve la lecture au type exact epic, même si la base ignore la casse et les accents', async () => {
    const path = scratchDir('bdesk-learning-type-');
    const base = createDatabase(env, path);
    base.sql(`
      create table issues (id varchar(255) primary key, issue_type varchar(32) collate utf8mb4_0900_ai_ci, metadata json);
      create table comments (id int primary key);
      create table config (k varchar(255) primary key);
      create table labels (issue_id varchar(255), label varchar(64), primary key(issue_id, label));
      create table dependencies (issue_id varchar(255), depends_on_id varchar(255), type varchar(32), primary key(issue_id, depends_on_id));
      insert into issues values ('a','EPIC', null), ('b','épic', null), ('c','epic', null);`);
    base.commit(1, 'types voisins');
    const db = createCheckedDoltClient().open(path);
    for (const id of ['a', 'b']) expect(await readLearning(db, id)).toBeUndefined();
    expect(await readLearning(db, 'c')).toBeNull();
  });

  it('date le suivi depuis la dernière clôture de l’Epic et garde les cibles sans apprentissage', async () => {
    const path = scratchDir('bdesk-outcomes-');
    const base = createDatabase(env, path);
    const db = createCheckedDoltClient().open(path);
    const at = Date.parse(day(8));
    const trial = { ...episode('essai', 'lot'), targetAtStart: 'Réduire le délai', followUp };
    base.sql(`
      create table issues (id varchar(255) primary key, title text, issue_type varchar(32), status varchar(32), closed_at datetime, metadata json);
      create table comments (id int primary key);
      create table config (k varchar(255) primary key);
      create table labels (issue_id varchar(255), label varchar(64), primary key(issue_id, label));
      create table dependencies (issue_id varchar(255), type varchar(32), primary key(issue_id, type));
      insert into issues values
        ('lot', '', 'task', 'open', null, null),
        ('e', 'Une Epic', 'epic', 'open', null, ${metadata({ version: 1, episodes: [trial] })}),
        ('sans', '', 'epic', 'closed', null, '{"outcome":"Sans épisode"}'),
        ('blanc', '', 'epic', 'open', null, '{"outcome":"   "}'),
        ('invalide', '', 'epic', 'closed', null, '{"outcome":42}');`);
    base.commit(1, 'création');
    await yieldToEventLoop();
    base.sql("update issues set status = 'closed', closed_at = '2026-10-08 10:00:00' where id in ('lot', 'e')");
    base.commit(2, 'première clôture');
    base.sql("update issues set status = 'open' where id = 'e'");
    base.commit(3, 'réouverture');
    await yieldToEventLoop();
    expect((await readProjectOutcomes(db, at)).rows[0]).toMatchObject({ closed: false, assessment: { state: 'observed' } });
    base.sql("update issues set status = 'closed' where id = 'e'");
    base.commit(4, 'nouvelle clôture');
    base.sql("update issues set metadata = null, status = 'open'");
    const { rows } = await readProjectOutcomes(db, at);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ id: 'sans', closed: true, assessment: { state: 'pending' } });
    const detail = await readLearning(db, 'e', at);
    expect(rows[0]).toEqual({ ...detail?.outcome, id: 'e', title: 'Une Epic' });
    expect(rows[0]?.assessment).toMatchObject({
      state: 'observed', episodeId: 'essai', verdict: 'achieved', timing: { order: 'after', closedAt: Date.parse(day(4)), delayMs: 86_400_000 },
    });
  });

  it('ne confronte le bilan qu’aux références admissibles de son Epic, même pendant une migration locale', async () => {
    const path = scratchDir('bdesk-outcomes-history-');
    const base = createDatabase(env, path);
    const db = createCheckedDoltClient().open(path);
    const at = Date.parse(day(8));
    const check = (reference: string) => metadata({
      version: 1, episodes: [{ ...episode('essai', reference), targetAtStart: 'Réduire le délai', followUp: { ...followUp, observedAt: day(3) } }],
    });
    base.sql(`
      create table issues (id varchar(255) primary key, title text, issue_type varchar(32), status varchar(32), metadata json);
      create table comments (id int primary key);
      create table config (k varchar(255) primary key);
      create table labels (issue_id varchar(255), label varchar(64), primary key(issue_id, label));
      create table dependencies (issue_id varchar(255), type varchar(32), primary key(issue_id, type));
      insert into issues values
        ('e', '', 'epic', 'open', ${check('voisine:2')}),
        ('voisine:2', '', 'epic', 'open', ${check('lot')}),
        ('lot', '', 'task', 'open', null);`);
    base.commit(1, 'création');
    await yieldToEventLoop();
    base.sql("update issues set status = 'closed'");
    base.commit(4, 'clôtures postérieures au bilan');
    const read = async () => ({ report: await readProjectOutcomes(db, at), detail: await readLearning(db, 'voisine:2', at) });
    const before = await read();
    expect(before.report.rows.map((row) => row.assessment.state)).toEqual(['observed', 'invalid']);
    expect(before.detail?.outcome?.assessment.state).toBe('invalid');
    expect(before.report.rows[0]?.assessment).toEqual((await readLearning(db, 'e', at))?.outcome?.assessment);
    for (const change of ['modify column status varchar(64)', 'drop column metadata']) {
      base.sql('alter table issues ' + change);
      expect(await read()).toEqual(before);
    }
  });

  it('le bilan lit toutes les Epics au même commit, sans le working set ni les clés voisines', () => {
    const data = direct.projectLearning;
    expect(data.epicCount).toBe(4);
    expect(data.epics.map(({ id, input }) => [id, input.invalid])).toEqual([['f-0', false], ['f-10', true], ['f-11', true]]);
    expect(data.epics[0]?.title).toBe('Nouvelle fiche');
    const report = weeklyLearning(data, reviewWeek('2026-09-28', Date.parse(day(9)), 'Europe/Paris'));
    expect(report.quality.invalid).toBe(2);
    expect(report.facts.find((item) => item.id === 'renoncé')).toMatchObject({ category: 'verified', steps: [{ adaptationMs: 25 * 3_600_000 }] });
    expect(report.facts.find((item) => item.id === 'rouvert')?.category).toBe('unverified');
    expect(JSON.stringify(data)).not.toContain('secret');
    expect(JSON.stringify(data)).not.toContain('Réduire le délai');
  });

  it('après le scan, garde l’origine à chaque commit sauf si le préfixe de la base change ou disparaît', async () => {
    const folder = realpathSync(scratchDir('bdesk-prefix-'));
    const path = join(folder, 'dunes');
    const beads = join(path, '.beads');
    mkdirSync(beads, { recursive: true });
    writeFileSync(join(beads, 'metadata.json'), JSON.stringify({ backend: 'dolt', dolt_mode: 'embedded', dolt_database: 'essai' }));
    const base = createDatabase(env, join(beads, 'embeddeddolt', 'essai'));
    base.sql(`
      create table issues (id varchar(255) primary key, title text, issue_type varchar(32), metadata json);
      create table labels (id int primary key);
      create table dependencies (id int primary key);
      create table comments (id int primary key);
      create table config (\`key\` varchar(255) primary key, value text);
      insert into config values ('issue_prefix', 'd')`);
    base.commit(1, 'Création');
    const app = buildServer({ config: { roots: [folder], projects: [], hiddenProjects: [] } });
    const read = async () => {
      const response = await app.inject({ url: '/api/projects/dunes/learning' });
      expect(response.statusCode, response.body).toBe(200);
      return response.json();
    };
    try {
      const origin = projectOrigin({ path, prefix: 'd' });
      const empty = { epics: [], epicCount: 0, traces: [], projectOrigin: origin };
      expect(await read()).toEqual(empty);
      base.sql("insert into issues values ('d-1', 'Peindre', 'task', null)");
      base.commit(2, 'Toujours sans Epic');
      expect(await read()).toEqual(empty);
      base.sql(`insert into issues values ('d-2', 'Digue', 'epic', ${metadata({ version: 1, episodes: [] })})`);
      base.commit(3, 'Une Epic');
      expect(await read()).toMatchObject({ epicCount: 1, epics: [{ id: 'd-2' }], projectOrigin: origin });
      base.sql("update config set value = 'p'; update issues set id = 'p-2' where issue_type = 'epic'");
      base.commit(4, 'Le préfixe a changé');
      const renamed = await read();
      expect(renamed).toMatchObject({ epicCount: 1, epics: [{ id: 'p-2' }] });
      expect(renamed).not.toHaveProperty('projectOrigin');
      base.sql('delete from config');
      base.commit(5, 'Préfixe absent');
      expect(await read()).toEqual(renamed);
      base.sql('drop table config; create table config (k varchar(255) primary key)');
      base.commit(6, 'Ancien schéma');
      expect(await read()).toEqual(renamed);
    } finally {
      await app.close();
    }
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
