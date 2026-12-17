import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IssueResponse, IssuesResponse, MetricsResponse, SignalsResponse } from '../../shared/api';
import { yieldToEventLoop } from '../../testing/event-loop';
import { buildServer } from '../server';
import { createDatabase, hasBinary, isolatedDoltEnv } from '../testing/dolt-fixture';
import { type SqlServer, startSqlServer } from '../testing/dolt-server';
import { scratchDir } from '../testing/scratch';
import { createDoltClient } from './client';

/**
 * Les Barrières (ADR 0010) sur de vraies bases Dolt, lues par l'API de l'app : un ticket de type `gate`, ce qu'il attend dans la colonne `await_type`, sa raison
 * sur la ligne « Reason: » de sa description, et le ticket qu'il retient, qui dépend de lui (`blocks`). La même base est lue en lisant ses fichiers, puis derrière
 * un `dolt sql-server` : les deux lectures disent la même chose. Puis la même base sans les colonnes `await_*`, celle d'un bd d'avant elles, qui reste lisible, et
 * une base dont les tickets n'ont pas de colonne `description`, dont le tableau se lit aussi.
 *
 *   ticket  type   await_type  description                                         retient       au jour 4
 *   g-1     gate   human       « Ad-hoc … t-1 » + « Reason: Relire la maquette »    t-1           ouverte
 *   g-2     gate   human       « Ad-hoc … t-2 », sans raison                        t-2           ouverte
 *   g-3     gate   gh:pr       « Ad-hoc … t-3 »                                     t-3 (en cours) ouverte
 *   g-4     gate   gh:run      « Ad-hoc … »                                         —             ouverte
 *   g-5     gate   timer       « Ad-hoc … »                                         —             ouverte
 *   g-6     gate   bead        « Ad-hoc … »                                         —             ouverte
 *   g-7     gate   human       « Ad-hoc … t-4 » + « Reason: Déjà vu »               t-4           levée au jour 3 (close_reason vide)
 *   g-8     gate   NULL        « Reason: Sans genre »                               —             ouverte
 *   t-1…t-4 task                                                                   —             t-3 en cours au jour 2 ; t-5 livré au jour 4
 *
 * Cinq tâches arrivent, une est livrée : aucune Barrière ne compte, ni parmi les Arrivées ni au Débit, et la levée de g-7 n'est pas une Livraison.
 */

const stamp = (n: number) => `2026-10-${String(n).padStart(2, '0')} 10:00:00`;
const sqlText = (text: string) => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;

/** Le schéma des tickets de bd, avec les colonnes des Barrières (`withAwait`) ou d'une version d'avant elles, et sans colonne `description` si `withDescription` est faux. */
const schema = (withAwait: boolean, withDescription = true) => `
  create table issues (
    id varchar(255) primary key, title varchar(500) not null, ${withDescription ? 'description text not null, ' : ''}design text not null,
    acceptance_criteria text not null, notes text not null, status varchar(32) not null default 'open',
    priority int not null default 2, issue_type varchar(32) not null default 'task', assignee varchar(255),
    created_at datetime not null, updated_at datetime not null, closed_at datetime, close_reason text not null
    ${withAwait ? ", await_type varchar(32), await_id varchar(255), waiters text not null default ('')" : ''});
  create table dependencies (
    id char(36) primary key, issue_id varchar(255) not null, depends_on_issue_id varchar(255) not null,
    type varchar(32) not null default 'blocks', created_at datetime not null, created_by varchar(255) not null);
  create table labels (issue_id varchar(255) not null, label varchar(255) not null, primary key (issue_id, label));
  create table comments (id char(36) primary key, issue_id varchar(255) not null, author varchar(255) not null,
    text text not null, created_at datetime not null);
  create table config (\`key\` varchar(255) primary key, value text not null);
  insert into config values ('issue_prefix', 'g');`;

const blocking = (id: string, reason?: string) => `Ad-hoc gate blocking ${id}${reason === undefined ? '' : `\n\nReason: ${reason}`}`;

