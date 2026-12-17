import { mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadAborted } from '../abort';
import { type DoltClient, DoltQueryError, type Row } from '../dolt/client';
import { UNCOMMITTED_HISTORY_SCHEMA_SQL as SCHEMA_SQL } from '../dolt/history';
import { scratchDir } from '../testing/scratch';
import { createHistoryCache, type HistoryCache } from './history-cache';
import { createProjectService, type ProjectService } from './service';

/**
 * `ProjectService.histories` et le cache de l'historique (ADR 0022), sur un faux client Dolt qui compte ce qu'on lui demande : ce qui est gardé, ce qui
 * ne l'est pas, et ce qu'un lancement suivant ne relit plus. La même chose sur une vraie base : `history-cache.integration.test.ts`.
 */

const HEAD_SQL = "select hashof('HEAD') as head";

const at = (iso: string) => new Date(`${iso}Z`);

/** Ce que la base factice rend : son Dernier commit à chaque lecture du HEAD (le dernier se répète), et son journal. */
interface World {
  heads: string[];
  log: Row[];
  /** La lecture du HEAD échoue (une base tenue par un autre processus, par exemple). */
  headFails?: boolean;
  /**
   * À chaque relevé du schéma (le dernier se répète) : combien des tables de l'historique ont, dans le working set, un autre schéma qu'au Dernier
   * commit, ou `fails` quand ce relevé échoue. Sans rien : aucune, le schéma est celui du Dernier commit.
   */
  schema?: (number | 'fails')[];
  declared?: string;
}

const LOG = [
  { commit_hash: 'c0', date: '2026-10-01 10:00:00.000' },
  { commit_hash: 'c1', date: '2026-10-02 10:00:00.000' },
  { commit_hash: 'c2', date: '2026-10-03 10:00:00.000' },
];

