import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';

/**
 * Les fichiers que l'app écrit pour elle seule, hors des Projets : le dossier de configuration qu'elle donne à dolt (`dolt/client.ts`) et le cache de
 * l'historique (`projects/history-cache.ts`). Deux règles : un dossier réservé à son propriétaire, et un fichier qu'on ne voit jamais vide ni partiel.
 */

/**
 * Met `content` dans `file` sans qu'un autre processus puisse jamais le voir vide ou partiel. Le dossier de configuration de dolt
 * est partagé par tous les serveurs et tous les workers de test, et chaque `dolt` y relit `config_global.json` à son
 * lancement : un fichier tronqué le temps d'une réécriture (`writeFileSync` l'ouvre avec troncature avant d'écrire) fait
 * échouer ce `dolt` (« unexpected end of JSON input »). Un historique gardé à moitié écrit, lui, serait relu pour rien.
 * - Rien n'est écrit si le fichier est déjà à jour : c'est le cas courant, sans course possible ni droit d'écriture requis.
 * - Sinon le contenu est écrit dans un fichier voisin au nom unique (même dossier, donc même volume), puis mis en place
 *   par `rename`, atomique : un lecteur voit l'ancien fichier ou le nouveau. `rename` remplace aussi un lien symbolique
 *   posé à cet endroit, au lieu d'en écraser la cible.
 * Le fichier temporaire, que seul ce processus a créé (`wx`), est retiré si l'écriture ou le rename échoue.
 */
export function writeFileAtomically(file: string, content: string): void {
  if (isUpToDate(file, content)) return;
  const temp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  const fd = openSync(temp, 'wx'); // échoue, sans rien créer, si le nom est déjà pris
  try {
    try {
      writeFileSync(fd, content);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, file);
  } catch (err) {
    try {
      unlinkSync(temp);
    } catch {
      // déjà parti, ou impossible à retirer : l'erreur d'origine est la seule utile
    }
    throw err;
  }
}

/** `file` est un vrai fichier (un lien symbolique n'est pas suivi, comme pour les dossiers) qui contient exactement `content`. */
function isUpToDate(file: string, content: string): boolean {
  try {
    const info = lstatSync(file);
    return info.isFile() && info.size === Buffer.byteLength(content) && readFileSync(file, 'utf8') === content;
  } catch {
    return false;
  }
}

/** Crée le dossier réservé à son propriétaire (0700) ; refuse un lien symbolique ou le dossier d'un autre utilisateur. */
export function ensurePrivateDir(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const info = lstatSync(path); // lstat ne suit pas les liens symboliques
  if (!info.isDirectory()) throw new Error(`${path} n'est pas un vrai dossier`);
  if (typeof process.getuid === 'function' && info.uid !== process.getuid()) throw new Error(`${path} appartient à un autre utilisateur`);
  if ((info.mode & 0o077) !== 0) chmodSync(path, 0o700); // laissé avec des droits trop larges par une version précédente
}
