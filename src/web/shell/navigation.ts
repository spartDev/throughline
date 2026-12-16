import { ChartNoAxesColumn, Columns3, Eye, Layers, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useLocation } from 'react-router';
import { useProjects } from '../data/hooks';
import { isReadable } from '../data/helpers';
import type { Project } from '../data/types';
import { readStorage, writeStorage } from '../lib/storage';
import { METRICS_PARAMS, parsePath, paths, sectionPath, type ProjectSection, type RouteInfo } from '../paths';

/** Un onglet d'un Projet. Son nom est dans le catalogue : `t.shell.sections[id]`. */
export interface SectionDefinition {
  id: ProjectSection;
  icon: LucideIcon;
  /** Séquence « g puis… » qui y mène. */
  shortcut: string;
}

/** Les onglets d'un Projet, dans l'ordre d'affichage. */
export const SECTIONS: readonly SectionDefinition[] = [
  { id: 'kanban', icon: Columns3, shortcut: 'g k' },
  { id: 'signals', icon: Eye, shortcut: 'g a' },
  { id: 'epics', icon: Layers, shortcut: 'g e' },
  { id: 'metrics', icon: ChartNoAxesColumn, shortcut: 'g m' },
];

/** Séquence « g puis… » de l'accueil, « À regarder » tous Projets confondus (« h » : home ; « a » mène à celui du Projet). */
export const HOME_SHORTCUT = 'g h';
/** Séquence « g puis… » de la Vue globale. */
export const OVERVIEW_SHORTCUT = 'g v';

/**
 * La page de tous les Projets que montre `pathname` : l'accueil (`home`) ou la Vue globale (`overview`) ; `undefined` ailleurs. Ni une barre oblique finale
 * (`/overview/`) ni la casse (`/Overview`) ne changent la page, comme pour le routeur. Sur mobile, ces deux pages ont leur propre navigation (`GlobalTabs`).
 */
export function allProjectsPage(pathname: string): 'home' | 'overview' | undefined {
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (path === paths.home()) return 'home';
  if (path === paths.global()) return 'overview';
  return undefined;
}

/** Ce que désigne l'URL courante : Projet, section, ticket. */
export function useRouteInfo(): RouteInfo {
  const { pathname } = useLocation();
  return useMemo(() => parsePath(pathname), [pathname]);
}

export const LAST_PROJECT_KEY = 'throughline:last-project';

/** Retient le dernier Projet visité pour la palette et les raccourcis depuis les pages globales. */
export const rememberProject = (projectId: string): void => writeStorage(LAST_PROJECT_KEY, projectId);

/**
 * Les commandes de navigation visent le Projet de l'URL, à défaut le dernier Projet visité,
 * sinon le premier Projet lisible. Indéfini tant qu'aucun Projet n'est lisible.
 */
export function useTabsProject(): Project | undefined {
  const { projectId } = useRouteInfo();
  const { data } = useProjects();
  return useMemo(() => {
    const readable = data?.projects.filter(isReadable) ?? [];
    const last = readStorage(LAST_PROJECT_KEY);
    return (
      readable.find((project) => project.id === projectId) ??
      readable.find((project) => project.id === last) ??
      readable[0]
    );
  }, [data, projectId]);
}

type Origin = { pathname: string; search: string };

/** Période, découpage, famille et onglet sont communs aux Analyses. Les vues semaine et vélocité restent propres aux Projets. */
function analysisFilters(search: string, betweenProjects = false): string {
  const keep = new URLSearchParams();
  const keys = [...Object.values(METRICS_PARAMS), 'topic', 'tab'];
  if (betweenProjects) keys.push('week', 'velocity', 'velocityRange');
  for (const [key, value] of new URLSearchParams(search)) {
    if (keys.includes(key) && !(key === 'by' && value === 'project')) keep.append(key, value);
  }
  return keep.size ? '?' + keep.toString() : '';
}

export function overviewDestination({ pathname, search }: Origin): string {
  return paths.global() + (parsePath(pathname).section === 'metrics' ? analysisFilters(search) : '');
}

/** Les commandes « g m » et « Analyses » conservent la comparaison depuis la Vue globale, comme le choix d'un Projet. */
export function sectionDestination({ pathname, search }: Origin, section: ProjectSection, projectId: string): string {
  const fromOverview = section === 'metrics' && allProjectsPage(pathname) === 'overview';
  return sectionPath(section, projectId) + (fromOverview ? analysisFilters(search) : '');
}

/** Changer de Projet garde la section, jamais l'identifiant d'un ticket ou d'une Epic. */
export function projectDestination({ pathname, search }: Origin, projectId: string): string {
  const { section } = parsePath(pathname);
  if (section === 'metrics' || allProjectsPage(pathname) === 'overview') {
    return paths.metrics(projectId) + analysisFilters(search, section === 'metrics');
  }
  return sectionPath(section && section !== 'issue' ? section : 'kanban', projectId);
}