/** Un faux client Dolt qui sait répondre à la découverte, au HEAD et à la lecture de l'historique, et garde les requêtes reçues. */
function fakeDolt(world: World): DoltClient & { sqls: string[]; lanes: [sql: string, lane: string | undefined][]; historyReads: () => number } {
  const sqls: string[] = [];
  const lanes: [sql: string, lane: string | undefined][] = [];
  const answer = (sql: string, dir: string): Row[] => {
    if (sql.includes("'issue_prefix'")) return [{ value: 'p' }];
    if (sql === HEAD_SQL) {
      if (world.headFails) throw new DoltQueryError({ code: 'head-unreadable', params: { path: dir } }, dir);
      return [{ head: world.heads.length > 1 ? world.heads.shift() : world.heads[0] }];
    }
    if (sql === SCHEMA_SQL) {
      const changed = (world.schema && world.schema.length > 1 ? world.schema.shift() : world.schema?.[0]) ?? 0;
      if (changed === 'fails') throw new DoltQueryError({ code: 'head-unreadable', params: { path: dir } }, dir);
      return [{ changed }];
    }
    if (/^select id, issue_type from issues /.test(sql)) return [{ id: 'p-1', issue_type: 'task' }, { id: 'p-2', issue_type: 'epic' }];
    if (/lag\(/.test(sql)) {
      // Les statuts que porte la lignée : un commit que le journal n'a pas n'a pas de statut non plus (sinon le lecteur relirait, le croyant arrivé entre-temps).
      const known = new Set(world.log.map((commit) => commit.commit_hash));
      return [
        { id: 'p-1', status: 'open', changed_at: '2026-10-01 10:00:00.000', restart: 1, commit_hash: 'c0', has_criteria: 0 },
        { id: 'p-1', status: 'closed', changed_at: '2026-10-03 10:00:00.000', restart: 0, commit_hash: 'c2', has_criteria: 1 },
        { id: 'p-2', status: 'open', changed_at: '2026-10-01 10:00:00.000', restart: 1, commit_hash: 'c0' },
      ].filter((row) => known.has(row.commit_hash));
    }
    if (/select l\.commit_hash/.test(sql)) return world.log;
    if (sql === 'show columns from dolt_history_dependencies') {
      return ['issue_id', 'type', 'depends_on_issue_id', 'created_at', 'commit_hash'].map((Field) => ({ Field, Type: 'varchar(64)' }));
    }
    if (/^select .* from dolt_history_dependencies$/s.test(sql)) return [{ commit_hash: 'c1', issue_id: 'p-1', depends_on_issue_id: 'p-2', type: 'blocks' }];
    if (/^select issue_id, label from labels /.test(sql)) return [{ issue_id: 'p-1', label: 'declined' }];
    if (/^select `value` from config /.test(sql)) return world.declared === undefined ? [] : [{ value: world.declared }];
    throw new Error(`requête inattendue : ${sql}`);
  };
  return {
    sqls,
    lanes,
    historyReads: () => sqls.filter((sql) => /lag\(/.test(sql)).length,
    open: (dir) => ({
      dir,
      async query(sql, options) {
        sqls.push(sql);
        lanes.push([sql, options?.lane]);
        return answer(sql, dir);
      },
    }),
  };
}

let root: string;
let directory: string;

beforeEach(() => {
  root = realpathSync(scratchDir('bdesk-histories-'));
  directory = join(scratchDir('bdesk-histories-cache-'), 'history');
  for (const name of ['alpha', 'beta']) {
    const beads = join(root, name, '.beads');
    mkdirSync(join(beads, 'embeddeddolt', name, '.dolt'), { recursive: true });
    writeFileSync(join(beads, 'metadata.json'), JSON.stringify({ backend: 'dolt', database: 'dolt', dolt_mode: 'embedded', dolt_database: name }));
  }
});

/** Un lancement de l'app : un service neuf, sans rien en mémoire, sur le même dossier de cache (ou sans cache). */
function launch(dolt: DoltClient, historyCache: HistoryCache | undefined = createHistoryCache(directory)): ProjectService {
  return createProjectService({ roots: [root], projects: [], hiddenProjects: [] }, { dolt, historyCache });
}

const world = (over: Partial<World> = {}): World => ({ heads: ['h1'], log: LOG, ...over });

const EXPECTED = [
  {
    id: 'p-1',
    type: 'task',
    statusSnapshots: [
      { status: 'open', at: at('2026-10-01T10:00:00'), hasAcceptanceCriteria: false },
      { status: 'closed', at: at('2026-10-03T10:00:00'), hasAcceptanceCriteria: true },
    ],
    dependencies: [{ type: 'blocks', target: 'p-2', addedAt: at('2026-10-02T10:00:00'), removedAt: at('2026-10-03T10:00:00') }],
    labels: ['declined'],
  },
  { id: 'p-2', type: 'epic', statusSnapshots: [{ status: 'open', at: at('2026-10-01T10:00:00') }], dependencies: [] },
];

describe('d’un lancement à l’autre', () => {
  it('le lancement suivant rend le même historique sans rien lire dans la base', async () => {
    const first = fakeDolt(world({ declared: 'in_review:wip,qa:wip' }));
    const read = await launch(first).histories('alpha', { head: 'h1' });
    expect(first.historyReads()).toBe(1);

    const second = fakeDolt(world({ declared: 'in_review:wip,qa:wip' }));
    const kept = await launch(second).histories('alpha', { head: 'h1' });

    expect(kept).toStrictEqual(read);
    expect([...kept]).toStrictEqual(EXPECTED);
    expect(kept.declaredStatuses).toStrictEqual({ handoff: ['in_review'], others: [{ name: 'qa', category: 'wip' }] });
    // La découverte lit le préfixe de chaque Projet ; rien d'autre : ni l'historique, ni même le HEAD (l'appelant l'a lu).
    expect(second.sqls.filter((sql) => !sql.includes("'issue_prefix'"))).toEqual([]);
  });

  it('dans un même lancement aussi : qui redemande le même Dernier commit ne relit pas (la Chronologie après les métriques)', async () => {
    const dolt = fakeDolt(world());
    const projects = launch(dolt);

    await projects.histories('alpha', { head: 'h1' });
    await projects.histories('alpha', { head: 'h1' });

    expect(dolt.historyReads()).toBe(1);
  });

  it('un commit de plus fait relire, et remplace ce qui était gardé', async () => {
    await launch(fakeDolt(world())).histories('alpha', { head: 'h1' });

    const dolt = fakeDolt(world({ heads: ['h2'] }));
    const projects = launch(dolt);
    await projects.histories('alpha', { head: 'h2' });
    await projects.histories('alpha', { head: 'h2' });

    expect(dolt.historyReads()).toBe(1);
    expect(readdirSync(directory)).toHaveLength(1);
    // L'ancien commit n'est plus gardé : y revenir relit.
    const back = fakeDolt(world());
    await launch(back).histories('alpha', { head: 'h1' });
    expect(back.historyReads()).toBe(1);
  });

  it('garde chaque Projet sous sa base : l’un ne sert pas l’autre', async () => {
    const dolt = fakeDolt(world());
    const projects = launch(dolt);

    await projects.histories('alpha', { head: 'h1' });
    await projects.histories('beta', { head: 'h1' });

    expect(dolt.historyReads()).toBe(2);
    expect(readdirSync(directory)).toHaveLength(2);
  });

  it('un fichier qui ne se relit pas fait relire la base, puis est réparé', async () => {
    await launch(fakeDolt(world())).histories('alpha', { head: 'h1' });
    const [name] = readdirSync(directory);
    writeFileSync(join(directory, name ?? ''), '{"version":');

    const dolt = fakeDolt(world());
    expect([...(await launch(dolt).histories('alpha', { head: 'h1' }))]).toStrictEqual(EXPECTED);
    expect(dolt.historyReads()).toBe(1);

    const next = fakeDolt(world());
    await launch(next).histories('alpha', { head: 'h1' });
    expect(next.historyReads()).toBe(0);
  });
});

describe('une horloge qui a reculé d’un lancement à l’autre', () => {
  // Une machine dont l'horloge avançait garde un historique, puis est remise à l'heure : au même Dernier commit, une lecture de la base ramènerait au
  // plus à son instant les commits datés après lui. Ce qui est gardé ne serait pas ce qu'elle rend : la base est relue, comme sans cache.
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rend ce qu’une lecture de la base rend à l’horloge revenue, pas les dates gardées', async () => {
    // L'horloge de la machine, celle que lisent le lecteur et le cache : seul `Date` est simulé.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at('2026-10-03T12:00:00')); // en avance : le dernier commit (le 3 à 10:00) n'est pas daté du futur, l'historique est gardé
    const ahead = await launch(fakeDolt(world())).histories('alpha', { head: 'h1' });
    expect(ahead[0]?.statusSnapshots.at(-1)?.at).toEqual(at('2026-10-03T10:00:00'));
    expect(readdirSync(directory)).toHaveLength(1);

    vi.setSystemTime(at('2026-10-02T12:00:00')); // remise à l'heure, avant la date du dernier commit
    const direct = await createProjectService({ roots: [root], projects: [], hiddenProjects: [] }, { dolt: fakeDolt(world()) }).histories('alpha', { head: 'h1' });
    const dolt = fakeDolt(world());
    const served = await launch(dolt).histories('alpha', { head: 'h1' });

    expect(dolt.historyReads()).toBe(1);
    expect(served).toStrictEqual(direct);
    // La clôture, que son commit date du 3 à 10:00, est ramenée à l'instant de la lecture ; le fichier gardé disait le 3.
    expect(served[0]?.statusSnapshots.at(-1)?.at).toEqual(at('2026-10-02T12:00:00'));
  });

  it('le lancement suivant relit la base, et rend de nouveau ce qui est gardé une fois la date du dernier commit atteinte', async () => {
    await launch(fakeDolt(world())).histories('alpha', { head: 'h1' });

    const earlier = fakeDolt(world());
    await launch(earlier, createHistoryCache(directory, { now: () => at('2026-10-03T09:59:59') })).histories('alpha', { head: 'h1' });
    expect(earlier.historyReads()).toBe(1);

    const caughtUp = fakeDolt(world());
    const kept = await launch(caughtUp, createHistoryCache(directory, { now: () => at('2026-10-03T10:00:00') })).histories('alpha', { head: 'h1' });
    expect(caughtUp.historyReads()).toBe(0);
    expect([...kept]).toStrictEqual(EXPECTED);
  });

  it('c’est la date la plus tardive de la lignée qui compte, pas celle de son dernier commit', async () => {
    // c1 est daté après c2 : une lecture faite entre les deux dates ne le tient plus pour possible, et le ramène à la date de c2.
    const ahead = () => world({ log: [LOG[0] as Row, { commit_hash: 'c1', date: '2026-10-05 10:00:00.000' }, LOG[2] as Row] });
    await launch(fakeDolt(ahead())).histories('alpha', { head: 'h1' });
    expect(readdirSync(directory)).toHaveLength(1);

    const between = fakeDolt(ahead());
    await launch(between, createHistoryCache(directory, { now: () => at('2026-10-04T10:00:00') })).histories('alpha', { head: 'h1' });
    expect(between.historyReads()).toBe(1);

    const after = fakeDolt(ahead());
    await launch(after, createHistoryCache(directory, { now: () => at('2026-10-05T10:00:00') })).histories('alpha', { head: 'h1' });
    expect(after.historyReads()).toBe(0);
  });
});

