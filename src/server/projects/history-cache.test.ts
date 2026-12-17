import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TicketHistory } from '../../domain/flow';
import type { ProjectHistory } from '../dolt/history';
import { scratchDir } from '../testing/scratch';
import { createHistoryCache, defaultHistoryCacheDirectory, HISTORY_CACHE_VERSION } from './history-cache';

const at = (iso: string) => new Date(`${iso}Z`);

/** Un historique qui porte tout ce que le lecteur sait rendre : chaque champ facultatif présent sur un ticket, absent sur un autre. */
function sample(): ProjectHistory {
  const tickets: TicketHistory[] = [
    {
      id: 'p-1',
      type: 'task',
      statusSnapshots: [
        { status: 'open', at: at('2026-10-01T10:00:00'), hasAcceptanceCriteria: false },
        { status: 'in_review', at: at('2026-10-02T10:00:00.123'), hasAcceptanceCriteria: true },
        { status: 'in_progress', at: at('2026-10-02T10:00:00.123'), order: 2 },
        { status: 'closed', at: at('2026-10-03T10:00:00') },
      ],
      dependencies: [
        { type: 'blocks', target: 'p-2', addedAt: at('2026-10-02T10:00:00'), removedAt: at('2026-10-03T10:00:00') },
        { type: 'related', target: 'p-3', addedAt: at('2026-10-02T10:00:00'), addedOrder: 2, removedAt: at('2026-10-02T10:00:00'), removedOrder: 3 },
        { type: 'supersedes', target: 'p-3', addedAt: at('2026-10-03T10:00:00'), createdAt: at('2026-04-25T23:34:56') },
      ],
      labels: ['declined'],
    },
    { id: 'p-2', type: 'epic', statusSnapshots: [{ status: 'open', at: at('2026-10-01T10:00:00') }], dependencies: [] },
    { id: 'p-3', type: 'bug', statusSnapshots: [], dependencies: [] },
  ];
  const history: ProjectHistory = tickets;
  history.declaredStatuses = { handoff: ['in_review', 'awaiting_human'], others: [{ name: 'qa', category: 'wip' }, { name: 'parked', category: null }] };
  return history;
}

const BASE = '/projets/alpha/.beads/embeddeddolt/alpha';

/** La date du commit le plus tardif de la lignée de `sample()` : celle de son dernier statut. */
const LATEST = at('2026-10-03T10:00:00');

let directory: string;

beforeEach(() => {
  directory = join(scratchDir('bdesk-history-cache-'), 'history');
});

/** Le seul fichier du cache, tel qu'il est écrit. */
function onlyFile(): string {
  const [name, ...others] = readdirSync(directory);
  expect(others).toEqual([]);
  return join(directory, name ?? '');
}

/** Réécrit le fichier du cache avec `change` appliqué à son contenu. */
function tamper(change: (kept: Record<string, unknown>) => unknown): void {
  const file = onlyFile();
  writeFileSync(file, JSON.stringify(change(JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>)));
}

describe('ce que le cache rend', () => {
  it('rend l’historique gardé, identique à celui du lecteur : dates, champs absents et statuts déclarés compris', async () => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);

    const kept = await cache.read(BASE, 'h1');

    expect(kept).toStrictEqual(sample());
    expect(kept?.declaredStatuses).toStrictEqual(sample().declaredStatuses);
    expect(kept?.[0]?.statusSnapshots[3]).not.toHaveProperty('hasAcceptanceCriteria');
    expect(kept?.[0]?.statusSnapshots[0]).not.toHaveProperty('order');
    expect(kept?.[0]?.dependencies[0]).not.toHaveProperty('addedOrder');
    expect(kept?.[0]?.dependencies[0]).not.toHaveProperty('removedOrder');
    expect(kept?.[0]?.dependencies[0]).not.toHaveProperty('createdAt');
    expect(kept?.[1]).not.toHaveProperty('labels');
  });

  it('ne donne pas de statuts déclarés à un Projet qui n’en déclare aucun', async () => {
    const cache = createHistoryCache(directory);
    const plain: ProjectHistory = [...sample()];
    cache.write(BASE, 'h1', plain, LATEST);

    const kept = await cache.read(BASE, 'h1');

    expect(kept).toStrictEqual(plain);
    expect(kept).not.toHaveProperty('declaredStatuses');
  });

  it('survit à l’instance qui l’a écrit : un autre lancement le relit', async () => {
    createHistoryCache(directory).write(BASE, 'h1', sample(), LATEST);

    expect(await createHistoryCache(directory).read(BASE, 'h1')).toStrictEqual(sample());
  });

  it('ne rend rien pour un autre Dernier commit, ni pour une autre base', async () => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);

    expect(await cache.read(BASE, 'h2')).toBeUndefined();
    expect(await cache.read(`${BASE}-autre`, 'h1')).toBeUndefined();
  });

  it('ne rend rien quand rien n’a été gardé', async () => {
    expect(await createHistoryCache(directory).read(BASE, 'h1')).toBeUndefined();
  });
});

