import { ABANDON_LINK_TYPES, DECLINED_LABEL } from '../../domain/abandon';
import type { BriefLearning } from '../../domain/brief';
import { analyzeLearning, type TicketTrace } from '../../domain/learning';
import { collectHistoryReferences, parseLearning, type LearningInput } from '../../domain/learning-input';
import { isMeasured } from '../../domain/measured';
import { assessTargetOutcome } from '../../domain/outcomes';
import type { LearningResponse, ProjectOutcomesResponse } from '../../shared/api';
import { type DoltDatabase, DoltQueryError, parseDoltDate, parseDoltInteger, queryAll, type Row, sqlString } from './client';
import { ascendingDates } from './commit-dates';
import { COMMITS_SQL, LINEAGE } from './history';
import { asText, AT_HEAD, issuesWithMetadata, LEARNING, LEARNING_KIND, TARGET_OUTCOME } from './reader';

// Le Bilan et le Brief n'ont pas besoin des cibles. L'Epic et le suivi lisent au même instant la cible et ses épisodes.
const episodeSql = (id?: string, targets = id !== undefined) => `
  select id, ${id === undefined ? 'title,' : ''} ${targets ? `status, ${TARGET_OUTCOME} as outcome,` : ''}
         issue_type, hashof('HEAD') as head, ${LEARNING_KIND} as learning_kind,
         case when json_type(${LEARNING}) = 'OBJECT' then ${LEARNING} end as learning
    from ${issuesWithMetadata(targets)}
   where issue_type = 'epic' ${targets && id === undefined ? `and ${TARGET_OUTCOME} is not null` : ''}
         ${id === undefined ? 'order by id' : `and id = ${sqlString(id)}`}`;

/** Le direct peut avoir vu un commit postérieur au scan. Retrouver alors le préfixe au même HEAD que les Epics,
 * dans leur unique requête. La ligne du préfixe reste présente sans Epic, et réciproquement. Comme pour metadata,
 * une colonne absente de l'ancien schéma vaut NULL. */
const EPISODES_WITH_PREFIX = `
  select p.project_prefix, e.* from
    (select (select \`value\` from config ${AT_HEAD} natural left join (select null as \`key\`, null as \`value\`) as absent
              where \`key\` = 'issue_prefix' limit 1) as project_prefix) p
    left join (${episodeSql()}) e on 1 = 1 order by e.id`;

/**
 * Une lecture de la lignée pour l'Epic et toutes les références locales distinctes, dans une seule transaction (ADR 0001 et 0003).
 * De la clé, l'historique ne lit que la présence. Du ticket, il faut aussi le type à la clôture et la continuité des statuts :
 * une création déjà fermée ou une recréation ne prouve aucune Transition. Ne jamais recourir aux dates de la fiche.
 */
