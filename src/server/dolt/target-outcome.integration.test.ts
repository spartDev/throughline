import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IssueResponse, IssuesResponse, MetricsResponse } from '../../shared/api';
import { yieldToEventLoop } from '../../testing/event-loop';
import { buildServer } from '../server';
import { buildLegacyDatabase, createDatabase, hasBinary, isolatedDoltEnv } from '../testing/dolt-fixture';
import { type SqlServer, startSqlServer } from '../testing/dolt-server';
import { scratchDir } from '../testing/scratch';
import { createDoltClient } from './client';

/**
 * L'Outcome visé des Epics (bdesk-3e9.9, ADR 0009) sur de vraies bases Dolt, lu par l'API de l'app : la clé `outcome` de la colonne JSON `metadata` des tickets, telle
 * que bd la pose (`metadata json default (json_object())`), au Dernier commit. La même base est lue en lisant ses fichiers, où `dolt sql -r json` rend le JSON en
 * objet, puis derrière un `dolt sql-server`, où il le rend en texte : les deux lectures disent la même chose. Puis une base d'un bd d'avant la colonne, qui reste lisible.
 *
 *   Epic   métadonnées                                   Enfants                                  démarrée   Outcome visé
 *   o-1    {"outcome": "  Réduire … de 3 s à 1 s\n"}      c-1, en cours au jour 2                  oui        « Réduire … de 3 s à 1 s »
 *   o-2    {} (le défaut de la colonne)                  c-2, en cours au jour 2                  oui        —
 *   o-3    {"outcome": "   "}                             c-3, en cours au jour 2                  oui        — (fait de blancs)
 *   o-4    {"outcome": "Doubler le trafic"}              n-1, Epic imbriquée                      oui        « Doubler le trafic »
 *   n-1    {"outcome": ""}                                c-4, en cours au jour 3                  oui        — (vide)
 *   o-5    {"outcome": "Pas encore démarrée"}            c-5, jamais démarré                      non        « Pas encore démarrée »
 *   o-6    {"outcome": 42}                                —                                        non        — (pas un texte)
 *   o-7    {"outcome": "Fermée"}, fermée au jour 4      c-6, en cours au jour 2, fermé au jour 3  oui        « Fermée »
 *   o-8    NULL                                           —                                        non        —
 *   o-9    {"autre": "Réduire"}                           —                                        non        —
 *   t-1    {"outcome": "Pas une Epic"}, une tâche        —                                        —          — (pas une Epic)
 *
 * Six Epics démarrées, dont trois ont un Outcome visé : la moitié.
 */

const stamp = (n: number) => `2026-10-${String(n).padStart(2, '0')} 10:00:00`;
const sqlText = (text: string) => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;

/** Le schéma des tickets de bd, colonne des métadonnées comprise (`withMetadata`) ou d'une version d'avant elle. */
const SCHEMA = `
  create table issues (
    id varchar(255) primary key, title varchar(500) not null, description text not null, design text not null,
    acceptance_criteria text not null, notes text not null, status varchar(32) not null default 'open',
    priority int not null default 2, issue_type varchar(32) not null default 'task', assignee varchar(255),
    created_at datetime not null, updated_at datetime not null, closed_at datetime, close_reason text not null,
    metadata json default (json_object()));
  create table dependencies (
    id char(36) primary key, issue_id varchar(255) not null, depends_on_issue_id varchar(255) not null,
    type varchar(32) not null default 'blocks', created_at datetime not null, created_by varchar(255) not null);
  create table labels (issue_id varchar(255) not null, label varchar(255) not null, primary key (issue_id, label));
  create table comments (id char(36) primary key, issue_id varchar(255) not null, author varchar(255) not null,
    text text not null, created_at datetime not null);
  create table config (\`key\` varchar(255) primary key, value text not null);
  insert into config values ('issue_prefix', 'o');`;

/** Un ticket créé le jour 1 ; `metadata` : le texte JSON de ses métadonnées, `null` pour NULL, absent pour le défaut de la colonne. */
const create = (id: string, type: string, metadata?: string | null) =>
  `insert into issues (id, title, description, design, acceptance_criteria, notes, issue_type, created_at, updated_at, close_reason${metadata === undefined ? '' : ', metadata'})
   values ('${id}', 'Titre ${id}', '', '', '', '', '${type}', '${stamp(1)}', '${stamp(1)}', ''${metadata === undefined ? '' : `, ${metadata === null ? 'null' : sqlText(metadata)}`})`;
