import { ArrowLeft } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { useT } from '../i18n';
import { returnToAnalysis } from '../weekly/WeeklyLink';
import { paths, requestsVelocity } from '../paths';

/** Le lien en tête d'une page Epic : retour à la liste des Epics du Projet. Une ligne entière de 24 px de haut au moins : voir `LINK` dans EpicView.tsx. */
export function BackToEpics({ projectId }: { projectId: string }) {
  const t = useT();
  const [params] = useSearchParams();
  const { state } = useLocation();
  const velocity = requestsVelocity(params);
  const analysis = (velocity || params.has('week')) && params.has('episode');
  return (
    <Link
      to={analysis ? returnToAnalysis(projectId, params) : paths.epics(projectId)}
      state={analysis && velocity ? { velocityTarget: state?.returnTarget } : undefined}
      className="-my-0.5 inline-flex min-h-[24px] w-full items-center gap-1 text-ink-2 transition-colors hover:text-ink"
    >
      <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
      {analysis ? (velocity ? t.metrics.velocity.title : t.metrics.weekly.link) : t.epics.page.title}
    </Link>
  );
}
