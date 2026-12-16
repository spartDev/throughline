import { ArrowLeft } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { useT } from '../i18n';
import { returnToAnalysis } from '../weekly/WeeklyLink';
import { paths, requestsVelocity, returnToBrief, returnToOutcomes } from '../paths';

/** Le lien en tête d'une page Epic : retour à la liste des Epics du Projet. Une ligne entière de 24 px de haut au moins : voir `LINK` dans EpicView.tsx. */
export function BackToEpics({ projectId }: { projectId: string }) {
  const t = useT();
  const [params] = useSearchParams();
  const { state } = useLocation();
  const brief = returnToBrief(projectId, params);
  const outcomes = returnToOutcomes(projectId, params);
  const velocity = requestsVelocity(params);
  const analysis = (velocity || params.has('week')) && params.has('episode');
  return (
    <Link
      to={outcomes?.to ?? brief?.to ?? (analysis ? returnToAnalysis(projectId, params) : paths.epics(projectId))}
      state={outcomes?.state ?? brief?.state ?? (analysis && velocity ? { velocityTarget: state?.returnTarget } : undefined)}
      className="-my-0.5 inline-flex min-h-8 w-full items-center gap-1.5 font-medium text-accent hover:underline hover:underline-offset-2"
    >
      <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
      {outcomes ? t.epics.outcomes.title : brief ? t.shell.brief.actions.title : analysis ? (velocity ? t.metrics.velocity.title : t.metrics.weekly.link) : t.epics.page.title}
    </Link>
  );
}
