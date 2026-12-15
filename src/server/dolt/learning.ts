import { ABANDON_LINK_TYPES, DECLINED_LABEL } from '../../domain/abandon';
import { analyzeLearning, type Learning, type TicketTrace } from '../../domain/learning';
import { parseLearning } from '../../domain/learning-input';
import { isMeasured } from '../../domain/measured';
import { type DoltDatabase, DoltQueryError, parseDoltDate, parseDoltInteger, queryAll, type Row, sqlString, withOptions } from './client';
import { ascendingDates } from './commit-dates';
import { COMMITS_SQL, LINEAGE } from './history';
import { asText, ISSUES_WITH_METADATA, LEARNING, LEARNING_KIND } from './reader';

const episodeSql = (id: string) => `
  select id, issue_type, hashof('HEAD') as head, ${LEARNING_KIND} as learning_kind,
         case when json_type(${LEARNING}) = 'OBJECT' then ${LEARNING} end as learning
    from ${ISSUES_WITH_METADATA} where issue_type = 'epic' and id = ${sqlString(id)}`;

/**
 * Une lecture de la lignée pour l'Epic et toutes les références locales distinctes, dans une seule transaction (ADR 0001 et 0003).
 * De la clé, l'historique ne lit que la présence. Du ticket, il faut aussi le type à la clôture et la continuité des statuts :
 * une création déjà fermée ou une recréation ne prouve aucune Transition. Ne jamais recourir aux dates de la fiche.
 */
export function learningHistorySql(epicId: string, references: string[]): string[] {
  const epic = sqlString(epicId);
  const tickets = references.map(sqlString).join(', ');
  const sqls = [
    COMMITS_SQL,
    `${LINEAGE}
     select h.id, h.status, h.issue_type, ln.seq, case when h.id = ${epic} then ${LEARNING_KIND} end as learning_kind
       from dolt_history_issues h join lineage ln on ln.commit_hash = h.commit_hash
      where h.id in (${[epic, ...references.map(sqlString)].join(', ')}) order by ln.seq`,
  ];
  // Une migration peut rendre une colonne de l'ancien schéma NULL dans dolt_history_*. Garder ces lignes pour repérer les trous.
  if (tickets) sqls.push(
    `${LINEAGE}
     select h.issue_id, h.label, ln.seq from dolt_history_labels h join lineage ln on ln.commit_hash = h.commit_hash
      where (h.issue_id in (${tickets}) or h.issue_id is null) and (h.label = ${sqlString(DECLINED_LABEL)} or h.label is null)`,
    `${LINEAGE}
     select h.issue_id, h.type, ln.seq from dolt_history_dependencies h join lineage ln on ln.commit_hash = h.commit_hash
      where (h.issue_id in (${tickets}) or h.issue_id is null) and (h.type in (${ABANDON_LINK_TYPES.map(sqlString).join(', ')}) or h.type is null)`,
  );
  return sqls;
}

interface Snapshot {
  status: string;
  type: string;
  hasLearning: boolean;
  declined: boolean;
  dropped: boolean;
  unknownCause?: boolean;
}

/**
 * Plus exigeant que la règle au Dernier commit (ADR 0008) : la même cause doit être attestée depuis la clôture.
 * Un label arrivé après coup suffit au tableau, mais ne date pas un Renoncement. Une cause incertaine laisse la date de
 * clôture comme borne pour le bilan. Un trou dans les statuts ou une horloge corrigée ne permettent même pas de la dater.
 */
function transition(id: string, rows: Snapshot[], dates: (Date | undefined)[], unknownIds: ReadonlySet<number>): TicketTrace | undefined {
  const head = rows[0];
  if (!head || head.status !== 'closed') return;
  let kind: TicketTrace['kind'] = head.declined ? 'declined_ticket' : 'delivered_ticket';
  for (const [index, row] of rows.entries()) {
    if (!row || !row.status) return;
    if (row.status !== 'closed') {
      const at = dates[index - 1];
      if (at) return { id, kind, at: at.getTime() };
      return;
    }
    if (unknownIds.has(index) || row.unknownCause || !row.type || !isMeasured(row) || row.dropped || row.declined !== head.declined) kind = undefined;
  }
}