describe('une horloge qui a reculé depuis l’écriture', () => {
  // Gardé par une machine dont l'horloge avançait, relu une fois l'horloge remise à l'heure : une lecture de la base ramènerait au plus à son
  // instant les commits datés après lui (`ascendingDates`), et rendrait donc autre chose que ce fichier.
  it('ne rend rien avant la date du commit le plus tardif : le Projet sera relu', async () => {
    createHistoryCache(directory).write(BASE, 'h1', sample(), LATEST);

    const earlier = createHistoryCache(directory, { now: () => new Date(LATEST.getTime() - 1) });

    expect(await earlier.read(BASE, 'h1')).toBeUndefined();
  });

  it('rend l’historique dès cet instant, et après', async () => {
    createHistoryCache(directory).write(BASE, 'h1', sample(), LATEST);

    expect(await createHistoryCache(directory, { now: () => LATEST }).read(BASE, 'h1')).toStrictEqual(sample());
    expect(await createHistoryCache(directory, { now: () => new Date(LATEST.getTime() + 1) }).read(BASE, 'h1')).toStrictEqual(sample());
  });

  it('le fichier reste en place : il est rendu de nouveau quand l’horloge a rattrapé cette date', async () => {
    let now = new Date(LATEST.getTime() - 60_000);
    const cache = createHistoryCache(directory, { now: () => now });
    cache.write(BASE, 'h1', sample(), LATEST);
    expect(await cache.read(BASE, 'h1')).toBeUndefined();

    now = new Date(LATEST.getTime() + 60_000);

    expect(await cache.read(BASE, 'h1')).toStrictEqual(sample());
  });
});

describe('un fichier par base', () => {
  it('remplace l’historique du commit précédent : rien ne s’accumule', async () => {
    const cache = createHistoryCache(directory);
    const next: ProjectHistory = [{ id: 'p-9', type: 'task', statusSnapshots: [{ status: 'open', at: at('2026-10-09T10:00:00') }], dependencies: [] }];
    cache.write(BASE, 'h1', sample(), LATEST);
    cache.write(BASE, 'h2', next, LATEST);

    expect(readdirSync(directory)).toHaveLength(1);
    expect(await cache.read(BASE, 'h1')).toBeUndefined();
    expect(await cache.read(BASE, 'h2')).toStrictEqual(next);
  });

  it('garde chaque base à part', async () => {
    const cache = createHistoryCache(directory);
    const other: ProjectHistory = [{ id: 'b-1', type: 'task', statusSnapshots: [], dependencies: [] }];
    cache.write(BASE, 'h1', sample(), LATEST);
    cache.write('/projets/beta', 'h1', other, LATEST);

    expect(readdirSync(directory)).toHaveLength(2);
    expect(await cache.read(BASE, 'h1')).toStrictEqual(sample());
    expect(await cache.read('/projets/beta', 'h1')).toStrictEqual(other);
  });

  it('ne laisse aucun fichier temporaire, et son nom ne dit rien du chemin de la base', () => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);
    cache.write(BASE, 'h2', sample(), LATEST);

    expect(readdirSync(directory)).toEqual([expect.stringMatching(/^[0-9a-f]{32}\.json$/)]);
  });
});