describe('une lignée d’un seul commit', () => {
  const single = () => world({ log: [LOG[0] as Row] });

  it('se garde comme une autre, et n’est rendue qu’à partir de la date de ce commit', async () => {
    await launch(fakeDolt(single())).histories('alpha', { head: 'h1' });
    expect(readdirSync(directory)).toHaveLength(1);

    const before = fakeDolt(single());
    await launch(before, createHistoryCache(directory, { now: () => at('2026-10-01T09:59:59') })).histories('alpha', { head: 'h1' });
    expect(before.historyReads()).toBe(1);

    const from = fakeDolt(single());
    await launch(from, createHistoryCache(directory, { now: () => at('2026-10-01T10:00:00') })).histories('alpha', { head: 'h1' });
    expect(from.historyReads()).toBe(0);
  });
});

describe('ce qui n’est pas gardé', () => {
  /** L'historique est rendu quand même, et le lancement suivant relit. */
  async function expectNotKept(first: World, options: { head?: string } = { head: 'h1' }): Promise<void> {
    const read = await launch(fakeDolt(first)).histories('alpha', options);
    expect(read).toHaveLength(2);
    expect(readdirSync(directory)).toEqual([]);

    const next = fakeDolt(world());
    await launch(next).histories('alpha', { head: 'h1' });
    expect(next.historyReads()).toBe(1);
  }

  it('un historique lu pendant qu’un commit arrivait : le Dernier commit n’est plus celui de l’appelant', () =>
    expectNotKept(world({ heads: ['h2'] })));

  it('un historique dont la relecture du Dernier commit échoue : rien ne dit qu’il n’a pas bougé', () => expectNotKept(world({ headFails: true })));

  // Dolt montre l'historique avec les colonnes du working set : une colonne retirée sans commit manque à toute la lecture, au même Dernier commit.
  it('un historique lu pendant que le schéma du working set n’était pas celui du Dernier commit', () => expectNotKept(world({ schema: [1] })));

  it('même quand le schéma est revenu avant la fin de la lecture : elle a pu partir sans la colonne', () => expectNotKept(world({ schema: [1, 0] })));

  it('ni quand il a changé pendant la lecture : une partie de l’historique a pu se lire sans la colonne', () => expectNotKept(world({ schema: [0, 1] })));

  it('un historique dont le relevé du schéma échoue avant la lecture : rien ne dit quelles colonnes elle a lues', () => expectNotKept(world({ schema: ['fails', 0] })));

  it('ou échoue après la lecture', () => expectNotKept(world({ schema: [0, 'fails'] })));

  it('un historique dont un commit est daté après l’instant de la lecture : ses dates dépendent de l’horloge', () =>
    expectNotKept(world({ log: [...LOG.slice(0, 2), { commit_hash: 'c2', date: '2999-01-01 00:00:00.000' }] })));

  it('même quand ce commit en avance n’est pas le dernier : la correction changera le jour où l’horloge l’atteindra', () =>
    expectNotKept(world({ log: [LOG[0] as Row, { commit_hash: 'c1', date: '2999-01-01 00:00:00.000' }, LOG[2] as Row] })));

  it('un historique dont la lignée n’a aucun commit : rien ne dit à partir de quand il vaut (aucune base réelle n’en est là)', () =>
    expectNotKept(world({ log: [] })));

  it('un historique demandé sans Dernier commit : rien ne dit sous quelle clé le garder', () => expectNotKept(world(), {}));

  it('et sans Dernier commit, ce qui est gardé n’est pas rendu non plus', async () => {
    await launch(fakeDolt(world())).histories('alpha', { head: 'h1' });

    const dolt = fakeDolt(world());
    await launch(dolt).histories('alpha');

    expect(dolt.historyReads()).toBe(1);
  });
});

