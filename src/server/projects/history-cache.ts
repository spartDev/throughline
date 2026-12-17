import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DependencyHistory, StatusSnapshot, TicketHistory } from '../../domain/flow';
import { isHandoffStatus, STATUS_CATEGORIES } from '../../domain/statuses';
import type { CustomStatus, DeclaredStatuses, HandoffStatus, StatusCategory } from '../../shared/api';
import type { ProjectHistory } from '../dolt/history';
import { ensurePrivateDir, writeFileAtomically } from '../private-files';

/**
 * La version de ce que le cache garde : la forme du fichier, et ce que la lecture de l'historique rend pour une même base (`readHistory`,
 * `dolt/history.ts`). Un fichier d'une autre version n'est pas lu, et le Projet est relu. À monter dès que l'une ou l'autre change : une requête
 * du lecteur, son assemblage, un champ de `TicketHistory`. Sans cela, un historique gardé par l'ancienne lecture serait servi jusqu'au commit
 * suivant de son Projet, donc indéfiniment pour un Projet qui ne bouge plus. `history-cache.guard.test.ts` le rappelle : il échoue quand le lecteur
 * change ce qu'il rend pour sa base factice, pas pour toute base (un changement qu'il ne voit pas demande la même montée).
 *
 * 2 : le lecteur rend le rang des statuts et des liens à date égale (`order`, `addedOrder`, `removedOrder`, ADR 0020), que celui de la version 1
 * ne rendait pas.
 */
export const HISTORY_CACHE_VERSION = 2;

/**
 * L'historique des Projets gardé sur disque d'un lancement à l'autre (ADR 0022). Lire l'historique d'un Projet coûte des secondes et ne dépend que
 * de son Dernier commit ; le cache en mémoire des métriques et de la Chronologie repartait de rien à chaque lancement, et chacun relisait pour lui.
 *
 * Un fichier par base, celui du dernier Dernier commit gardé : un commit de plus remplace le fichier, au lieu d'en ajouter un. Il n'est rendu que pour
 * la base et le Dernier commit qu'il nomme. Le hash d'un commit Dolt dit tout son contenu et toute son ascendance : à hash égal, l'historique est le
 * même, sauf ce que `ProjectService.histories` écarte avant de garder (un commit arrivé pendant la lecture, une date qui dépend de l'horloge).
 *
 * Il n'est rendu, aussi, qu'à partir de la date du commit le plus tardif de la lignée (`HistoryReading.latestCommitAt`), que le fichier porte. Avant
 * elle, une lecture de la base ramènerait les commits datés après son instant au plus à cet instant : ce qui est gardé ne serait pas ce qu'elle
 * rend. Cela n'arrive que si l'horloge a reculé depuis l'écriture (une horloge en avance, puis remise à l'heure) ; le Projet est alors relu, comme
 * sans cache. Un fichier sans cette date ne se relit pas.
 *
 * C'est un confort, jamais une source : un fichier absent, illisible, d'une autre version ou d'une autre forme vaut une absence, et le Projet est
 * relu ; une écriture qui échoue est ignorée. Supprimer le dossier ne perd rien. Il ne contient que ce que rend le lecteur : identifiants, types,
 * statuts datés et dépendances des tickets, label du Renoncement, statuts déclarés ; aucun titre ni texte de ticket.
 */
export interface HistoryCache {
  /**
   * L'historique gardé pour cette base à ce Dernier commit ; `undefined` quand il n'y en a pas, qu'il ne se relit pas, ou que l'horloge n'a pas
   * atteint la date de son commit le plus tardif. Ne lève jamais.
   */
  read(databasePath: string, head: string): Promise<ProjectHistory | undefined>;
  /**
   * Garde l'historique de cette base à ce Dernier commit, à la place du précédent, avec la date du commit le plus tardif de sa lignée
   * (`HistoryReading.latestCommitAt`). Ne lève jamais : sans écriture, le Projet sera relu.
   */
  write(databasePath: string, head: string, history: ProjectHistory, latestCommitAt: Date): void;
}

export interface HistoryCacheOptions {
  /** L'instant présent (défaut : l'horloge de la machine) : un historique n'est pas rendu avant la date de son commit le plus tardif. */
  now?: () => Date;
}

