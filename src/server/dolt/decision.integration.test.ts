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

const declaration = example.throughline_decision;
const metadata = (throughline_decision: unknown) => sqlString(JSON.stringify({ throughline_decision, autre: 'confidentiel' }));

describe.skipIf(!hasBinary('dolt'))('Demande de décision au Dernier commit (ADR 0020)', { timeout: 120_000 }, () => {
  async function atelier() {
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
    const projects = createProjectService({ roots: [root], projects: [], hiddenProjects: [] });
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