/** Un ticket créé le jour 1 ; une Barrière porte ce qu'elle attend (`awaitType`, `null` pour NULL) quand la base en a la colonne. */
const create = (withAwait: boolean, id: string, type: string, description = '', awaitType?: string | null) => {
  const gate = withAwait && awaitType !== undefined;
  return `insert into issues (id, title, description, design, acceptance_criteria, notes, issue_type, created_at, updated_at, close_reason${gate ? ', await_type, await_id' : ''})
   values ('${id}', ${sqlText(type === 'gate' ? `Gate: ${awaitType ?? ''}` : `Titre ${id}`)}, ${sqlText(description)}, '', '', '', '${type}', '${stamp(1)}', '${stamp(1)}', ''${gate ? `, ${awaitType === null ? 'null' : sqlText(awaitType)}, ''` : ''})`;
};
const waitsOn = (blocked: string, gate: string) => `insert into dependencies values (uuid(), '${blocked}', '${gate}', 'blocks', '${stamp(1)}', 'tom')`;
const move = (id: string, status: string, n: number) =>
  `update issues set status = '${status}', updated_at = '${stamp(n)}', closed_at = ${status === 'closed' ? `'${stamp(n)}'` : 'null'} where id = '${id}'`;

/** Le Projet `name` dans `root`, en mode embedded : sa base dans `.beads/embeddeddolt/gdb`. Rend le dossier de la base. */
function projectDir(root: string, name: string): string {
  const beads = join(root, name, '.beads');
  mkdirSync(beads, { recursive: true });
  writeFileSync(join(beads, 'metadata.json'), JSON.stringify({ backend: 'dolt', database: 'dolt', dolt_mode: 'embedded', dolt_database: 'gdb' }));
  return join(beads, 'embeddeddolt', 'gdb');
}

/** Joue le Projet du tableau plus haut dans une base neuve, un commit par jour, en rendant la main entre deux commits (voir `yieldToEventLoop`). */
async function build(env: NodeJS.ProcessEnv, dir: string, withAwait: boolean): Promise<void> {
  const base = createDatabase(env, dir);
  await yieldToEventLoop();
  base.sql(schema(withAwait));
  const c = (id: string, type: string, description?: string, awaitType?: string | null) => create(withAwait, id, type, description, awaitType);
  const script: [number, string[]][] = [
    [
      1,
      [
        c('g-1', 'gate', blocking('t-1', 'Relire la maquette'), 'human'),
        c('g-2', 'gate', blocking('t-2'), 'human'),
        c('g-3', 'gate', blocking('t-3'), 'gh:pr'),
        c('g-4', 'gate', blocking('t-9'), 'gh:run'),
        c('g-5', 'gate', blocking('t-9'), 'timer'),
        c('g-6', 'gate', blocking('t-9'), 'bead'),
        c('g-7', 'gate', blocking('t-4', 'Déjà vu'), 'human'),
        c('g-8', 'gate', 'Reason: Sans genre', null),
        ...['t-1', 't-2', 't-3', 't-4', 't-5'].map((id) => c(id, 'task')),
        waitsOn('t-1', 'g-1'),
        waitsOn('t-2', 'g-2'),
        waitsOn('t-3', 'g-3'),
        waitsOn('t-4', 'g-7'),
      ],
    ],
    [2, [move('t-3', 'in_progress', 2), move('t-5', 'in_progress', 2)]],
    [3, [move('g-7', 'closed', 3)]],
    [4, [move('t-5', 'closed', 4)]],
  ];
  for (const [n, statements] of script) {
    await yieldToEventLoop();
    base.sql(statements.join(';\n'));
    base.commit(n, `jour ${n}`);
  }
}

interface Reading {
  issues: IssuesResponse;
  /** La fiche de chaque ticket demandé, par identifiant. */
  fiches: Record<string, IssueResponse['issue']>;
  metrics: Pick<MetricsResponse, 'tiles' | 'slices'> & { lastCfd: MetricsResponse['cfd'][number] | undefined };
  /** « Questions bloquantes », tel que la réponse des Signaux du Projet le porte. */
  humanGates: SignalsResponse['humanGates'];
}

const FICHES = ['t-1', 't-2', 't-3', 't-4', 'g-1', 'g-7'];

/**
 * Ce que l'API répond, par une application neuve (aucun cache d'une lecture à l'autre) : les tickets, la fiche de chaque ticket de `FICHES`, les métriques de la
 * semaine et les Barrières humaines ouvertes de la réponse des Signaux.
 */
