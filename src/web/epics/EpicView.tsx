import { Columns3, PanelRightOpen } from 'lucide-react';
import { useCallback, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { epicChildren, epicProgress, epicTree, groupByColumn } from '../../domain/epics';
import { useLearning } from '../data/hooks';
import type { DeclaredStatuses, Issue, Project } from '../data/types';
import { statusLabel } from '../design/issue-palette';
import { useLanguage, useT } from '../i18n';
import { boardColumns } from '../kanban/columns';
import { epicName } from '../kanban/epics';
import { focusContainer, focusIsAdrift } from '../lib/focus';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useNow } from '../lib/useNow';
import { Page, SectionTitle } from '../pages/Page';
import { paths, requestsOutcomes } from '../paths';
import { PriorityBadge, TypeBadge } from '../ui/IssueBadges';
import { BackToEpics } from './BackToEpics';
import { ByColumn } from './ByColumn';
import { LearningSection } from './LearningSection';
import { EpicAssessment } from './OutcomeAssessment';
import { ProgressSection } from './ProgressSection';
import { TargetOutcomeText } from './TargetOutcome';
import { TimeSection } from './TimeSection';
import { Tree } from './Tree';
import { parseView, VIEW_PARAM, type EpicView } from './view';
import { ViewSwitch } from './ViewSwitch';

/** Les deux actions prennent toute la ligne sur mobile et laissent de la place au focus (EpicView.targetSize.test.tsx). */
const LINK = '-my-0.5 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-line bg-panel px-3 py-0.5 text-ui font-semibold text-accent transition-colors hover:border-accent hover:bg-accent-soft';

/**
 * La page d'une Epic (`/p/<projet>/epics?epic=<id>`) : en tête son Outcome visé (ADR 0009, ou qu'elle n'en a pas), son apprentissage éventuel (ADR 0012), puis son avancement (les Livraisons parmi
 * ses Enfants, en nombre), son Lead Time et la prévision de sa fin, puis ses Enfants, par colonne ou en arbre. Seul l'apprentissage demande une lecture en plus des tickets du Projet.
 * Les mises à jour en direct tiennent la page à jour comme le kanban.
 *
 * Les Enfants sont les mêmes que ceux du filtre Epic du kanban (`epicChildren`), rangés par la même règle de colonne
 * (`columnFor`), avec les statuts que le Projet déclare (`declared`, rendus avec ses tickets) : un statut qu'il déclare `wip` est en En cours, un
 * Statut de relais dans sa colonne, par colonne comme en arbre (`groupByColumn`, `ChildRow`). Une colonne sans Enfant n'y est pas : celles des
 * Statuts de relais n'apparaissent que si un Enfant y est. L'affichage choisi vit dans l'adresse (`?view=tree`), pour qu'un lien le partage.
 */
