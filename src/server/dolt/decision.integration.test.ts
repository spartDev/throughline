import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import example from '../../../docs/adr/examples/throughline_decision.json';
import { yieldToEventLoop } from '../../testing/event-loop';
import { createMetricsService } from '../metrics/service';
import { createProjectService } from '../projects/service';
import { createDatabase, hasBinary, isolatedDoltEnv } from '../testing/dolt-fixture';
import { startSqlServer } from '../testing/dolt-server';
import { scratchDir } from '../testing/scratch';
import { sqlString } from './client';
import { COMMITS_SQL, readTicketHistories } from './history';
import { createCheckedDoltClient } from './stored-sql';

const declaration = example.throughline_decision;
const metadata = (throughline_decision: unknown) => sqlString(JSON.stringify({ throughline_decision, autre: 'confidentiel' }));

describe.skipIf(!hasBinary('dolt'))('Demande de décision au Dernier commit (ADR 0020)', { timeout: 120_000 }, () => {
  async function atelier(maxOutputBytes?: number) {
    const root = realpathSync(scratchDir('bdesk-decision-'));
    const folder = join(root, 'atelier', '.beads');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'metadata.json'), JSON.stringify({ backend: 'dolt', database: 'dolt', dolt_mode: 'embedded', dolt_database: 'tdb' }));
    const env = isolatedDoltEnv();
    const dir = join(folder, 'embeddeddolt', 'tdb');
    const base = createDatabase(env, dir);
    await yieldToEventLoop();
    // Même sous une collation insensible à la casse et aux accents, seuls les types exacts epic et gate sont exclus.
    base.sql(`
      create table issues (
        id varchar(255) primary key, title text, description text, design text, notes text, acceptance_criteria text,
        status varchar(32) collate utf8mb4_0900_ai_ci default 'awaiting_human', priority int default 2,
        issue_type varchar(32) collate utf8mb4_0900_ai_ci default 'task',
        assignee varchar(255), created_at datetime, updated_at datetime, closed_at datetime, close_reason text, await_type varchar(32));
      create table dependencies (issue_id varchar(255), depends_on_issue_id varchar(255), type varchar(32), created_at datetime, primary key(issue_id, depends_on_issue_id));
      create table labels (issue_id varchar(255), label varchar(255), primary key (issue_id, label));
      create table comments (id int primary key, issue_id varchar(255), author text, text text, created_at datetime);
      create table config (\`key\` varchar(255) primary key, value text);
      insert into config values ('issue_prefix', 'a')`);
    const projects = createProjectService({ roots: [root], projects: [], hiddenProjects: [] }, { dolt: createCheckedDoltClient({ maxOutputBytes }) });
    return { base, projects, env, dir };
  }

  it('distingue les objets des chaînes, les valeurs illisibles et la clé absente dans les deux modes de lecture', async () => {
    const { base, projects, env, dir } = await atelier();
    base.sql(`
      insert into issues (id, title, created_at, updated_at) values
        ${Array.from({ length: 7 }, (_, i) => `('a-${i}', 'Quel papier ?', '2026-10-01 09:00:00', '2026-10-01 09:00:00')`).join(', ')};
      update issues set issue_type = 'EPIC' where id = 'a-0';
      update issues set issue_type = 'GATE' where id = 'a-1';
      update issues set issue_type = null where id = 'a-2';
      update issues set issue_type = 'épic' where id = 'a-3';
      update issues set issue_type = 'epic' where id = 'a-5';
      update issues set status = 'in_progress' where id in ('a-2', 'a-4', 'a-6');
      insert into issues (id, title, issue_type, status, await_type, description, created_at, updated_at) values
        ('g', 'Attendre', 'gate', 'open', 'human', 'Reason: Accepter le nouveau tri ?', '2026-10-01 09:00:00', '2026-10-01 09:00:00');
      insert into dependencies values ('a-2', 'g', 'blocks', '2026-10-01 09:00:00'), ('a-4', 'g', 'blocks', '2026-10-01 09:00:00')`);
    base.commit(1, 'Avant les métadonnées');

    const read = async () => (await projects.issues('atelier', { withDecisions: true })).decisions;
    expect(await read()).toBeUndefined();
    await yieldToEventLoop();
    base.sql(`
      alter table issues add column metadata json;
      update issues set status = 'awaiting_human' where id in ('a-2', 'a-4');
      update issues set status = 'AWAITING_HUMAN' where id = 'a-6';
      update issues set status = 'closed' where id = 'g';
      update issues set metadata = ${metadata(declaration)} where id in ('a-0', 'a-5', 'a-6');
      update issues set metadata = ${metadata(JSON.stringify(declaration))} where id = 'a-1';
      update issues set metadata = ${metadata(null)} where id = 'a-2';
      update issues set metadata = ${metadata({ ...declaration, version: 2 })} where id = 'a-3'`);
    base.commit(2, 'Déclaration');
    base.sql('update issues set metadata = null');
    const direct = await read();
    expect(Object.fromEntries(direct!)).toEqual({
      'a-0': {
        source: 'structured', question: declaration.question, requestedAt: declaration.requestedAt, optionCount: 3,
        recommendation: { label: 'Les placer en tête', reason: declaration.recommendation.reason },
      },
      'a-1': { source: 'invalid' }, 'a-2': { source: 'invalid' }, 'a-3': { source: 'invalid' },
    });
    expect((await projects.issues('atelier')).decisions).toBeUndefined();
    const otherViews = JSON.stringify([await projects.board('atelier'), await projects.issue('atelier', 'a-0')]);
    expect(otherViews).not.toContain(declaration.question);
    expect(otherViews).not.toMatch(/essai-12|confidentiel/);
    const metrics = createMetricsService(projects);
    const response = await metrics.signals({ projects: [], decisionQueue: true, brief: true });
    expect(response.unreadable).toEqual([]);
    const items = response.decisionQueue!.items;
    expect(items).toHaveLength(5);
    expect(items.find(({ ticket }) => ticket.id === 'a-0')?.decision).toEqual(direct!.get('a-0'));
    expect(items.find(({ ticket }) => ticket.id === 'a-2')?.decision).toEqual({ source: 'invalid' });
    expect(items.find(({ ticket }) => ticket.id === 'a-4')?.decision).toEqual({
      source: 'barrier', id: 'g', question: 'Accepter le nouveau tri ?', requestedAt: '2026-10-01T10:00:00.000Z',
    });
    expect(JSON.stringify(response)).not.toMatch(/essai-12|confidentiel/);

    const server = await startSqlServer(env, dir);
    try {
      expect(await read()).toEqual(direct);
    } finally {
      await server.stop();
    }
  });

  it('écarte les demandes démesurées avant le transfert, sans perdre la File ni reprendre la raison de la Barrière', async () => {
    // Chaque objet passe seul sous le plafond du client, leur somme le dépasse. La demande valide doit être lue
    // dès le premier essai : même le palier de 65 536 octets la marquerait illisible elle aussi.
    const { base, projects, env, dir } = await atelier(512 * 1024);
    const valid = { ...declaration, missing: Array(30).fill('紙'.repeat(120) + '<'.repeat(1928)) };
    expect(Buffer.byteLength(JSON.stringify(valid))).toBeGreaterThan(65_536);
    base.sql(`
      alter table issues add column metadata json;
      insert into issues (id, title, created_at, updated_at) values
        ('a', 'A', '2026-10-01', '2026-10-01'), ('b', 'B', '2026-10-01', '2026-10-01'), ('c', 'C', '2026-10-01', '2026-10-01');
      insert into issues (id, title, issue_type, status, await_type, description, created_at, updated_at) values
        ('g', 'Attendre', 'gate', 'open', 'human', 'Reason: Quel papier ?', '2026-10-01', '2026-10-01');
      insert into dependencies values ('a', 'g', 'blocks', '2026-10-01'), ('b', 'g', 'blocks', '2026-10-01');
      update issues set metadata = json_object('throughline_decision', json_object('question', repeat('x', 450000))) where id in ('a', 'b');
      update issues set metadata = ${metadata(valid)} where id = 'c'`);
    base.commit(1, 'Demandes');
    const check = async () => {
      const response = await createMetricsService(projects).signals({ projects: [], decisionQueue: true });
      expect(response.unreadable).toEqual([]);
      expect(Object.fromEntries(response.decisionQueue!.items.map(({ ticket, decision }) => [ticket.id, decision?.source]))).toEqual({
        a: 'invalid', b: 'invalid', c: 'structured',
      });
    };
    await check();
    const server = await startSqlServer(env, dir);
    try {
      await check();
    } finally {
      await server.stop();
    }
  });

  it('garde la File si une ou plusieurs demandes sous la borne SQL dépassent le plafond du client', async () => {
    const { base, projects } = await atelier(128 * 1024);
    const small = { version: 1, question: 'Valider ce format A4 ?', requestedAt: '2026-10-01T10:00:00Z', options: [] };
    expect(Buffer.byteLength(JSON.stringify(small))).toBe(99);
    base.sql(`
      alter table issues add column metadata json;
      insert into issues (id, title, created_at, updated_at) values
        ('a', 'A', '2026-10-01', '2026-10-01'), ('b', 'B', '2026-10-01', '2026-10-01'), ('c', 'C', '2026-10-01', '2026-10-01');
      insert into issues (id, title, issue_type, status, await_type, description, created_at, updated_at) values
        ('g', 'Attendre', 'gate', 'open', 'human', 'Reason: Quel papier ?', '2026-10-01', '2026-10-01');
      insert into dependencies values ('a', 'g', 'blocks', '2026-10-01'), ('b', 'g', 'blocks', '2026-10-01'), ('c', 'g', 'blocks', '2026-10-01')`);
    base.sql(`insert into issues (id, title, created_at, updated_at, metadata) values ('d', 'D', '2026-10-01', '2026-10-01', ${metadata(small)})`);
    for (const [size, ids] of [[280_000, ['a']], [74_000, ['a', 'b']], [50_000, ['a', 'b', 'c']]] as const) {
      base.sql(`update issues set metadata = json_object('throughline_decision', json_object('question', repeat('x', ${size})))
                where id in (${ids.map(sqlString).join(', ')})`);
      base.commit(ids.length, 'Dépassement du plafond');
      const response = await createMetricsService(projects).signals({ projects: [], decisionQueue: true });
      expect(response.unreadable).toEqual([]);
      expect(Object.fromEntries(response.decisionQueue!.items.map(({ ticket, decision }) => [ticket.id, decision?.source]))).toEqual({
        a: 'invalid', b: ids.length === 1 ? 'barrier' : 'invalid', c: ids.length === 3 ? 'invalid' : 'barrier',
        d: ids.length === 3 ? 'invalid' : 'structured',
      });
    }
  });

  it('rattrape une lignée lue avant la sortie et le retour À valider, même si l’horloge recule', async () => {
    const { base, projects, dir } = await atelier();
    base.sql(`
      insert into issues (id, title, created_at, updated_at) values ('a', 'A', '2026-10-01', '2026-10-01'), ('b', 'B', '2026-10-01', '2026-10-01');
      insert into issues (id, title, issue_type, status, await_type, description, created_at, updated_at) values
        ('g', 'Attendre', 'gate', 'open', 'human', 'Reason: Quel papier ?', '2026-10-01', '2026-10-01')`);
    base.commit(1, 'Première validation');
    base.sql("insert into dependencies values ('a', 'g', 'blocks', '2026-10-02')");
    base.commit(2, 'Question sur A');
    const db = createCheckedDoltClient().open(dir);
    const earlier = await db.query(COMMITS_SQL);
    base.sql("update issues set status = 'in_progress' where id in ('a', 'b')");
    base.commit(2, 'Sortie');
    base.sql("update issues set status = 'awaiting_human' where id in ('a', 'b'); insert into dependencies values ('b', 'g', 'blocks', '2026-10-02')");
    base.commit(2, 'Retour et question sur B');

    // Rejouer le décalage entre les lectures de la lignée et des statuts, au premier essai puis aux deux.
    const questions = async (retry?: typeof earlier) => {
      let reads = 0;
      const histories = () => readTicketHistories({
        dir,
        async query(sql) {
          if (sql === COMMITS_SQL) {
            reads++;
            if (reads === 1) return earlier;
            if (retry) return retry;
          }
          return db.query(sql);
        },
      });
      const response = await createMetricsService({ ...projects, histories }).signals({ projects: [], decisionQueue: true });
      expect(response.unreadable).toEqual([]);
      expect(reads).toBe(2);
      return Object.fromEntries(response.decisionQueue!.items.map(({ ticket, decision }) => [ticket.id, decision]));
    };
    expect(await questions()).toStrictEqual({
      a: undefined, b: { source: 'barrier', id: 'g', question: 'Quel papier ?', requestedAt: '2026-10-02T10:00:00.000Z' },
    });

    const retry = await db.query(COMMITS_SQL);
    base.sql("update issues set status = 'in_progress' where id = 'b'");
    base.commit(2, 'Nouvelle sortie');
    base.sql("update issues set status = 'awaiting_human' where id = 'b'");
    base.commit(2, 'Nouveau retour');
    expect(await questions(retry)).toStrictEqual({ a: undefined, b: undefined });

    // La Barrière se rouvre entre les sorties de deux tickets et au même commit que celle de B.
    // Inverser A et Z, de part et d’autre de G dans l’ordre des identifiants.
    base.sql(`
      insert into issues (id, title, created_at, updated_at) values ('z', 'Z', '2026-10-02', '2026-10-02');
      insert into dependencies values ('z', 'g', 'blocks', '2026-10-02')`);
    base.commit(2, 'Question sur Z');
    // L’horloge revient au jour 1 pour tous les nouveaux statuts ou pour la seule Réouverture.
    for (const { day, reopen, expected, before, after } of [
      { day: 2, reopen: 2, expected: 2, before: 'a', after: 'z' },
      { day: 1, reopen: 1, expected: 2, before: 'z', after: 'a' },
      { day: 3, reopen: 3, expected: 3, before: 'z', after: 'a' },
      { day: 3, reopen: 1, expected: 3, before: 'a', after: 'z' },
    ]) {
      await yieldToEventLoop();
      const delayed = await db.query(COMMITS_SQL);
      base.sql("update issues set status = 'closed' where id = 'g'");
      base.commit(day, 'Clôture de la Barrière');
      base.sql(`update issues set status = 'in_progress' where id = ${sqlString(before)}`);
      base.commit(day, 'Sortie avant la Réouverture');
      base.sql("update issues set status = 'open' where id = 'g'; update issues set status = 'in_progress' where id = 'b'");
      base.commit(reopen, 'Réouverture et sortie de B');
      base.sql(`update issues set status = 'in_progress' where id = ${sqlString(after)}`);
      base.commit(day, 'Sortie après la Réouverture');
      base.sql("update issues set status = 'awaiting_human' where id in ('a', 'b', 'z')");
      base.commit(day, 'Retour À valider');

      const question = { source: 'barrier', id: 'g', question: 'Quel papier ?', requestedAt: `2026-10-0${expected}T10:00:00.000Z` };
      expect.soft(await questions(delayed)).toStrictEqual({ [before]: question, b: question, [after]: undefined });
    }
  });

  it('à date égale, suit les poses et retraits du lien dans l’ordre des commits de la Barrière partagée', async () => {
    const { base, projects } = await atelier();
    base.sql(`
      insert into issues (id, title, status, created_at, updated_at) values
        ('avant', 'A', 'in_progress', '2026-10-01', '2026-10-01'), ('apres', 'B', 'in_progress', '2026-10-01', '2026-10-01'),
        ('ancien', 'C', 'awaiting_human', '2026-10-01', '2026-10-01'), ('nouveau', 'D', 'awaiting_human', '2026-10-01', '2026-10-01');
      insert into issues (id, title, issue_type, status, await_type, description, created_at, updated_at) values
        ('g', 'Attendre', 'gate', 'open', 'human', 'Reason: Quel papier ?', '2026-10-01', '2026-10-01');
      insert into dependencies values ('avant', 'g', 'blocks', '2026-10-01'), ('apres', 'g', 'blocks', '2026-10-01')`);
    base.commit(1, 'Question partagée');
    await yieldToEventLoop();
    base.sql("delete from dependencies where issue_id = 'avant'; insert into dependencies values ('ancien', 'g', 'blocks', '2026-10-02')");
    base.commit(2, 'Retrait avant la clôture, pose avant la sortie');
    base.sql("update issues set status = 'in_progress' where id in ('ancien', 'nouveau')");
    base.commit(2, 'Sortie d’À valider');
    base.sql("insert into dependencies values ('nouveau', 'g', 'blocks', '2026-10-02')");
    base.commit(2, 'Pose après la sortie');
    base.sql("update issues set status = case when id = 'g' then 'closed' else 'awaiting_human' end");
    base.commit(2, 'Clôture et relais');
    base.sql("delete from dependencies where issue_id = 'apres'");
    base.commit(2, 'Retrait après la clôture');

    const response = await createMetricsService(projects).signals({ projects: [], decisionQueue: true });
    expect(response.unreadable).toEqual([]);
    const items = response.decisionQueue!.items;
    expect(Object.fromEntries(items.map(({ ticket, decision }) => [ticket.id, decision?.source === 'barrier' ? decision.requestedAt : undefined]))).toStrictEqual({
      avant: undefined, apres: '2026-10-01T10:00:00.000Z', ancien: undefined, nouveau: '2026-10-02T10:00:00.000Z',
    });
  });
});
