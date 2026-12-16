import type { EpicProgress, TreeNode } from '../../domain/epics';
import type { DeclaredStatuses, Issue, IssueGate } from '../data/types';
import { useT } from '../i18n';
import type { ColumnId } from '../kanban/columns';
import { cx } from '../lib/cx';
import { ChildRow } from './ChildRow';

/** Au-delà de ce niveau l'arborescence ne se décale plus : un arbre profond ne déborde pas d'un écran de téléphone. */
const MAX_INDENT = 5;

/**
 * Les Enfants d'une Epic en arbre, à tous les niveaux : chaque ticket sous son parent, avec sa colonne écrite sur sa ligne
 * (rien ne les groupe ici). Une liste dans une liste, donc lue comme telle par les lecteurs d'écran : « liste de 3 éléments »,
 * puis la sous-liste de chacun. Les niveaux se voient à un filet et un retrait ; le DOM garde la structure même quand le retrait
 * cesse de croître. `declared` : les statuts que le Projet déclare, pour écrire la colonne de chaque ligne comme le tableau la range ;
 * `columns` : les colonnes du tableau du Projet, qui donnent la largeur de cette colonne sur chaque ligne (`childColumnWidth`) ; `gateOf` : ce qu'attend un
 * ticket du Projet quand c'est une Barrière (`ChildRow`).
 */
export function Tree({
  nodes,
  projectId,
  now,
  progressOf,
  gateOf,
  declared,
  columns,
  depth = 0,
}: {
  nodes: TreeNode<Issue>[];
  projectId: string;
  now: number;
  progressOf: (epicId: string) => EpicProgress;
  gateOf: (id: string) => IssueGate | undefined;
  declared: DeclaredStatuses;
  columns: readonly ColumnId[];
  depth?: number;
}) {
  const treeList = useT().epics.children.treeList;
  return (
    <ul aria-label={depth === 0 ? treeList : undefined} className={cx(
      'flex min-w-0 flex-col',
      depth === 0 && 'divide-y divide-line rounded-2xl border border-line bg-panel px-4 py-2 shadow-panel',
      depth > 0 && depth <= MAX_INDENT && 'ml-1.5 border-l border-line-strong pl-1.5 sm:ml-2.5 sm:pl-2',
    )}>
      {nodes.map(({ ticket, children }) => (
        <li key={ticket.id} className="min-w-0">
          <ChildRow
            issue={ticket}
            projectId={projectId}
            now={now}
            gateOf={gateOf}
            showColumn
            declared={declared}
            columns={columns}
            nested={ticket.type === 'epic' ? progressOf(ticket.id) : undefined}
          />
          {children.length > 0 ? (
            <Tree nodes={children} projectId={projectId} now={now} progressOf={progressOf} gateOf={gateOf} declared={declared} columns={columns} depth={depth + 1} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}
