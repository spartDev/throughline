import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { yieldToEventLoop } from '../../testing/event-loop';
import type { DoltClient, QueryOptions } from '../dolt/client';
import { COMMITS_SQL, readTicketHistories } from '../dolt/history';
import { createCheckedDoltClient } from '../dolt/stored-sql';
import { createMetricsService } from '../metrics/service';
import { buildServer } from '../server';
import { createDatabase, hasBinary, isolatedDoltEnv, type Scratch } from '../testing/dolt-fixture';
import { scratchDir } from '../testing/scratch';
import { createHistoryCache } from './history-cache';
import { createProjectService, type ProjectService } from './service';

/**
 * Le cache de l'historique sur une vraie base Dolt (ADR 0022) : ce qu'un second lancement de l'app ne relit plus, ce qu'il rend alors, et ce qu'un
 * commit de plus fait relire. Chaque « lancement » est un service de Projets, un service de métriques et un serveur neufs, sans rien en mémoire, sur
 * le même dossier de cache : ce qui les relie est le fichier, rien d'autre.
 */

/** Lundi 12 octobre 2026, 12:00 UTC : les commits de la base d'essai vont du 1er au 9 octobre, à 10:00 UTC. */
const NOW = new Date('2026-10-12T12:00:00Z');

const SCHEMA = `
  create table issues (
    id varchar(255) primary key, title varchar(500) not null, description text not null, design text not null,
    acceptance_criteria text not null, notes text not null, status varchar(32) not null default 'open',
    priority int not null default 2, issue_type varchar(32) not null default 'task', assignee varchar(255),
    created_at datetime not null, updated_at datetime not null, closed_at datetime, close_reason text not null);
  create table dependencies (
    id char(36) primary key, issue_id varchar(255) not null, depends_on_issue_id varchar(255) not null,
    type varchar(32) not null default 'blocks', created_at datetime not null, created_by varchar(255) not null);
  create table labels (issue_id varchar(255) not null, label varchar(255) not null, primary key (issue_id, label));
  create table comments (id char(36) primary key, issue_id varchar(255) not null, author varchar(255) not null,
    text text not null, created_at datetime not null);
  create table config (\`key\` varchar(255) primary key, value text not null);`;

const stamp = (day: number) => `2026-10-${String(day).padStart(2, '0')} 10:00:00`;
const iso = (day: number) => `2026-10-${String(day).padStart(2, '0')}T10:00:00.000Z`;

const create = (id: string, type: string, day: number, criteria = '') =>
  `insert into issues (id, title, description, design, acceptance_criteria, notes, issue_type, created_at, updated_at, close_reason)
   values ('${id}', 'Titre ${id}', '', '', '${criteria}', '', '${type}', '${stamp(day)}', '${stamp(day)}', '')`;

const move = (id: string, status: string, day: number) =>
  `update issues set status = '${status}', updated_at = '${stamp(day)}', closed_at = ${status === 'closed' ? `'${stamp(day)}'` : 'null'} where id = '${id}'`;

const link = (id: string, target: string, type: string, day: number) =>
  `insert into dependencies (id, issue_id, depends_on_issue_id, type, created_at, created_by) values (uuid(), '${id}', '${target}', '${type}', '${stamp(day)}', 'tom')`;

/** Un client Dolt qui garde les requêtes qu'on lui confie, lecture par lecture. */
function recording(inner: DoltClient): DoltClient & { sqls: string[] } {
  const sqls: string[] = [];
  return {
    sqls,
    open(dir) {
      const db = inner.open(dir);
      const { queryAll: grouped, storedSqlAt: checkedAt } = db;
      return {
        dir: db.dir,
        query: (sql, options) => (sqls.push(sql), db.query(sql, options)),
        ...(grouped ? { queryAll: (all: readonly string[], options?: QueryOptions) => (sqls.push(...all), grouped.call(db, all, options)) } : {}),
        ...(checkedAt ? { storedSqlAt: (commit: string, options?: QueryOptions) => checkedAt.call(db, commit, options) } : {}),
      };
    },
  };
}

/** Les lectures qui font l'historique : les changements de statut, les commits de la lignée, les dépendances à chaque commit. */
const historyReadsOf = (sqls: string[]) => sqls.filter((sql) => sql.includes('from dolt_history_issues h') || sql === COMMITS_SQL || sql.includes('dolt_history_dependencies'));

