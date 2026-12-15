import { lazy, Suspense, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { projectInSentence } from '../data/projectNames';
import { useT } from '../i18n';
import { focusContainer, focusIsAdrift, revealOnReturn } from '../lib/focus';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { LazyMetricsView } from '../metrics/LazyMetricsView';
import { requestsVelocity } from '../paths';
import { Page } from './Page';
import { useProject } from './ProjectGate';

const VelocityView = lazy(() => import('../velocity/VelocityView'));
const WeeklyReview = lazy(() => import('../weekly/WeeklyReview'));

/**
 * Les métriques de flux du Projet (bdesk-38k.12) : Débit, Lead Time, Cycle Time, Taux d'échec, Temps de rétablissement
 * et WIP avec leur tendance, puis le flux cumulé, l'histogramme du Débit, le nuage de points du Cycle Time et l'âge des
 * tickets en cours. La période et le découpage vivent dans l'adresse.
 */
export function MetricsPage() {
  const project = useProject();
  const { metricsPage: texts, weekly, velocity } = useT().metrics;
  const [params] = useSearchParams();
  const review = params.has('week');
  const analyze = requestsVelocity(params);
  const words = analyze ? velocity : weekly;
  useDocumentTitle(analyze || review ? words.title : texts.title, project.name);

  // Lien de retour ou Précédent : le titre des Métriques existe déjà même si la vue du flux est encore en chargement.
  const analysisProject = useRef<string | null>(null);
  useEffect(() => {
    const returning = analysisProject.current === project.id && !analyze && !review;
    analysisProject.current = analyze ? project.id : null;
    if (!returning || !focusIsAdrift()) return;
    const title = document.querySelector('main h1');
    if (title && focusContainer(title)) revealOnReturn(title, 'center');
  }, [analyze, review, project.id]);

  const warning = params.has('velocity') && !analyze
    ? <p role="status" aria-label={velocity.title} className="px-4 pt-4 text-ui text-ink-2">{velocity.invalidLink}</p> : null;
  if (analyze || review) return (
    <Suspense fallback={<Page title={words.title}><p role="status" aria-label={words.loading}>{words.loading}</p></Page>}>
      {warning}
      {analyze ? <VelocityView project={project} /> : <WeeklyReview project={project} />}
    </Suspense>
  );

  return (
    <Page title={texts.title} description={texts.description(projectInSentence(project))} wide>
      {warning}
      <LazyMetricsView scope={{ kind: 'project', project }} />
    </Page>
  );
}
