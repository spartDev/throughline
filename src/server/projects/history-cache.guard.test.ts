import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { type DoltDatabase, DoltQueryError, type Row } from '../dolt/client';
import { readHistory } from '../dolt/history';
import { HISTORY_CACHE_VERSION } from './history-cache';

/**
 * Le garde de `HISTORY_CACHE_VERSION` (ADR 0022). Le cache de l'historique rend, d'un lancement à l'autre, ce que le lecteur a rendu un jour pour un
 * Dernier commit : si le lecteur change (une requête, l'assemblage), ce qui est déjà gardé reste celui de l'ancienne lecture, et seule la version du
 * cache le fait relire. Ce test rejoue le lecteur sur une base factice fixe et compare, à une empreinte notée ici, les requêtes qu'il envoie et ce qu'il
 * en rend. L'empreinte change dès que l'un ou l'autre change : c'est le moment de monter la version.
 *
 * C'est un rappel, pas une preuve : il ne voit que ce que cette base factice fait parcourir au lecteur (le schéma courant, puis une base sans la colonne
 * des critères d'acceptation ; une date de commit à corriger, un statut dont le commit manque à la lignée, deux dépendances nées au même commit). Il ne
 * voit pas les époques d'un schéma de dépendances migré, ni l'ordre de ses colonnes de cible, ni une règle que cette base n'exerce pas. Un changement
 * du lecteur qu'il ne voit pas demande la même montée.
 */
const PINNED = { version: 2, digest: '1e94a2ded43b3351e2a2436eb4aab132a11836f8bdcf67665870970f7e93570b' };

/** La lignée : l'horloge a reculé à c2, daté avant c1 (`ascendingDates` le ramène à la date de c1). */
const LOG = [
  { commit_hash: 'c0', date: '2026-10-01 10:00:00.000' },
  { commit_hash: 'c1', date: '2026-10-02 10:00:00.000' },
  { commit_hash: 'c2', date: '2026-10-01 12:00:00.000' },
  { commit_hash: 'c3', date: '2026-10-04 10:00:00.000' },
];

/**
 * Une base factice fixe : deux vies pour `p-3` (recréé à c3), un Blocage retiré, deux dépendances nées au même commit (rendues dans l'ordre de leur
 * cible, pas de leur lecture), un lien d'Abandon daté, un statut posé par un commit que la lignée ne connaît pas (c9), le label du Renoncement, des
 * statuts déclarés.
 */
function fixedBase({ criteria }: { criteria: boolean }): DoltDatabase & { queries: string[] } {
  const queries: string[] = [];
  const rows = (sql: string): Row[] => {
    if (/^select id, issue_type from issues /.test(sql)) return [{ id: 'p-1', issue_type: 'task' }, { id: 'p-2', issue_type: 'epic' }, { id: 'p-3', issue_type: 'bug' }];
    if (/lag\(/.test(sql)) {
      if (!criteria && sql.includes('acceptance_criteria')) throw new DoltQueryError({ code: 'head-unreadable', params: { path: '/projet' } }, '/projet');
      const has = (value: number) => (criteria ? { has_criteria: value } : {});
      return [
        { id: 'p-1', status: 'open', changed_at: LOG[0]?.date, restart: 1, commit_hash: 'c0', ...has(0) },
        { id: 'p-1', status: 'in_review', changed_at: LOG[1]?.date, restart: 0, commit_hash: 'c1', ...has(1) },
        { id: 'p-1', status: 'closed', changed_at: LOG[2]?.date, restart: 0, commit_hash: 'c2', ...has(1) },
        { id: 'p-2', status: 'open', changed_at: LOG[0]?.date, restart: 1, commit_hash: 'c0' },
        { id: 'p-2', status: 'in_progress', changed_at: '2026-10-04 12:00:00.000', restart: 0, commit_hash: 'c9' },
        { id: 'p-3', status: 'open', changed_at: LOG[0]?.date, restart: 1, commit_hash: 'c0', ...has(0) },
        { id: 'p-3', status: 'closed', changed_at: LOG[3]?.date, restart: 1, commit_hash: 'c3', ...has(0) },
      ];
    }
    if (/select l\.commit_hash/.test(sql)) return LOG;
    if (sql === 'show columns from dolt_history_issues') return ['id', 'status', 'issue_type', 'commit_hash'].map((Field) => ({ Field, Type: 'text' }));
    if (sql === 'show columns from dolt_history_dependencies') {
      return ['issue_id', 'type', 'depends_on_issue_id', 'created_at', 'commit_hash'].map((Field) => ({ Field, Type: 'varchar(64)' }));
    }
    if (/^select .* from dolt_history_dependencies$/s.test(sql)) {
      return [
        { commit_hash: 'c1', issue_id: 'p-1', depends_on_issue_id: 'p-3', type: 'related' },
        { commit_hash: 'c1', issue_id: 'p-1', depends_on_issue_id: 'p-2', type: 'blocks' },
        { commit_hash: 'c2', issue_id: 'p-1', depends_on_issue_id: 'p-2', type: 'blocks' },
        { commit_hash: 'c0', issue_id: 'p-3', depends_on_issue_id: 'p-1', type: 'blocks' },
        { commit_hash: 'c3', issue_id: 'p-3', depends_on_issue_id: 'p-1', type: 'duplicates', created_at: '2026-10-03 23:00:00.000' },
      ];
    }
    if (/^select issue_id, label from labels /.test(sql)) return [{ issue_id: 'p-3', label: 'declined' }];
    if (/^select `value` from config /.test(sql)) return [{ value: 'in_review:wip, qa:wip, parked' }];
    throw new Error(`requête inattendue : ${sql}`);
  };
  return {
    dir: '/projet',
    queries,
    async query(sql) {
      queries.push(sql);
      return rows(sql);
    },
  };
}

it('le lecteur de l’historique n’a pas changé sans que la version du cache monte', async () => {
  const seen: unknown[] = [];
  for (const criteria of [true, false]) {
    const db = fixedBase({ criteria });
    const { history, boundToReadTime, latestCommitAt } = await readHistory(db, { now: () => new Date('2026-10-12T12:00:00Z') });
    seen.push({ queries: [...db.queries].sort(), history: [...history], declaredStatuses: history.declaredStatuses, boundToReadTime, latestCommitAt });
  }
  const digest = createHash('sha256').update(JSON.stringify(seen)).digest('hex');

  expect(
    { version: HISTORY_CACHE_VERSION, digest },
    'Ce que rend le lecteur de l’historique (dolt/history.ts) a changé. Montez HISTORY_CACHE_VERSION (projects/history-cache.ts), sans quoi les historiques déjà ' +
      'gardés sur disque resteraient ceux de l’ancienne lecture, puis notez ici la nouvelle version et la nouvelle empreinte (PINNED).',
  ).toEqual(PINNED);
});