describe('un fichier qui ne se relit pas vaut une absence', () => {
  it.each<[string, (kept: Record<string, unknown>) => unknown]>([
    ['une version d’après', (kept) => ({ ...kept, version: HISTORY_CACHE_VERSION + 1 })],
    ['une version d’avant', (kept) => ({ ...kept, version: HISTORY_CACHE_VERSION - 1 })],
    ['sans version', (kept) => ({ ...kept, version: undefined })],
    ['une autre base dans le fichier', (kept) => ({ ...kept, database: '/ailleurs' })],
    ['un tableau à la place de l’objet', (kept) => [kept]],
    ['des tickets qui ne sont pas un tableau', (kept) => ({ ...kept, tickets: {} })],
    ['un ticket sans identifiant', (kept) => ({ ...kept, tickets: [{ type: 'task', statusSnapshots: [], dependencies: [] }] })],
    ['un ticket nul', (kept) => ({ ...kept, tickets: [null] })],
    ['une date en texte', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [{ status: 'open', at: '2026-10-01T10:00:00Z' }], dependencies: [] }] })],
    ['une date nulle (invalide à l’écriture)', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [{ status: 'open', at: null }], dependencies: [] }] })],
    ['une date qui n’est pas un nombre entier de millisecondes', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [{ status: 'open', at: 0.5 }], dependencies: [] }] })],
    ['une date du commit le plus tardif en texte', (kept) => ({ ...kept, latestCommitAt: '2026-10-03T10:00:00Z' })],
    ['sans date du commit le plus tardif (un fichier d’avant elle)', (kept) => ({ ...kept, latestCommitAt: undefined })],
    ['une date du commit le plus tardif nulle', (kept) => ({ ...kept, latestCommitAt: null })],
    ['une date hors des bornes', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [{ status: 'open', at: 9e15 }], dependencies: [] }] })],
    ['un rang qui n’est pas un entier', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [{ status: 'open', at: 0, order: 1.5 }], dependencies: [] }] })],
    ['un rang négatif', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [], dependencies: [{ type: 'blocks', target: 'p-2', addedAt: 0, addedOrder: -1 }] }] })],
    ['un rang de retrait en texte', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [], dependencies: [{ type: 'blocks', target: 'p-2', addedAt: 0, removedAt: 0, removedOrder: '3' }] }] })],
    ['des critères qui ne sont pas un booléen', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [{ status: 'open', at: 0, hasAcceptanceCriteria: 1 }], dependencies: [] }] })],
    ['une dépendance sans cible', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [], dependencies: [{ type: 'blocks', addedAt: 0 }] }] })],
    ['des labels qui ne sont pas des textes', (kept) => ({ ...kept, tickets: [{ id: 'p-1', type: 'task', statusSnapshots: [], dependencies: [], labels: [1] }] })],
    ['un Statut de relais inconnu', (kept) => ({ ...kept, declaredStatuses: { handoff: ['in_limbo'], others: [] } })],
    ['une catégorie inconnue', (kept) => ({ ...kept, declaredStatuses: { handoff: [], others: [{ name: 'qa', category: 'later' }] } })],
    ['des statuts déclarés sans leurs autres statuts', (kept) => ({ ...kept, declaredStatuses: { handoff: [] } })],
  ])('%s', async (_what, change) => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);
    expect(await cache.read(BASE, 'h1')).toBeDefined();

    tamper(change);

    expect(await cache.read(BASE, 'h1')).toBeUndefined();
  });

  it('un fichier tronqué', async () => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);
    const file = onlyFile();
    writeFileSync(file, readFileSync(file, 'utf8').slice(0, 40));

    expect(await cache.read(BASE, 'h1')).toBeUndefined();
  });

  it('un lien symbolique à la place du fichier n’est pas suivi, même vers un historique valide', async () => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);
    const file = onlyFile();
    const elsewhere = join(scratchDir('bdesk-history-cache-elsewhere-'), 'gardé.json');
    copyFileSync(file, elsewhere);
    rmSync(file);
    symlinkSync(elsewhere, file);

    expect(await cache.read(BASE, 'h1')).toBeUndefined();
  });

  it('un tube nommé à la place du fichier ne retient pas la lecture', async () => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);
    const file = onlyFile();
    rmSync(file);
    execFileSync('mkfifo', [file]);

    expect(await cache.read(BASE, 'h1')).toBeUndefined();
  });

  it('et l’écriture suivante le répare', async () => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);
    writeFileSync(onlyFile(), 'pas du JSON');

    cache.write(BASE, 'h1', sample(), LATEST);

    expect(await cache.read(BASE, 'h1')).toStrictEqual(sample());
  });
});