const childOf = (child: string, parent: string) =>
  `insert into dependencies values (uuid(), '${child}', '${parent}', 'parent-child', '${stamp(1)}', 'tom')`;
const move = (id: string, status: string, n: number) =>
  `update issues set status = '${status}', updated_at = '${stamp(n)}', closed_at = ${status === 'closed' ? `'${stamp(n)}'` : 'null'} where id = '${id}'`;

/** Le Projet `name` dans `root`, en mode embedded : sa base dans `.beads/embeddeddolt/tdb`. Rend le dossier de la base. */
function projectDir(root: string, name: string): string {
  const beads = join(root, name, '.beads');
  mkdirSync(beads, { recursive: true });
  writeFileSync(join(beads, 'metadata.json'), JSON.stringify({ backend: 'dolt', database: 'dolt', dolt_mode: 'embedded', dolt_database: 'tdb' }));
  return join(beads, 'embeddeddolt', 'tdb');
}

/** Joue `script` (un commit par jour, à 10 h UTC) dans une base neuve, en rendant la main entre deux commits (voir `yieldToEventLoop`). */
async function build(env: NodeJS.ProcessEnv, dir: string, script: [n: number, statements: string[]][]): Promise<void> {
  const base = createDatabase(env, dir);
  await yieldToEventLoop();
  base.sql(SCHEMA);
  for (const [n, statements] of script) {
    await yieldToEventLoop();
    base.sql(statements.join(';\n'));
    base.commit(n, `jour ${n}`);
  }
}

interface Reading {
  issues: IssuesResponse;
  epic: IssueResponse;
  task: IssueResponse;
  metrics: MetricsResponse['decisions']['targetOutcomes'];
}

/** Ce que l'API répond, par une application neuve (aucun cache d'une lecture à l'autre) : les tickets, deux fiches et la part des Epics démarrées. */
async function readThroughApi(root: string, project: string, ids: { epic: string; task: string }): Promise<Reading> {
  const app = buildServer({ config: { roots: [root], projects: [], hiddenProjects: [] }, live: { intervalMs: 3_600_000 } });
  try {
    const get = async <T>(url: string): Promise<T> => {
      const res = await app.inject({ url });
      expect(res.statusCode, url).toBe(200);
      return res.json<T>();
    };
    return {
      issues: await get<IssuesResponse>(`/api/projects/${project}/issues`),
      epic: await get<IssueResponse>(`/api/projects/${project}/issues/${ids.epic}`),
      task: await get<IssueResponse>(`/api/projects/${project}/issues/${ids.task}`),
      metrics: (await get<MetricsResponse>(`/api/metrics?project=${project}&from=2026-10-01&to=2026-10-07`)).decisions.targetOutcomes,
    };
  } finally {
    await app.close();
  }
}

const outcomesOf = ({ issues }: IssuesResponse) => Object.fromEntries(issues.flatMap((issue) => (issue.targetOutcome === undefined ? [] : [[issue.id, issue.targetOutcome]])));