export function EpicView({ project, epic, issues, declared }: { project: Project; epic: Issue; issues: readonly Issue[]; declared: DeclaredStatuses }) {
  const now = useNow();
  const t = useT();
  const words = t.epics.epic;
  const { language } = useLanguage();
  const [params, setParams] = useSearchParams();
  const learning = useLearning(project.id, epic.id, !!epic.hasLearning);
  const fromOutcome = requestsOutcomes(params) && (!params.has('episode') || !epic.hasLearning);
  const view = parseView(params.get(VIEW_PARAM));
  // Le titre de la page et celui de l'onglet disent le nom de l'Epic (`epicName`) : son identifiant quand elle n'a pas de titre, jamais un titre vide
  // (axe `empty-heading`) ni un onglet qui commence par « · ».
  useDocumentTitle(epicName(epic), project.name);

  // D'une Epic à l'autre (le lien d'une Epic imbriquée), la page est la même et le panneau de contenu du shell garde son
  // défilement : on repart du haut, comme pour une nouvelle page. Changer seulement d'affichage ne touche à rien.
  useEffect(() => {
    const pane = document.querySelector('[data-scroll-area]');
    if (pane) pane.scrollTop = 0;
    // Sur téléphone, la page entière défile.
    (document.scrollingElement ?? document.documentElement).scrollTop = 0;
    if (fromOutcome && (focusIsAdrift() || document.activeElement === document.querySelector('main'))) {
      focusContainer(document.querySelector('main h1'));
    }
  }, [epic.id, fromOutcome]);

  const { children, epics: nestedEpics } = useMemo(() => epicChildren(epic.id, issues), [epic.id, issues]);
  const progress = useMemo(() => epicProgress(children), [children]);
  const groups = useMemo(() => groupByColumn(children, declared), [children, declared]);
  const tree = useMemo(() => epicTree(epic.id, issues), [epic.id, issues]);
  // Les colonnes du Projet, comme au tableau (déclarées ou portées) : la case de la colonne de chaque ligne de l'arbre a la largeur de leurs noms.
  const columns = useMemo(() => boardColumns(issues, declared), [issues, declared]);
  const progressOf = useCallback((epicId: string) => epicProgress(epicChildren(epicId, issues).children), [issues]);
  // Ce qu'attend un bloquant quand c'est une Barrière : chaque ligne dit ce qu'attend son ticket, comme sa carte (`awaitedGates`).
  const gateOf = useMemo(() => {
    const byId = new Map(issues.map((issue) => [issue.id, issue]));
    return (id: string) => byId.get(id)?.gate;
  }, [issues]);

  // Chaque changement remplace l'entrée de l'historique : « Retour » quitte la page, il ne rejoue pas les bascules.
  const setView = (next: EpicView) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        if (next === 'tree') updated.set(VIEW_PARAM, 'tree');
        else updated.delete(VIEW_PARAM);
        return updated;
      },
      { replace: true },
    );

  return (
    <Page title={epicName(epic)} eyebrow={<BackToEpics projectId={project.id} />}>
      <div className="flex flex-col justify-between gap-x-4 gap-y-3 md:flex-row md:flex-wrap md:items-center">
        <dl className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-ink-2">
          <div className="flex min-w-0 max-w-full items-center gap-1.5">
            <dt className="sr-only">{words.type}</dt>
            <dd>
              <TypeBadge type="epic" />
            </dd>
          </div>
          <div className="flex min-w-0 max-w-full items-center gap-1.5">
            <dt className="sr-only">{words.id}</dt>
            <dd className="wrap-anywhere font-mono text-xs text-ink-3">{epic.id}</dd>
          </div>
          <div className="flex min-w-0 max-w-full items-center gap-1.5">
            <dt className="sr-only">{words.priority}</dt>
            <dd>
              <PriorityBadge priority={epic.priority} />
            </dd>
          </div>
          <div className="flex min-w-0 max-w-full items-center gap-1.5">
            <dt className="sr-only">{words.status}</dt>
            <dd className="rounded-md bg-accent-soft px-2 py-0.5 text-ui font-medium wrap-anywhere text-accent">{statusLabel(epic.status, language)}</dd>
          </div>
        </dl>
        <p className="flex flex-wrap gap-x-2.5 gap-y-3 max-md:flex-col max-[11rem]:gap-y-4">
          <Link to={paths.issue(project.id, epic.id)} className={LINK}>
            <PanelRightOpen size={15} aria-hidden="true" />
            {words.openTicket}
          </Link>
          <Link to={paths.kanban(project.id, epic.id)} className={LINK}>
            <Columns3 size={15} aria-hidden="true" />
            {words.seeOnKanban}
          </Link>
        </p>
      </div>

      <section aria-labelledby="epic-target-outcome" className="flex min-w-0 flex-col gap-1.5 rounded-2xl bg-accent-soft p-4 sm:px-5">
        <SectionTitle id="epic-target-outcome">{t.epics.targetOutcome.title}</SectionTitle>
        <TargetOutcomeText outcome={epic.targetOutcome} />
        {epic.targetOutcome ? (
          <div className="mt-1.5 border-t border-accent/20 pt-3">
            <EpicAssessment epic={epic} query={learning} />
          </div>
        ) : null}
      </section>

      {epic.hasLearning ? <LearningSection projectId={project.id} epicId={epic.id} query={learning} /> : null}
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <ProgressSection progress={progress} groups={groups} />
        <TimeSection epic={epic} kids={children} now={now} />
      </div>

      {children.length + nestedEpics.length > 0 ? (
        <section aria-labelledby="epic-children" className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionTitle id="epic-children">{words.children}</SectionTitle>
            <ViewSwitch value={view} onChange={setView} />
          </div>
          {view === 'tree' ? (
            <Tree nodes={tree} projectId={project.id} now={now} progressOf={progressOf} gateOf={gateOf} declared={declared} columns={columns} />
          ) : (
            <ByColumn groups={groups} nestedEpics={nestedEpics} projectId={project.id} now={now} progressOf={progressOf} gateOf={gateOf} />
          )}
        </section>
      ) : null}
    </Page>
  );
}