describe('sans cache (le défaut du service)', () => {
  it('lit à chaque demande, sans lecture de plus : le Dernier commit n’est pas relu après l’historique', async () => {
    const dolt = fakeDolt(world());
    const projects = createProjectService({ roots: [root], projects: [], hiddenProjects: [] }, { dolt });

    await projects.histories('alpha', { head: 'h1' });
    await projects.histories('alpha', { head: 'h1' });

    expect(dolt.historyReads()).toBe(2);
    expect(dolt.sqls).not.toContain(HEAD_SQL);
    expect(dolt.sqls).not.toContain(SCHEMA_SQL);
    expect(readdirSync(join(directory, '..'))).toEqual([]);
  });
});

describe('ce que le cache coûte à une lecture', () => {
  it('deux lectures de plus, légères : le schéma avant la lecture, puis le Dernier commit et le schéma une fois l’historique lu', async () => {
    const dolt = fakeDolt(world());

    await launch(dolt).histories('alpha', { head: 'h1' });

    expect(dolt.sqls.filter((sql) => sql === HEAD_SQL)).toHaveLength(1);
    expect(dolt.sqls.filter((sql) => sql === SCHEMA_SQL)).toHaveLength(2);
    // Le premier relevé précède toute lecture de l'historique ; le second la suit, avec le Dernier commit.
    const read = dolt.sqls.filter((sql) => !sql.includes("'issue_prefix'"));
    expect(read[0]).toBe(SCHEMA_SQL);
    expect(read.slice(-2)).toEqual([HEAD_SQL, SCHEMA_SQL]);
    // Le premier prend la voie de l'historique, qu'il précède ; les deux derniers la voie légère, comme toute lecture du HEAD.
    const checks = dolt.lanes.filter(([sql]) => sql === SCHEMA_SQL || sql === HEAD_SQL).map(([, lane]) => lane);
    expect(checks).toEqual(['analysis', 'light', 'light']);
  });

  it('une seule quand la lecture ne se gardera pas de toute façon (ses dates dépendent de l’horloge) : rien n’est relu après elle', async () => {
    const dolt = fakeDolt(world({ log: [...LOG.slice(0, 2), { commit_hash: 'c2', date: '2999-01-01 00:00:00.000' }] }));

    await launch(dolt).histories('alpha', { head: 'h1' });

    expect(dolt.sqls).not.toContain(HEAD_SQL);
    expect(dolt.sqls.filter((sql) => sql === SCHEMA_SQL)).toHaveLength(1);
  });

  it('ni le Dernier commit ni le schéma ne sont relus après une lecture partie avec un autre schéma que celui du Dernier commit', async () => {
    const dolt = fakeDolt(world({ schema: [1] }));

    await launch(dolt).histories('alpha', { head: 'h1' });

    expect(dolt.sqls).not.toContain(HEAD_SQL);
    expect(dolt.sqls.filter((sql) => sql === SCHEMA_SQL)).toHaveLength(1);
  });

  it('aucune sans Dernier commit : rien ne se gardera', async () => {
    const dolt = fakeDolt(world());

    await launch(dolt).histories('alpha');

    expect(dolt.sqls).not.toContain(HEAD_SQL);
    expect(dolt.sqls).not.toContain(SCHEMA_SQL);
  });
});

