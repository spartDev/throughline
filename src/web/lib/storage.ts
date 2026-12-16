/**
 * localStorage peut lever (navigation privée, stockage bloqué, quota) : toute opération passe par ici.
 * Une écriture qui doit être confirmée, comme celle d'une note, distingue un échec (undefined) d'une clé absente (null).
 */
export function withStorage<T>(operation: (storage: Storage) => T): T | undefined {
  try {
    return operation(window.localStorage);
  } catch {
    return undefined;
  }
}

export function readStorage(key: string): string | null {
  return withStorage((storage) => storage.getItem(key)) ?? null;
}

export function writeStorage(key: string, value: string): void {
  withStorage((storage) => storage.setItem(key, value));
}
