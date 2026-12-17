/**
 * undefined si la date manque, null si elle est illisible. Date.parse seule normalise le 30 février et 24 h.
 * La vérification du jour se fait dans le calendrier écrit, avant le passage en UTC.
 */
export function instant(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(value)) return null;
  const day = value.slice(0, 10);
  if (day.startsWith('0000') || !Number.isFinite(Date.parse(value)) || !new Date(day).toISOString().startsWith(day)) return null;
  return value;
}