describe.skipIf(!hasBinary('dolt'))('Outcome visé : la clé outcome des métadonnées des Epics, sur une vraie base Dolt', { timeout: 120_000 }, () => {
  let root: string;
  let database: string;
  let env: NodeJS.ProcessEnv;
  let server: SqlServer | undefined;
  let direct: Reading;
  let served: Reading;
  let rawDirect: unknown;
  let rawServed: unknown;
  const client = createDoltClient();
  const rawMetadata = async () => (await client.open(database).query("select metadata from issues where id = 'o-1'"))[0]?.metadata;

  beforeAll(async () => {
    root = realpathSync(scratchDir('bdesk-target-outcome-'));
    env = isolatedDoltEnv();
    database = projectDir(root, 'projet');
    await build(env, database, [
      [
        1,
        [
          create('o-1', 'epic', '{"outcome": "  Réduire le temps de chargement de la page d’accueil de 3 s à 1 s\\n"}'),
          create('o-2', 'epic'),
          create('o-3', 'epic', '{"outcome": "   "}'),
          create('o-4', 'epic', '{"outcome": "Doubler le trafic"}'),
          create('n-1', 'epic', '{"outcome": ""}'),
          create('o-5', 'epic', '{"outcome": "Pas encore démarrée"}'),
          create('o-6', 'epic', '{"outcome": 42}'),
          create('o-7', 'epic', '{"outcome": "Fermée"}'),
          create('o-8', 'epic', null),
          create('o-9', 'epic', '{"autre": "Réduire"}'),
          create('t-1', 'task', '{"outcome": "Pas une Epic"}'),
          ...['c-1', 'c-2', 'c-3', 'c-4', 'c-5', 'c-6'].map((id) => create(id, 'task')),
          childOf('c-1', 'o-1'),
          childOf('c-2', 'o-2'),
          childOf('c-3', 'o-3'),
          childOf('n-1', 'o-4'),
          childOf('c-4', 'n-1'),
          childOf('c-5', 'o-5'),
          childOf('c-6', 'o-7'),
        ],
      ],
      [2, [move('c-1', 'in_progress', 2), move('c-2', 'in_progress', 2), move('c-3', 'in_progress', 2), move('c-6', 'in_progress', 2)]],
      [3, [move('c-4', 'in_progress', 3), move('c-6', 'closed', 3)]],
      [4, [move('o-7', 'closed', 4)]],
    ]);
    direct = await readThroughApi(root, 'projet', { epic: 'o-1', task: 't-1' });
    rawDirect = await rawMetadata();

    server = await startSqlServer(env, database);
    rawServed = await rawMetadata();
    served = await readThroughApi(root, 'projet', { epic: 'o-1', task: 't-1' });
  }, 180_000);

  afterAll(() => server?.stop(), 60_000);

  it('reçoit le JSON en objet en lisant les fichiers, en texte derrière le serveur : la prémisse des deux lectures', () => {
    expect(rawDirect).toEqual({ outcome: '  Réduire le temps de chargement de la page d’accueil de 3 s à 1 s\n' });
    expect(typeof rawServed).toBe('string');
    expect(JSON.parse(rawServed as string)).toEqual(rawDirect);
  });

  it('donne aux Epics qui en ont un leur Outcome visé, sans les blancs qui l’entourent ; rien aux autres, ni à ce qui n’est pas une Epic', () => {
    expect(outcomesOf(direct.issues)).toEqual({
      'o-1': 'Réduire le temps de chargement de la page d’accueil de 3 s à 1 s',
      'o-4': 'Doubler le trafic',
      'o-5': 'Pas encore démarrée',
      'o-7': 'Fermée',
    });
  });

  it('le donne à la fiche de l’Epic, pas à celle d’un ticket qui n’en est pas une', () => {
    expect(direct.epic.issue.targetOutcome).toBe('Réduire le temps de chargement de la page d’accueil de 3 s à 1 s');
    expect(direct.task.issue).not.toHaveProperty('targetOutcome');
  });

  it('compte la part des Epics démarrées qui en ont un : celles dont un Enfant, à quelque niveau que ce soit, a été démarré', () => {
    expect(direct.metrics).toEqual({ startedEpics: 6, withTargetOutcome: 3, share: 0.5 });
  });

  it('répond derrière le serveur comme sans lui : tickets, fiches et part des Epics', () => {
    expect(served).toEqual(direct);
  });
});

/** Une base d'un bd d'avant la colonne des métadonnées (`buildLegacyDatabase`) : l'Epic t-3 n'a pas d'Outcome visé, et le Projet reste lisible. */
describe.skipIf(!hasBinary('dolt'))('Outcome visé : une base dont les tickets n’ont pas de colonne de métadonnées', { timeout: 120_000 }, () => {
  let root: string;
  let reading: Reading;
  let columns: unknown[];

  beforeAll(async () => {
    root = realpathSync(scratchDir('bdesk-target-outcome-legacy-'));
    const database = projectDir(root, 'ancien');
    await yieldToEventLoop();
    buildLegacyDatabase(isolatedDoltEnv(), database);
    await yieldToEventLoop();
    columns = (await createDoltClient().open(database).query('show columns from issues')).map((row) => row.Field);
    reading = await readThroughApi(root, 'ancien', { epic: 't-3', task: 't-1' });
  }, 120_000);

  it('n’a pas la colonne : la prémisse', () => {
    expect(columns).toContain('issue_type');
    expect(columns).not.toContain('metadata');
  });

  it('lit les tickets et la fiche de l’Epic sans Outcome visé, et compte l’Epic démarrée parmi celles qui n’en ont pas', () => {
    expect(reading.issues.issues.map((issue) => issue.id)).toEqual(['t-1', 't-2', 't-3', 't-4']);
    expect(outcomesOf(reading.issues)).toEqual({});
    expect(reading.epic.issue).toMatchObject({ id: 't-3', type: 'epic' });
    expect(reading.epic.issue).not.toHaveProperty('targetOutcome');
    // t-2, Enfant de t-3, est en cours au jour 6 : t-3 est démarrée.
    expect(reading.metrics).toEqual({ startedEpics: 1, withTargetOutcome: 0, share: 0 });
  });
});
