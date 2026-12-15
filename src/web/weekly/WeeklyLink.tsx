import { CalendarDays, Timer } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { weeksUntil } from '../../domain/calendar';
import { useT } from '../i18n';
import { browserTimeZone } from '../lib/instant';
import { useNow } from '../lib/useNow';
import { paths } from '../paths';

const access = 'inline-flex min-h-11 w-fit max-w-full items-center gap-2 rounded-lg border border-line bg-panel px-3 text-ui font-semibold text-accent hover:bg-hover';

export function VelocityLink({ projectId }: { projectId: string }) {
  const words = useT().metrics.velocity;
  const [params] = useSearchParams();
  const search = new URLSearchParams(params);
  search.delete('velocityRange');
  search.set('velocity', '1');
  return (
    <Link to={{ pathname: paths.metrics(projectId), search: search.toString() }} className={access}>
      <Timer size={16} aria-hidden="true" />
      {words.title}
    </Link>
  );
}

/** Un lien vers le lundi courant, sans perdre les réglages du flux. */
export function WeeklyLink({ projectId }: { projectId: string }) {
  const words = useT().metrics.weekly;
  const [params] = useSearchParams();
  const search = new URLSearchParams(params);
  search.set('week', weeksUntil(useNow(), 1, browserTimeZone())[0]!.from);
  return (
    <Link
      to={{ pathname: paths.metrics(projectId), search: search.toString() }}
      className={access}
    >
      <CalendarDays size={16} aria-hidden="true" />
      {words.link}
    </Link>
  );
}

/** Les deux premiers paramètres désignent l'épisode. Le reste est l'adresse de l'analyse, y compris ses filtres. */
export function episodePath(projectId: string, epic: string, episode: string, params: URLSearchParams) {
  const search = new URLSearchParams({ epic, episode });
  for (const [key, value] of params) search.append(key, value);
  return { pathname: paths.epics(projectId), search: search.toString() };
}

export function returnToAnalysis(projectId: string, params: URLSearchParams) {
  const search = new URLSearchParams(params);
  for (const key of ['epic', 'episode']) {
    const [, ...rest] = search.getAll(key);
    search.delete(key);
    for (const value of rest) search.append(key, value);
  }
  return { pathname: paths.metrics(projectId), search: search.toString() };
}