describe('le relevé du schéma avant la lecture', () => {
  /** Une base dont le premier relevé du schéma n'aboutit que quand on le libère : de quoi voir ce qui part avant lui. */
  function gated(inner: ReturnType<typeof fakeDolt>): { dolt: DoltClient; release: () => void } {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let first = true;
    const dolt: DoltClient = {
      open: (dir) => {
        const db = inner.open(dir);
        return {
          dir,
          query: async (sql, options) => {
            if (sql === SCHEMA_SQL && first) {
              first = false;
              await gate;
            }
            return db.query(sql, options);
          },
        };
      },
    };
    return { dolt, release };
  }

  it('la lecture de l’historique ne part pas avant lui : un relevé qui attend sa place ne peut pas voir un schéma revenu après le départ de la lecture', async () => {
    const inner = fakeDolt(world());
    const { dolt, release } = gated(inner);

    const reading = launch(dolt).histories('alpha', { head: 'h1' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Le relevé n'a pas répondu : rien de l'historique n'est encore lu.
    expect(inner.historyReads()).toBe(0);

    release();
    expect([...(await reading)]).toStrictEqual(EXPECTED);
    expect(inner.historyReads()).toBe(1);
    expect(readdirSync(directory)).toHaveLength(1);
  });

  it('un demandeur parti pendant ce relevé reçoit l’abandon, et l’historique n’est pas lu pour lui', async () => {
    const controller = new AbortController();
    const inner = fakeDolt(world());
    const dolt: DoltClient = {
      open: (dir) => {
        const db = inner.open(dir);
        return {
          dir,
          query: async (sql, options) => {
            if (sql !== SCHEMA_SQL) return db.query(sql, options);
            controller.abort();
            throw new ReadAborted();
          },
        };
      },
    };

    await expect(launch(dolt).histories('alpha', { head: 'h1', signal: controller.signal })).rejects.toBeInstanceOf(ReadAborted);
    expect(inner.historyReads()).toBe(0);
    expect(readdirSync(directory)).toEqual([]);
  });

  it('même quand le relevé échoue pour une autre raison au moment où le demandeur part', async () => {
    const controller = new AbortController();
    const inner = fakeDolt(world());
    const dolt: DoltClient = {
      open: (dir) => {
        const db = inner.open(dir);
        return {
          dir,
          query: async (sql, options) => {
            if (sql !== SCHEMA_SQL) return db.query(sql, options);
            controller.abort();
            throw new DoltQueryError({ code: 'head-unreadable', params: { path: dir } }, dir);
          },
        };
      },
    };

    await expect(launch(dolt).histories('alpha', { head: 'h1', signal: controller.signal })).rejects.toBeInstanceOf(ReadAborted);
    expect(inner.historyReads()).toBe(0);
  });
});

describe('un demandeur qui part', () => {
  it('est libéré même quand l’historique est gardé', async () => {
    await launch(fakeDolt(world())).histories('alpha', { head: 'h1' });
    const controller = new AbortController();
    controller.abort();

    await expect(launch(fakeDolt(world())).histories('alpha', { head: 'h1', signal: controller.signal })).rejects.toBeInstanceOf(ReadAborted);
  });

  it('pendant la lecture du fichier gardé : l’abandon l’emporte, l’historique n’est pas rendu à qui est parti', async () => {
    await launch(fakeDolt(world())).histories('alpha', { head: 'h1' });
    const controller = new AbortController();
    const inner = createHistoryCache(directory);
    // Le fichier est lu en entier, puis le demandeur part avant que l'historique lui soit rendu.
    const leaving: HistoryCache = {
      read: async (databasePath, head) => {
        const kept = await inner.read(databasePath, head);
        expect(kept).toBeDefined();
        controller.abort();
        return kept;
      },
      write: inner.write,
    };
    const dolt = fakeDolt(world());

    await expect(launch(dolt, leaving).histories('alpha', { head: 'h1', signal: controller.signal })).rejects.toBeInstanceOf(ReadAborted);
    expect(dolt.historyReads()).toBe(0);
  });

  it('pendant la relecture du Dernier commit : l’abandon passe tel quel, et rien n’est gardé', async () => {
    const controller = new AbortController();
    const inner = fakeDolt(world());
    // La relecture du HEAD, la dernière lecture, voit le demandeur partir.
    const dolt: DoltClient = {
      open: (dir) => {
        const db = inner.open(dir);
        return {
          dir,
          query: async (sql, options) => {
            if (sql !== HEAD_SQL) return db.query(sql, options);
            controller.abort();
            throw new ReadAborted();
          },
        };
      },
    };

    await expect(launch(dolt).histories('alpha', { head: 'h1', signal: controller.signal })).rejects.toBeInstanceOf(ReadAborted);
    expect(readdirSync(directory)).toEqual([]);
  });
});
