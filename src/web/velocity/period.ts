import { dayOf, resolvePeriod } from '../../domain/calendar';
import { reviewWeek } from '../../domain/weekly';
import { CATALOGS, type Language } from '../i18n';
import { parseMetricsParams, PRESETS } from '../metrics/params';

/** Changer la fenêtre de lecture ne réécrit ni les filtres du flux ni le lundi du Bilan. */
export function velocityPeriod(params: URLSearchParams, now: number, zone: string, language: Language) {
  const { velocity, weekly } = CATALOGS[language].metrics;
  const notices: string[] = [];
  const weeks = params.getAll('week');
  const ranges = params.getAll('velocityRange');
  const override = ranges.length === 1 ? PRESETS.find((range) => range === ranges[0]) : undefined;
  if (ranges.length && !override) notices.push(velocity.invalidRange);
  if (weeks.length) {
    const week = reviewWeek(weeks.length === 1 ? weeks[0] : '', now, zone);
    if (week.invalid && !override) notices.push(weekly.wrong);
    return {
      period: override ? resolvePeriod({ range: override }, now, zone).current : week,
      base: 'week' as const, selected: override ?? 'week' as const, notices,
    };
  }
  const filters = new URLSearchParams(params);
  filters.delete('by'); // Le découpage du flux ne s'applique pas à une cohorte.
  const metrics = parseMetricsParams(filters, 'project', dayOf(now, zone), language);
  if (!override) {
    if (['range', 'from', 'to'].some((key) => params.getAll(key).length > 1)) notices.push(velocity.repeated);
    notices.push(...metrics.notices);
  }
  const period = metrics.period;
  const base = period.kind === 'preset' ? period.range : 'custom';
  return {
    period: resolvePeriod(override ? { range: override } : period, now, zone).current,
    base, selected: override ?? base, notices,
  } as const;
}