async function readThroughApi(root: string, project: string): Promise<Reading> {
  const app = buildServer({ config: { roots: [root], projects: [], hiddenProjects: [] }, live: { intervalMs: 3_600_000 } });
  try {
    const get = async <T>(url: string): Promise<T> => {
      const res = await app.inject({ url });
      expect(res.statusCode, url).toBe(200);
      return res.json<T>();
    };
    const issues = await get<IssuesResponse>(`/api/projects/${project}/issues`);
    const fiches: Reading['fiches'] = {};
    for (const id of FICHES) fiches[id] = (await get<IssueResponse>(`/api/projects/${project}/issues/${id}`)).issue;
    const { tiles, slices, cfd } = await get<MetricsResponse>(`/api/metrics?project=${project}&from=2026-10-01&to=2026-10-07`);
    const { humanGates } = await get<SignalsResponse>(`/api/signals?project=${project}&timeZone=Europe%2FParis`);
    return { issues, fiches, metrics: { tiles, slices, lastCfd: cfd.at(-1) }, humanGates };
  } finally {
    await app.close();
  }
}

const gatesOf = ({ issues }: IssuesResponse) => Object.fromEntries(issues.flatMap((issue) => (issue.gate === undefined ? [] : [[issue.id, issue.gate]])));

/** Ce que les deux schémas ont en commun : qui est une Barrière, ce que retient chacune, ce que les métriques en font. */
function expectGatesApart(reading: Reading) {
  const { issues, fiches, metrics } = reading;
  const byId = new Map(issues.issues.map((issue) => [issue.id, issue]));

  // Le ticket retenu est en Blocage par sa Barrière ouverte ; celui de g-7, levée, ne l'est plus.
  expect(byId.get('t-1')?.blockedBy).toEqual(['g-1']);
  expect(byId.get('t-2')?.blockedBy).toEqual(['g-2']);
  expect(byId.get('t-3')?.blockedBy).toEqual(['g-3']);
  expect(byId.get('t-4')?.blockedBy).toEqual([]);
  // Une Barrière levée n'est ni un Abandon ni un Renoncement ; une tâche n'a jamais de `gate`.
  expect(byId.get('g-7')).toMatchObject({ type: 'gate', status: 'closed' });
  expect(byId.get('g-7')).not.toHaveProperty('abandon');
  expect(byId.get('g-7')).not.toHaveProperty('declined');
  for (const id of ['t-1', 't-2', 't-3', 't-4', 't-5']) expect(byId.get(id), id).not.toHaveProperty('gate');
  // La liste ne porte pas les descriptions : seule la raison en est tirée.
  expect(JSON.stringify(issues)).not.toContain('Ad-hoc');

  // La fiche du ticket retenu nomme sa Barrière et ce qu'elle attend ; celle de la Barrière s'ouvre par son identifiant.
  expect(fiches['t-1']?.linked['g-1']?.gate).toEqual(gatesOf(issues)['g-1']);
  expect(fiches['t-2']?.linked['g-2']?.gate).toEqual(gatesOf(issues)['g-2']);
  expect(fiches['g-1']).toMatchObject({ id: 'g-1', type: 'gate', description: blocking('t-1', 'Relire la maquette') });
  expect(fiches['g-7']).toMatchObject({ id: 'g-7', status: 'closed', closeReason: '' });

  // Cinq tâches arrivent, t-5 est livrée ; aucune des huit Barrières ne compte, et la levée de g-7 n'est pas une Livraison. Au dernier point du CFD : t-1 et t-2
  // en Backlog (en Blocage), t-4 en Prêt (sa Barrière est levée), t-3 en Bloqué (en cours, en Blocage), t-5 en Terminé ; la Répartition par type ne nomme pas les Barrières.
  expect(metrics.tiles.arrivals.total).toBe(5);
  expect(metrics.tiles.throughput.total).toBe(1);
  expect(metrics.lastCfd).toMatchObject({ backlog: 2, ready: 1, inProgress: 0, blocked: 1, done: 1 });
  expect(JSON.stringify(metrics.slices)).not.toContain('gate');
}