function checkHistory(epicId: string, head: string, [log = [], records = [], labels = [], links = []]: Row[][], now: number) {
  const traces: TicketTrace[] = [];
  // Un nouveau commit entre la lecture de la clé et celle de l'historique ne doit pas confirmer une déclaration devenue caduque.
  if (!head || log.at(-1)?.commit_hash !== head) return { traces };
  const commits = log.map(({ date }) => ({ at: parseDoltDate(date) }));
  // La Chronologie corrige certaines horloges. Une date corrigée ne vérifie pas un instant précis.
  const dates = ascendingDates(commits, new Date(now)).map((commit, i) => commit === commits[i] ? commit.at : undefined).reverse();
  const byId = new Map<string, Snapshot[]>();
  for (const row of records) {
    const id = asText(row.id);
    const seq = parseDoltInteger(row.seq, 'seq');
    if (seq === undefined) continue;
    const rows = byId.get(id) ?? [];
    rows[seq] = { status: asText(row.status), type: asText(row.issue_type), hasLearning: row.learning_kind != null, declined: false, dropped: false };
    byId.set(id, rows);
  }
  // Sans identifiant, chaque ticket fermé à ce commit est concerné. Les clôtures ultérieures restent vérifiables.
  const unknownIds = new Set<number>();
  function mark(row: Row, cause: 'declined' | 'dropped' | 'unknownCause') {
    const seq = parseDoltInteger(row.seq, 'seq');
    if (seq === undefined) return;
    if (row.issue_id == null) {
      unknownIds.add(seq);
      return;
    }
    const snapshot = byId.get(asText(row.issue_id))?.[seq];
    if (snapshot) snapshot[cause] = true;
  }
  for (const row of labels) {
    if (row.label == null) mark(row, 'unknownCause');
    else if (row.label === DECLINED_LABEL) mark(row, 'declined');
  }
  for (const row of links) {
    if (row.type == null) mark(row, 'unknownCause');
    else if (ABANDON_LINK_TYPES.includes(asText(row.type))) mark(row, 'dropped');
  }
  let firstRecordedAt: string | undefined;
  for (const [index, row] of (byId.get(epicId) ?? []).entries()) {
    if (!row || row.type !== 'epic') break;
    if (row.hasLearning) firstRecordedAt = dates[index]?.toISOString();
  }
  for (const [id, rows] of byId) {
    const trace = transition(id, rows, dates, unknownIds);
    if (trace) traces.push(trace);
  }
  return { traces, firstRecordedAt };
}

/** undefined pour une Epic inconnue, null en l'absence de la clé. Une histoire indisponible n'efface pas les déclarations. */
export async function readLearning(db: DoltDatabase, id: string, now = Date.now()): Promise<Learning | null | undefined> {
  const [row] = await db.query(episodeSql(id));
  // La collation du Projet peut ignorer la casse ou les accents.
  if (row?.id !== id || row.issue_type !== 'epic') return undefined;
  if (row.learning_kind == null) return null;
  // Dolt seul tranche le type. Dans les fichiers, l'objet arrive déjà décodé, derrière un serveur sous forme de texte.
  // json_unquote sur un objet déferait aussi les échappements de ses textes, notamment les sauts de ligne.
  const input = parseLearning(row.learning_kind === 'OBJECT' ? row.learning : undefined);
  if (!input.episodes.length) return analyzeLearning(input, now);
  const local = new Set<string>();
  for (const { changes } of input.episodes) {
    for (const { kind, basis, reference } of changes) {
      if (basis === 'history' && (kind === 'declined_ticket' || kind === 'delivered_ticket') && reference && /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,254}$/u.test(reference)) local.add(reference);
    }
  }
  try {
    const rows = await queryAll(withOptions(db, { lane: 'analysis' }), learningHistorySql(id, [...local]));
    const { traces, firstRecordedAt } = checkHistory(id, asText(row.head), rows, now);
    return { ...analyzeLearning(input, now, traces), firstRecordedAt };
  } catch (error) {
    if (!(error instanceof DoltQueryError)) throw error; // notamment l'abandon du demandeur
    return analyzeLearning(input, now);
  }
}