/** Le dossier du cache de l'historique : à côté de la configuration (`~/.config/throughline`), sous le dossier des caches de l'utilisateur. */
export function defaultHistoryCacheDirectory(home = homedir()): string {
  return join(home, '.cache', 'throughline', 'history');
}

/**
 * Le cache de l'historique dans `directory`, créé s'il manque et réservé à son propriétaire (0700). Lève s'il ne peut pas l'être (un lien
 * symbolique, le dossier d'un autre utilisateur, un parent où l'on ne peut pas le créer) : l'appelant s'en passe et le dit (`cli.ts`). Un dossier
 * qui existe mais refuse ensuite les écritures (disque plein, volume en lecture seule) ne se voit pas ici : rien n'est gardé, sans un mot.
 */
export function createHistoryCache(directory: string, { now = () => new Date() }: HistoryCacheOptions = {}): HistoryCache {
  ensurePrivateDir(directory);
  // Le nom du fichier ne dit rien du chemin de la base, et tient dans tout système de fichiers ; le fichier, lui, nomme la base (`database`).
  const fileOf = (databasePath: string) => join(directory, `${createHash('sha256').update(databasePath).digest('hex').slice(0, 32)}.json`);

  return {
    async read(databasePath, head) {
      try {
        const file = fileOf(databasePath);
        // Un vrai fichier seulement, comme `writeFileAtomically` : un lien symbolique n'est pas suivi, et un tube nommé ne ferait jamais rendre la main.
        if (!(await lstat(file)).isFile()) return undefined;
        const kept = fields(JSON.parse(await readFile(file, 'utf8')));
        if (kept.version !== HISTORY_CACHE_VERSION || kept.database !== databasePath || kept.head !== head) return undefined;
        if (date(kept.latestCommitAt).getTime() > now().getTime()) return undefined; // l'horloge a reculé : une lecture rendrait d'autres dates
        const extras = present<HistoryExtras>({ declaredStatuses: optional(kept.declaredStatuses, readDeclaredStatuses) });
        return Object.assign(list(kept.tickets, readTicket), extras);
      } catch {
        return undefined; // absent, tronqué, d'une autre forme : comme s'il n'y avait rien
      }
    },

    write(databasePath, head, history, latestCommitAt) {
      try {
        const kept: KeptHistory = {
          version: HISTORY_CACHE_VERSION,
          database: databasePath,
          head,
          latestCommitAt: keepDate(latestCommitAt),
          tickets: history.map(keepTicket),
          declaredStatuses: history.declaredStatuses,
        };
        writeFileAtomically(fileOf(databasePath), JSON.stringify(kept));
      } catch {
        // disque plein, dossier retiré, date invalide : rien n'est gardé, le Projet sera relu
      }
    },
  };
}

/**
 * La forme gardée d'une valeur du lecteur : la même, ses dates en millisecondes depuis l'époque. Tous les champs y sont exigés, les facultatifs
 * compris (absents, ils valent `undefined`, que JSON n'écrit pas) : un champ ajouté à `TicketHistory` ne compile pas tant que le cache ne sait
 * pas le garder, au lieu de manquer en silence aux historiques relus.
 */
type Kept<T> = T extends Date ? number : T extends readonly (infer Item)[] ? Kept<Item>[] : T extends object ? { [K in keyof Required<T>]: Kept<T[K]> } : T;

/** Tous les champs de `T`, les facultatifs compris : ce que la relecture doit avoir examiné avant de rendre un `T` (voir `Kept`). */
type Every<T> = { [K in keyof Required<T>]: T[K] };

/** Ce que `ProjectHistory` porte à côté de ses tickets : exigé comme les champs d'un ticket, à l'écriture (`Kept`) et à la relecture (`Every`). */
type HistoryExtras = Omit<ProjectHistory, keyof TicketHistory[]>;

/** Le contenu d'un fichier du cache. */
type KeptHistory = {
  version: number;
  database: string;
  head: string;
  /** `HistoryReading.latestCommitAt` : le fichier n'est rendu qu'à partir de cet instant. */
  latestCommitAt: number;
  tickets: Kept<TicketHistory>[];
} & Kept<HistoryExtras>;

/** Le fichier n'a pas la forme attendue. */
class Unreadable extends Error {}

