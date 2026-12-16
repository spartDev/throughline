import type { Project } from './api';

/** Le même identifiant d'URL peut passer d'un dossier à l'autre. L'empreinte locale (FNV-1a sur 64 bits)
 * sert seulement à les distinguer, sans enregistrer le chemin et sans dépendre du nom affiché. */
export function projectOrigin({ path, prefix }: Pick<Project, 'path' | 'prefix'>) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(JSON.stringify([path, prefix]))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}