describe.skipIf(!hasBinary('dolt'))('Barrières : ce qu’elles attendent et leur raison, sur une vraie base Dolt', { timeout: 120_000 }, () => {
  let root: string;
  let server: SqlServer | undefined;
  let direct: Reading;
  let served: Reading;

  beforeAll(async () => {
    root = realpathSync(scratchDir('bdesk-gates-'));
    const env = isolatedDoltEnv();
    const database = projectDir(root, 'projet');
    await build(env, database, true);
    direct = await readThroughApi(root, 'projet');

    server = await startSqlServer(env, database);
    served = await readThroughApi(root, 'projet');
  }, 180_000);

  afterAll(() => server?.stop(), 60_000);

  it('dit ce qu’attend chaque Barrière, et sa raison quand la ligne « Reason: » en donne une', () => {
    expect(gatesOf(direct.issues)).toEqual({
      'g-1': { awaits: 'human', reason: 'Relire la maquette' },
      'g-2': { awaits: 'human' },
      'g-3': { awaits: 'pr' },
      'g-4': { awaits: 'run' },
      'g-5': { awaits: 'timer' },
      'g-6': { awaits: 'ticket' },
      'g-7': { awaits: 'human', reason: 'Déjà vu' },
      'g-8': { awaits: 'unknown', reason: 'Sans genre' },
    });
  });

  it('garde le Blocage du ticket retenu, et tient les Barrières hors des mesures', () => {
    expectGatesApart(direct);
  });

  it('rend sous « Questions bloquantes » les Barrières humaines ouvertes, avec ce qu’elles retiennent, et aucune autre', () => {
    expect(direct.humanGates).toEqual([
      { project: 'projet', id: 'g-1', createdAt: '2026-10-01T10:00:00.000Z', reason: 'Relire la maquette', holds: [{ id: 't-1', title: 'Titre t-1' }] },
      { project: 'projet', id: 'g-2', createdAt: '2026-10-01T10:00:00.000Z', holds: [{ id: 't-2', title: 'Titre t-2' }] },
    ]);
  });

  it('répond derrière le serveur comme sans lui', () => {
    expect(served).toEqual(direct);
  });
});

describe.skipIf(!hasBinary('dolt'))('Barrières : une base dont les tickets n’ont pas les colonnes await_*', { timeout: 120_000 }, () => {
  let root: string;
  let server: SqlServer | undefined;
  let direct: Reading;
  let served: Reading;
  let columns: unknown[];

  beforeAll(async () => {
    root = realpathSync(scratchDir('bdesk-gates-legacy-'));
    const env = isolatedDoltEnv();
    const database = projectDir(root, 'ancien');
    await build(env, database, false);
    await yieldToEventLoop();
    columns = (await createDoltClient().open(database).query('show columns from issues')).map((row) => row.Field);
    direct = await readThroughApi(root, 'ancien');

    server = await startSqlServer(env, database);
    served = await readThroughApi(root, 'ancien');
  }, 180_000);

  afterAll(() => server?.stop(), 60_000);

  it('n’a pas les colonnes : la prémisse', () => {
    expect(columns).toContain('issue_type');
    expect(columns).not.toContain('await_type');
    expect(columns).not.toContain('await_id');
  });

  it('ne rend aucune Barrière sous « Questions bloquantes » : aucune ne dit attendre l’utilisateur', () => {
    expect(direct.humanGates).toEqual([]);
  });

  it('lit chaque Barrière sans savoir ce qu’elle attend, mais avec sa raison', () => {
    expect(gatesOf(direct.issues)).toEqual({
      'g-1': { awaits: 'unknown', reason: 'Relire la maquette' },
      'g-2': { awaits: 'unknown' },
      'g-3': { awaits: 'unknown' },
      'g-4': { awaits: 'unknown' },
      'g-5': { awaits: 'unknown' },
      'g-6': { awaits: 'unknown' },
      'g-7': { awaits: 'unknown', reason: 'Déjà vu' },
      'g-8': { awaits: 'unknown', reason: 'Sans genre' },
    });
  });

  it('garde le Blocage du ticket retenu, et tient les Barrières hors des mesures', () => {
    expectGatesApart(direct);
  });

  it('répond derrière le serveur comme sans lui', () => {
    expect(served).toEqual(direct);
  });
});

/**
 * Une base dont les tickets n'ont pas de colonne `description` : rien ne dit qu'un bd l'ait toujours écrite, et la lecture des Barrières la nomme. La même jointure
 * naturelle que pour `await_type` la remplace par NULL (`GATES_SQL`) : le tableau se lit, ses Barrières disent ce qu'elles attendent, sans raison.
 */