const unreadable = (): never => {
  throw new Unreadable();
};

/** Une date invalide ne se garde pas : JSON l'écrirait `null`, et le fichier ne se relirait jamais. */
const keepDate = (date: Date): number => (Number.isNaN(date.getTime()) ? unreadable() : date.getTime());

const keepSnapshot = ({ status, at, order, hasAcceptanceCriteria }: StatusSnapshot): Kept<StatusSnapshot> => ({ status, at: keepDate(at), order, hasAcceptanceCriteria });

const keepDependency = ({ type, target, addedAt, removedAt, addedOrder, removedOrder, createdAt }: DependencyHistory): Kept<DependencyHistory> => ({
  type,
  target,
  addedAt: keepDate(addedAt),
  removedAt: removedAt && keepDate(removedAt),
  addedOrder,
  removedOrder,
  createdAt: createdAt && keepDate(createdAt),
});

const keepTicket = ({ id, type, statusSnapshots, dependencies, labels }: TicketHistory): Kept<TicketHistory> => ({
  id,
  type,
  statusSnapshots: statusSnapshots.map(keepSnapshot),
  dependencies: dependencies.map(keepDependency),
  labels: labels && [...labels],
});

const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : unreadable();
const text = (value: unknown): string => (typeof value === 'string' ? value : unreadable());
const flag = (value: unknown): boolean => (typeof value === 'boolean' ? value : unreadable());
/** Un instant que `Date` sait porter : un entier de millisecondes dans ses bornes (±8,64e15). */
const date = (value: unknown): Date => (typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= 8.64e15 ? new Date(value) : unreadable());
/** Le rang d'un commit dans la lignée (`StatusSnapshot.order`) : un entier positif ou nul. */
const rank = (value: unknown): number => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : unreadable());
const list = <T>(value: unknown, item: (value: unknown) => T): T[] => (Array.isArray(value) ? value.map(item) : unreadable());
const optional = <T>(value: unknown, item: (value: unknown) => T): T | undefined => (value === undefined ? undefined : item(value));

/** `every` sans ses champs absents : la relecture rend les mêmes objets que le lecteur, qui n'écrit pas un champ facultatif qu'il n'a pas. */
const present = <T extends object>(every: Every<T>): T => Object.fromEntries(Object.entries(every).filter(([, value]) => value !== undefined)) as T;

function readSnapshot(value: unknown): StatusSnapshot {
  const { status, at, order, hasAcceptanceCriteria } = fields(value);
  return present<StatusSnapshot>({ status: text(status), at: date(at), order: optional(order, rank), hasAcceptanceCriteria: optional(hasAcceptanceCriteria, flag) });
}

function readDependency(value: unknown): DependencyHistory {
  const { type, target, addedAt, removedAt, addedOrder, removedOrder, createdAt } = fields(value);
  return present<DependencyHistory>({
    type: text(type),
    target: text(target),
    addedAt: date(addedAt),
    removedAt: optional(removedAt, date),
    addedOrder: optional(addedOrder, rank),
    removedOrder: optional(removedOrder, rank),
    createdAt: optional(createdAt, date),
  });
}

function readTicket(value: unknown): TicketHistory {
  const { id, type, statusSnapshots, dependencies, labels } = fields(value);
  return present<TicketHistory>({
    id: text(id),
    type: text(type),
    statusSnapshots: list(statusSnapshots, readSnapshot),
    dependencies: list(dependencies, readDependency),
    labels: optional(labels, (all) => list(all, text)),
  });
}

const handoff = (value: unknown): HandoffStatus => {
  const name = text(value);
  return isHandoffStatus(name) ? name : unreadable();
};

const category = (value: unknown): StatusCategory | null =>
  value === null ? null : (STATUS_CATEGORIES.find((known) => known === value) ?? unreadable());

function readCustomStatus(value: unknown): CustomStatus {
  const { name, category: declared } = fields(value);
  return present<CustomStatus>({ name: text(name), category: category(declared) });
}

function readDeclaredStatuses(value: unknown): DeclaredStatuses {
  const { handoff: relays, others } = fields(value);
  return present<DeclaredStatuses>({ handoff: list(relays, handoff), others: list(others, readCustomStatus) });
}