// Chaque test lance plusieurs services neufs, donc des dizaines de processus dolt : les 5 s de vitest n'y suffisent pas quand la machine est chargée.
describe.skipIf(!hasBinary('dolt'))('cache de l’historique sur une vraie base Dolt', { timeout: 120_000 }, () => {
  let root: string;
  let directory: string;
  let base: Scratch;

  /** Un lancement de l'app sur le dossier de cache : rien en mémoire, tout à relire ou à reprendre du fichier. `clock` : l'horloge que voit le cache. */
  function launch({ cached = true, clock, into = directory }: { cached?: boolean; clock?: () => Date; into?: string } = {}) {
    const dolt = recording(createCheckedDoltClient());
    const config = { roots: [root], projects: [], hiddenProjects: [] };
    const historyCache = cached ? createHistoryCache(into, clock ? { now: clock } : {}) : undefined;
    const projects: ProjectService = createProjectService(config, { dolt, ...(historyCache ? { historyCache } : {}) });
    const app = buildServer({ config, projects, metrics: createMetricsService(projects, { now: () => NOW, timeZone: 'UTC' }) });
    const get = async (url: string) => {
      const res = await app.inject({ method: 'GET', url });
      return { status: res.statusCode, body: res.json() as unknown };
    };
    return { dolt, projects, get, historyReads: () => historyReadsOf(dolt.sqls) };
  }

  /** Ce que l'accueil et un panneau de ticket demandent : les Signaux et les métriques de tous les Projets, puis la Chronologie d'un ticket. */
  const SIGNALS = '/api/signals?timeZone=UTC';
  const METRICS = '/api/metrics?from=2026-10-01&to=2026-10-12&timeZone=UTC';
  const CHRONOLOGY = '/api/projects/gamma/issues/g-2/chronology';

  /** Le fichier du cache : le Dernier commit qu'il nomme. */
  const keptHead = (from = directory) => {
    const [name, ...others] = readdirSync(from);
    expect(others).toEqual([]);
    return name === undefined ? undefined : (JSON.parse(readFileSync(join(from, name), 'utf8')) as { head: string }).head;
  };

  const headOf = () => String(base.rows("select hashof('HEAD') as head")[0]?.head);

  /**
   * Un lancement précédent a demandé l'accueil : l'historique du Dernier commit est gardé. Chaque test s'en assure lui-même, et passe donc lancé seul.
   * L'ordre du fichier compte pourtant : les deux derniers tests ajoutent des commits à la base que tous partagent, et le dernier (un commit daté de
   * 2999) empêche de rien garder après lui.
   */
  const warmed = async () => {
    expect((await launch().get(SIGNALS)).status).toBe(200);
    expect(keptHead()).toBe(headOf());
  };

  beforeAll(async () => {
    root = realpathSync(scratchDir('bdesk-history-cache-it-'));
    directory = join(scratchDir('bdesk-history-cache-it-dir-'), 'history');
    const beads = join(root, 'gamma', '.beads');
    mkdirSync(beads, { recursive: true });
    writeFileSync(join(beads, 'metadata.json'), JSON.stringify({ backend: 'dolt', database: 'dolt', dolt_mode: 'embedded', dolt_database: 'tdb' }));
    base = createDatabase(isolatedDoltEnv(), join(beads, 'embeddeddolt', 'tdb'));
    base.sql(`${SCHEMA} insert into config values ('issue_prefix', 'g'), ('status.custom', 'in_review:wip,qa:wip');`);
    // Un commit par jour : de quoi donner des statuts datés, un Blocage, une Réouverture, un Abandon, un Renoncement et des critères d'acceptation.
    const script: [number, string[]][] = [
      [1, [create('g-1', 'task', 1), create('g-2', 'task', 1, 'Le bouton répond'), create('g-3', 'epic', 1), create('g-4', 'task', 1), create('g-5', 'task', 1)]],
      [2, [move('g-2', 'in_progress', 2), link('g-2', 'g-1', 'blocks', 2)]],
      [3, [move('g-1', 'in_progress', 3)]],
      [4, [move('g-1', 'closed', 4), move('g-4', 'closed', 4), link('g-4', 'g-1', 'duplicates', 4)]],
      [5, [move('g-2', 'in_review', 5)]],
      [6, [move('g-2', 'closed', 6), move('g-5', 'closed', 6), "insert into labels values ('g-5', 'declined')"]],
      [7, [move('g-2', 'open', 7)]],
      [8, [move('g-2', 'in_progress', 8)]],
    ];
    for (const [day, statements] of script) {
      base.sql(statements.join(';\n'));
      base.commit(day, `jour ${day}`);
      await yieldToEventLoop(); // des commandes dolt synchrones à la suite : le worker de vitest doit pouvoir répondre entre deux (bdesk-8g5)
    }
  }, 120_000);

  it('au premier lancement, l’accueil lit l’historique dans la base et le garde sous son Dernier commit', async () => {
    const first = launch();

    expect((await first.get(SIGNALS)).status).toBe(200);

    expect(first.historyReads().length).toBeGreaterThan(0);
    expect(keptHead()).toBe(headOf());
  });

  it('au lancement suivant, il ne lit plus l’historique, et répond la même chose qu’une lecture de la base', async () => {
    const fresh = launch({ cached: false });
    const expected = { signals: await fresh.get(SIGNALS), metrics: await fresh.get(METRICS), chronology: await fresh.get(CHRONOLOGY) };
    expect(fresh.historyReads().length).toBeGreaterThan(0);
    expect(expected.metrics.status).toBe(200);
    expect(expected.chronology.status).toBe(200);
    await warmed();

    const next = launch();
    const answered = { signals: await next.get(SIGNALS), metrics: await next.get(METRICS), chronology: await next.get(CHRONOLOGY) };

    expect(answered).toEqual(expected);
    expect(next.historyReads()).toEqual([]);
  });

  it('rend exactement l’historique que rend le lecteur, statuts déclarés compris', async () => {
    const read = await readTicketHistories(createCheckedDoltClient().open(join(root, 'gamma', '.beads', 'embeddeddolt', 'tdb')));
    await warmed();
    const next = launch();

    const kept = await next.projects.histories('gamma', { head: headOf() });

    expect(next.historyReads()).toEqual([]);
    expect(kept).toStrictEqual(read);
    expect(kept.declaredStatuses).toStrictEqual({ handoff: ['in_review'], others: [{ name: 'qa', category: 'wip' }] });
    // De quoi juger la comparaison : l'historique porte bien ce que le cache doit savoir garder.
    const byId = new Map(kept.map((ticket) => [ticket.id, ticket]));
    expect(byId.get('g-2')?.statusSnapshots.map((snapshot) => [snapshot.status, snapshot.at.toISOString(), snapshot.hasAcceptanceCriteria])).toEqual([
      ['open', iso(1), true],
      ['in_progress', iso(2), true],
      ['in_review', iso(5), true],
      ['closed', iso(6), true],
      ['open', iso(7), true],
      ['in_progress', iso(8), true],
    ]);
    expect(byId.get('g-2')?.dependencies).toEqual([{ type: 'blocks', target: 'g-1', addedAt: new Date(iso(2)) }]);
    expect(byId.get('g-4')?.dependencies).toEqual([{ type: 'duplicates', target: 'g-1', addedAt: new Date(iso(4)), createdAt: new Date(iso(4)) }]);
    expect(byId.get('g-5')?.labels).toEqual(['declined']);
  });

  it('la Chronologie d’un ticket, demandée seule à un lancement, se sert de l’historique gardé par l’accueil d’un autre', async () => {
    await warmed();
    const next = launch();

    const { status, body } = await next.get(CHRONOLOGY);

    expect(status).toBe(200);
    expect((body as { chronology: { source: string; transitions: { status: string; at: string }[] } }).chronology).toMatchObject({
      source: 'history',
      transitions: [
        { status: 'open', at: iso(1) },
        { status: 'in_progress', at: iso(2) },
        { status: 'in_review', at: iso(5) },
        { status: 'closed', at: iso(6) },
        { status: 'open', at: iso(7) },
        { status: 'in_progress', at: iso(8) },
      ],
    });
    expect(next.historyReads()).toEqual([]);
  });

  it('une horloge revenue avant la date du dernier commit : l’historique gardé n’est pas rendu, la base est relue et répond la même chose', async () => {
    await warmed();
    const expected = await launch({ cached: false }).get(CHRONOLOGY);

    const earlier = launch({ clock: () => new Date(new Date(iso(8)).getTime() - 1) });
    const answered = await earlier.get(CHRONOLOGY);

    expect(earlier.historyReads().length).toBeGreaterThan(0);
    expect(answered).toEqual(expected);
    // À la date du dernier commit, le fichier vaut de nouveau.
    const caughtUp = launch({ clock: () => new Date(iso(8)) });
    expect(await caughtUp.get(CHRONOLOGY)).toEqual(expected);
    expect(caughtUp.historyReads()).toEqual([]);
  });

  // Le working set seul change ici, et il est remis tel quel : la base que les tests partagent reste à son Dernier commit.
  it.each([
    ['les critères d’acceptation retirés de `issues`', 'issues', 'acceptance_criteria'],
    ['la date de pose retirée de `dependencies`', 'dependencies', 'created_at'],
  ])('un schéma changé sans commit (%s) : rien n’est gardé ; le schéma revenu, l’historique gardé est celui du Dernier commit', async (_what, table, column) => {
    const into = join(scratchDir('bdesk-history-cache-it-schema-'), 'history');
    const expected = await readTicketHistories(createCheckedDoltClient().open(join(root, 'gamma', '.beads', 'embeddeddolt', 'tdb')));
    const head = headOf();
    base.sql(`alter table ${table} drop column ${column}`);
    try {
      expect(headOf()).toBe(head); // sans commit, le Dernier commit ne bouge pas : la clé du cache ne voit rien
      const during = launch({ into });

      const degraded = await during.projects.histories('gamma', { head });

      // Dolt montre l'historique avec les colonnes du working set : la lecture a perdu ce que la colonne portait.
      expect(degraded).not.toEqual(expected);
      expect(keptHead(into)).toBeUndefined();
    } finally {
      base.dolt('checkout', table);
    }
    expect(headOf()).toBe(head);

    const restored = launch({ into });
    expect(await restored.projects.histories('gamma', { head })).toStrictEqual(expected);
    expect(restored.historyReads().length).toBeGreaterThan(0);
    expect(keptHead(into)).toBe(head);

    const next = launch({ into });
    expect(await next.projects.histories('gamma', { head })).toStrictEqual(expected);
    expect(next.historyReads()).toEqual([]);
  });

  it('ce qui change sans commit ailleurs que dans le schéma lu n’empêche pas de garder : des lignes de `issues`, une table que l’historique ne lit pas', async () => {
    const into = join(scratchDir('bdesk-history-cache-it-working-'), 'history');
    const expected = await readTicketHistories(createCheckedDoltClient().open(join(root, 'gamma', '.beads', 'embeddeddolt', 'tdb')));
    const head = headOf();
    // Une écriture qui n'est pas encore commitée, et une table du working set seul (comme celles que `dolt_ignore` écarte des commits).
    base.sql("update issues set title = 'Titre en cours' where id = 'g-3'; create table scratch_local (id int primary key);");
    try {
      const during = launch({ into });

      expect(await during.projects.histories('gamma', { head })).toStrictEqual(expected);

      expect(keptHead(into)).toBe(head);
    } finally {
      base.sql('drop table scratch_local');
      base.dolt('checkout', 'issues');
    }
  });

  // Les deux tests qui suivent écrivent dans la base : ils restent les derniers, dans cet ordre.
  it('un commit de plus fait relire l’historique une fois ; le lancement d’après ne le relit plus et voit le commit', async () => {
    const before = headOf();
    base.sql(move('g-2', 'closed', 9));
    base.commit(9, 'jour 9');
    expect(headOf()).not.toBe(before);

    const first = launch();
    expect((await first.get(CHRONOLOGY)).status).toBe(200);
    expect(first.historyReads().length).toBeGreaterThan(0);
    expect(keptHead()).toBe(headOf());

    const next = launch();
    const { body } = await next.get(CHRONOLOGY);
    expect(next.historyReads()).toEqual([]);
    expect((body as { chronology: { transitions: { status: string; at: string }[] } }).chronology.transitions.at(-1)).toMatchObject({ status: 'closed', at: iso(9) });
  });

  it('un commit daté après l’horloge n’est pas gardé : l’historique est relu à chaque lancement, comme avant le cache', async () => {
    await warmed();
    const before = headOf();
    base.sql(move('g-1', 'open', 9));
    base.dolt('add', '-A');
    base.dolt('commit', '-m', 'horloge en avance', '--date', '2999-01-01T00:00:00Z');

    const first = launch();
    expect((await first.get(CHRONOLOGY)).status).toBe(200);
    expect(first.historyReads().length).toBeGreaterThan(0);
    expect(keptHead()).toBe(before); // le fichier est resté celui du commit d'avant

    const next = launch();
    expect((await next.get(CHRONOLOGY)).status).toBe(200);
    expect(next.historyReads().length).toBeGreaterThan(0);
  });
});