describe('une écriture impossible ne casse rien', () => {
  it('une date invalide : rien n’est gardé, et ce qui l’était reste', async () => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);

    cache.write(BASE, 'h2', [{ id: 'p-1', type: 'task', statusSnapshots: [{ status: 'open', at: new Date(Number.NaN) }], dependencies: [] }], LATEST);

    expect(await cache.read(BASE, 'h2')).toBeUndefined();
    expect(await cache.read(BASE, 'h1')).toStrictEqual(sample());
  });

  it('une date du commit le plus tardif invalide : rien n’est gardé', () => {
    const cache = createHistoryCache(directory);

    expect(() => cache.write(BASE, 'h1', sample(), new Date(Number.NaN))).not.toThrow();

    expect(readdirSync(directory)).toEqual([]);
  });

  // Un dossier à la place du fichier : le renommage échoue quel que soit l'utilisateur (un dossier en lecture seule, lui, reste inscriptible sous root).
  it('un fichier qui ne peut pas être remplacé : l’écriture est ignorée, sans fichier temporaire laissé', async () => {
    const cache = createHistoryCache(directory);
    cache.write(BASE, 'h1', sample(), LATEST);
    const file = onlyFile();
    rmSync(file);
    mkdirSync(file);
    writeFileSync(join(file, 'occupé'), '');

    expect(() => cache.write(BASE, 'h2', sample(), LATEST)).not.toThrow();

    expect(readdirSync(directory)).toEqual([expect.stringMatching(/^[0-9a-f]{32}\.json$/)]);
    expect(await cache.read(BASE, 'h2')).toBeUndefined();
  });

  it('un dossier retiré après coup (les caches vidés pendant que l’app tourne) : l’écriture est ignorée, la lecture ne rend rien', async () => {
    const cache = createHistoryCache(directory);
    rmSync(directory, { recursive: true });

    expect(() => cache.write(BASE, 'h1', sample(), LATEST)).not.toThrow();
    expect(await cache.read(BASE, 'h1')).toBeUndefined();
  });
});

describe('le dossier du cache', () => {
  it('est créé avec ses parents, réservé à son propriétaire', () => {
    const nested = join(scratchDir('bdesk-history-cache-nested-'), 'a', 'b', 'history');

    createHistoryCache(nested);

    expect(statSync(nested).mode & 0o777).toBe(0o700);
  });

  it('est refermé s’il était ouvert aux autres', () => {
    mkdirSync(directory, { mode: 0o755 });
    chmodSync(directory, 0o755);

    createHistoryCache(directory);

    expect(statSync(directory).mode & 0o777).toBe(0o700);
  });

  it('n’est pas un lien symbolique : le cache refuse de s’y installer', () => {
    const target = scratchDir('bdesk-history-cache-target-');
    symlinkSync(target, directory);

    expect(() => createHistoryCache(directory)).toThrow(/n'est pas un vrai dossier/);
    expect(readdirSync(target)).toEqual([]);
  });

  it('n’est pas un fichier', () => {
    writeFileSync(directory, '');

    expect(() => createHistoryCache(directory)).toThrow();
  });

  it('est, par défaut, sous le dossier des caches de l’utilisateur, à part de sa configuration', () => {
    expect(defaultHistoryCacheDirectory('/home/tom')).toBe('/home/tom/.cache/throughline/history');
  });
});