describe.skipIf(!hasBinary('dolt'))('Barrières : une base dont les tickets n’ont pas de colonne description', { timeout: 120_000 }, () => {
  let columns: unknown[];
  let board: { status: number; body: IssuesResponse };

  beforeAll(async () => {
    const root = realpathSync(scratchDir('bdesk-gates-nodesc-'));
    const database = projectDir(root, 'sobre');
    const base = createDatabase(isolatedDoltEnv(), database);
    await yieldToEventLoop();
    base.sql(schema(true, false));
    await yieldToEventLoop();
    const insert = (id: string, type: string, awaitType: string | null) =>
      `insert into issues (id, title, design, acceptance_criteria, notes, issue_type, created_at, updated_at, close_reason, await_type, await_id)
       values ('${id}', 'Titre ${id}', '', '', '', '${type}', '${stamp(1)}', '${stamp(1)}', '', ${awaitType === null ? 'null' : sqlText(awaitType)}, '')`;
    base.sql([insert('g-1', 'gate', 'human'), insert('t-1', 'task', null), waitsOn('t-1', 'g-1')].join(';\n'));
    base.commit(1, 'jour 1');
    await yieldToEventLoop();
    columns = (await createDoltClient().open(database).query('show columns from issues')).map((row) => row.Field);

    const app = buildServer({ config: { roots: [root], projects: [], hiddenProjects: [] }, live: { intervalMs: 3_600_000 } });
    try {
      const res = await app.inject({ url: '/api/projects/sobre/issues' });
      board = { status: res.statusCode, body: res.json<IssuesResponse>() };
    } finally {
      await app.close();
    }
  }, 180_000);

  it('n’a pas la colonne : la prémisse', () => {
    expect(columns).toContain('await_type');
    expect(columns).not.toContain('description');
  });

  it('lit le tableau du Projet, et ce qu’attend sa Barrière, sans raison', () => {
    expect(board.status).toBe(200);
    expect(gatesOf(board.body)).toEqual({ 'g-1': { awaits: 'human' } });
    expect(board.body.issues.find((issue) => issue.id === 't-1')?.blockedBy).toEqual(['g-1']);
  });
});

/**
 * L'attente d'une demande qui part d'une Barrière humaine (bdesk-3e9.12), de bout en bout : t-1 dépend de la Barrière humaine g-1 dès le jour 1, passe À valider au
 * jour 3, et g-1 est levée une seconde plus tard ; t-2, la même chose avec une Barrière d'un délai (g-2). Ce qu'attend chaque Barrière vient de sa colonne
 * `await_type`, au Dernier commit.
 */
describe.skipIf(!hasBinary('dolt'))('Barrières : l’attente d’une validation part de la Barrière humaine qu’elle remplace', { timeout: 120_000 }, () => {
  let signals: SignalsResponse;

  beforeAll(async () => {
    const root = realpathSync(scratchDir('bdesk-gates-wait-'));
    const base = createDatabase(isolatedDoltEnv(), projectDir(root, 'relais'));
    await yieldToEventLoop();
    base.sql(schema(true));
    await yieldToEventLoop();
    const c = (id: string, type: string, awaitType?: string) => create(true, id, type, '', awaitType);
    const script: [string, string[]][] = [
      [stamp(1), [c('g-1', 'gate', 'human'), c('g-2', 'gate', 'timer'), c('t-1', 'task'), c('t-2', 'task'), waitsOn('t-1', 'g-1'), waitsOn('t-2', 'g-2')]],
      [stamp(2), [move('t-1', 'in_progress', 2), move('t-2', 'in_progress', 2)]],
      [stamp(3), [move('t-1', 'awaiting_human', 3), move('t-2', 'awaiting_human', 3)]],
      ['2026-10-03 10:00:01', [move('g-1', 'closed', 3), move('g-2', 'closed', 3)]],
    ];
    for (const [at, statements] of script) {
      await yieldToEventLoop();
      base.sql(statements.join(';\n'));
      base.dolt('add', '-A');
      base.dolt('commit', '--allow-empty', '-m', `relais ${at}`, '--date', `${at.replace(' ', 'T')}Z`);
    }
    await yieldToEventLoop();

    const app = buildServer({ config: { roots: [root], projects: [], hiddenProjects: [] }, live: { intervalMs: 3_600_000 } });
    try {
      const res = await app.inject({ url: '/api/signals?project=relais&timeZone=Europe%2FParis&include=decisionQueue' });
      expect(res.statusCode).toBe(200);
      signals = res.json<SignalsResponse>();
    } finally {
      await app.close();
    }
  }, 180_000);

  it('fait partir l’attente de t-1 de la pose de sa Barrière humaine, et celle de t-2 de son entrée À valider', () => {
    const byId = new Map(signals.decisionQueue?.items.map((item) => [item.ticket.id, item]));
    expect(byId.get('t-1')).toMatchObject({ since: '2026-10-01T10:00:00.000Z', gate: { id: 'g-1', askedAt: '2026-10-01T10:00:00.000Z', validationSince: '2026-10-03T10:00:00.000Z' } });
    expect(byId.get('t-2')).toMatchObject({ since: '2026-10-03T10:00:00.000Z' });
    expect(byId.get('t-2')).not.toHaveProperty('gate');
  });
});