export function learningHistorySql(epicId: string | undefined, references: string[], closures: string[] = []): string[] {
  // La première présence de la clé n'est utile que sur la page Epic. Le bilan ne relit que les tickets cités.
  const ids = epicId === undefined ? [...new Set([...closures, ...references])] : [epicId, ...references];
  const presence = epicId === undefined ? '' : `, case when h.id = ${sqlString(epicId)} then ${LEARNING_KIND} end as learning_kind`;
  const tickets = references.map(sqlString).join(', ');
  // Fixer aussi le schéma de l’historique à HEAD. Un index du schéma de travail peut
  // masquer des lignes après une migration locale ; BINARY impose la comparaison exacte.
  const sqls = [
    COMMITS_SQL,
    `${LINEAGE}
     select h.id, h.status, h.issue_type, ln.seq${presence}
       from dolt_history_issues ${AT_HEAD} h join lineage ln on ln.commit_hash = h.commit_hash
      where binary h.id in (${ids.map(sqlString).join(', ')}) order by ln.seq`,
  ];
  // Une migration peut rendre une colonne de l'ancien schéma NULL dans dolt_history_*. Garder ces lignes pour repérer les trous.
  if (tickets) sqls.push(
    `${LINEAGE}
     select h.issue_id, h.label, ln.seq from dolt_history_labels ${AT_HEAD} h join lineage ln on ln.commit_hash = h.commit_hash
      where (h.issue_id in (${tickets}) or h.issue_id is null) and (h.label = ${sqlString(DECLINED_LABEL)} or h.label is null)`,
    `${LINEAGE}
     select h.issue_id, h.type, ln.seq from dolt_history_dependencies ${AT_HEAD} h join lineage ln on ln.commit_hash = h.commit_hash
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
function transition(id: string, rows: Snapshot[], dates: (Date | undefined)[], unknownIds: ReadonlySet<number>) {
  const head = rows[0];
  if (!head || head.status !== 'closed') return;
  let kind: TicketTrace['kind'] = head.declined ? 'declined_ticket' : 'delivered_ticket';
  let epic = true;
  for (const [index, row] of rows.entries()) {
    if (!row?.status.trim()) return;
    epic &&= row.type === 'epic';
    if (row.status !== 'closed') {
      const at = dates[index - 1];
      if (at) return { epic, trace: { id, kind, at: at.getTime() } };
      return;
    }
    if (unknownIds.has(index) || row.unknownCause || !row.type || !isMeasured(row) || row.dropped || row.declined !== head.declined) kind = undefined;
  }
}

function checkHistory(epicId: string | undefined, head: string, [log = [], records = [], labels = [], links = []]: Row[][], now: number) {
  const traces = new Map<string, TicketTrace>();
  // Un nouveau commit entre la lecture de la clé et celle de l'historique ne doit pas confirmer une déclaration devenue caduque.
  if (!head || log.at(-1)?.commit_hash !== head) return { traces, historyUnavailable: true as const };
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
  for (const [index, row] of (epicId === undefined ? [] : byId.get(epicId) ?? []).entries()) {
    if (!row || row.type !== 'epic') break;
    if (row.hasLearning) firstRecordedAt = dates[index]?.toISOString();
  }
  const undatedClosures: string[] = [];
  const epicClosures = new Map<string, number>();
  for (const [id, rows] of byId) {
    const closure = transition(id, rows, dates, unknownIds);
    if (closure) {
      traces.set(id, closure.trace);
      if (closure.epic) epicClosures.set(id, closure.trace.at);
    }
    else if (rows[0]?.status === 'closed') undatedClosures.push(id);
  }
  return { traces, firstRecordedAt, undatedClosures, epicClosures };
}

function inputOf(row: Row): LearningInput {
  // Dolt seul tranche le type. Dans les fichiers, l'objet arrive déjà décodé, derrière un serveur sous forme de texte.
  // json_unquote sur un objet déferait aussi les échappements de ses textes, notamment les sauts de ligne.
  return parseLearning(row.learning_kind === 'OBJECT' ? row.learning : undefined);
}

/** Une histoire indisponible n'efface pas les déclarations. L'abandon du demandeur remonte au service. */
async function verify(db: DoltDatabase, id: string | undefined, head: string, local: Set<string>, now: number, closures?: string[]) {
  try {
    const rows = await queryAll(db, learningHistorySql(id, [...local], closures), { lane: 'analysis' });
    return checkHistory(id, head, rows, now);
  } catch (error) {
    if (!(error instanceof DoltQueryError)) throw error;
    return { traces: new Map<string, TicketTrace>(), historyUnavailable: true as const };
  }
}

/** Une clôture lue pour dater une Epic ou vérifier une autre Epic ne peut servir de preuve
 * qu’en cas de référence admissible et identique dans l’apprentissage examiné. */
function tracesFor(references: Set<string>, traces?: Map<string, TicketTrace>) {
  return [...references].flatMap((id) => traces?.get(id) ?? []);
}

/** undefined pour une Epic inconnue, null en l'absence de la clé. Une histoire indisponible n'efface pas les déclarations. */
export async function readLearning(db: DoltDatabase, id: string, now = Date.now()): Promise<LearningResponse['learning'] | undefined> {
  const [row] = await db.query(episodeSql(id));
  // La collation du Projet peut ignorer la casse ou les accents.
  if (row?.id !== id || row.issue_type !== 'epic') return undefined;
  if (row.learning_kind == null) return null;
  const input = inputOf(row);
  if (input.invalid && !input.episodes.length) return analyzeLearning(input, now);
  const local = new Set<string>();
  collectHistoryReferences(input, local);
  const history = input.episodes.length ? await verify(db, id, asText(row.head), local, now) : undefined;
  const learning = analyzeLearning(input, now, tracesFor(local, history?.traces));
  const outcome = assessTargetOutcome(asText(row.outcome), asText(row.status), learning, history?.epicClosures?.get(id));
  return { ...learning, firstRecordedAt: history?.firstRecordedAt, outcome, historyUnavailable: history?.historyUnavailable };
}

/** ADR 0019. Une seule photographie, y compris les Epics sans apprentissage, puis au plus une
 * vérification de lignée pour toutes les références et les dates de clôture qui datent un bilan. */
export async function readProjectOutcomes(db: DoltDatabase, now = Date.now()): Promise<ProjectOutcomesResponse> {
  const rows = await db.query(episodeSql(undefined, true), { lane: 'analysis' });
  const local = new Set<string>();
  const closures: string[] = [];
  const epics = rows.flatMap((row) => {
    const target = asText(row.outcome).trim();
    if (row.issue_type !== 'epic' || !target) return [];
    const id = asText(row.id);
    const status = asText(row.status);
    const input = row.learning_kind == null ? undefined : inputOf(row);
    const references = new Set<string>();
    if (input?.episodes.some((episode) => episode.followUp?.observedAt)) {
      collectHistoryReferences(input, references);
      for (const reference of references) local.add(reference);
      if (status === 'closed' && !id.includes('\0')) closures.push(id);
    }
    return [{ id, title: asText(row.title), status, target, input, references }];
  });
  const history = local.size || closures.length ? await verify(db, undefined, asText(rows[0]?.head), local, now, closures) : undefined;
  return {
    rows: epics.map(({ id, title, status, target, input, references }) => {
      const learning = input && analyzeLearning(input, now, tracesFor(references, history?.traces));
      return { id, title, ...assessTargetOutcome(target, status, learning, history?.epicClosures?.get(id))! };
    }),
    historyUnavailable: history?.historyUnavailable,
  };
}

/** Une seule lecture des Epics, titre compris. La semaine et les âges sont calculés dans le navigateur. */
export async function readProjectLearning(db: DoltDatabase, now = Date.now(), withPrefix = false): Promise<BriefLearning & { prefixAtHead?: string }> {
  const result = await db.query(withPrefix ? EPISODES_WITH_PREFIX : episodeSql(), { lane: 'analysis' });
  const rows = result.filter((row) => row.issue_type === 'epic');
  const local = new Set<string>();
  const epics = rows.flatMap((row) => {
    if (row.learning_kind == null) return [];
    const input = inputOf(row);
    collectHistoryReferences(input, local);
    return [{ id: asText(row.id), title: asText(row.title), input }];
  });
  const data: BriefLearning = { epics, epicCount: rows.length, traces: [] };
  if (local.size) {
    const { traces, historyUnavailable, undatedClosures } = await verify(db, undefined, asText(rows[0]?.head), local, now);
    // Une collation insensible à la casse peut avoir trouvé d'autres tickets. Seuls les identifiants exacts sortent.
    data.traces = [...traces.values()].filter((trace) => local.has(trace.id));
    const undated = undatedClosures?.filter((id) => local.has(id));
    if (undated?.length) data.undatedClosures = new Set(undated);
    if (historyUnavailable) data.historyUnavailable = true;
  }
  return withPrefix ? { ...data, prefixAtHead: asText(result[0]?.project_prefix) } : data;
}
