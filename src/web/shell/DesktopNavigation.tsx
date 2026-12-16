import { ChartNoAxesColumn, Check, ChevronDown, Folders, Keyboard, LayoutGrid, RefreshCw, Search, Settings2, Sun, TriangleAlert } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { projectReasonText } from '../data/apiError';
import { useProjects } from '../data/hooks';
import type { Project } from '../data/types';
import { useLanguage, useT } from '../i18n';
import { APP_NAME } from '../lib/appName';
import { cx } from '../lib/cx';
import { useRetryFocus } from '../lib/useRetryFocus';
import { keepFocusInZone } from '../lib/zoneFocus';
import { paths, sectionPath } from '../paths';
import { BrandMark } from '../ui/Brand';
import { ShortcutKeys } from '../ui/Kbd';
import { ProjectTile } from '../ui/ProjectTile';
import { Skeleton } from '../ui/states';
import { Tip } from '../ui/Tip';
import { HeaderMenu } from './HeaderMenu';
import { allProjectsPage, overviewDestination, projectDestination, SECTIONS, useRouteInfo } from './navigation';
import { usePalette, useShortcutsHelp } from './OverlayProvider';
import { LanguageToggle } from './LanguageToggle';
import { ThemeToggle } from './ThemeToggle';

const tab = 'top-tab flex h-full shrink-0 items-center justify-center gap-1.5 text-[0.84375rem] font-medium text-ink-2 transition-colors hover:text-accent aria-[current=page]:font-semibold aria-[current=page]:text-accent';
const control = 'grid size-9 shrink-0 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-well hover:text-accent';

export function DesktopNavigation({ context }: { context: ReactNode }) {
  const { openPalette } = usePalette();
  const help = useShortcutsHelp();
  const { shell: t } = useT();
  const location = useLocation();
  const page = allProjectsPage(location.pathname);
  const { projectId, section } = useRouteInfo();
  const projects = useProjects();
  const current = projects.data?.projects.find((project) => project.id === projectId);
  const scoped = current?.status === 'ok';
  const [query, setQuery] = useState('');

  return (
    <aside className="on-side mx-auto hidden h-full w-full min-w-0 items-center gap-5 bg-side text-side-ink md:flex xl:gap-8">
      <Link to={paths.home()} aria-label={APP_NAME} className="flex shrink-0 items-center gap-2 rounded text-[1.2rem] font-bold tracking-[-0.045em]">
        <BrandMark />
        <span className="hidden lg:inline">{APP_NAME}</span>
      </Link>
      <nav aria-label={t.layout.primaryNavigation} className="flex h-full min-w-0 flex-1 items-center gap-4 xl:gap-8">
        <HeaderMenu onClose={() => setQuery('')} trigger={
          <>
            <Folders size={16} aria-hidden="true" className="shrink-0 text-accent" />
            <span className="truncate">{current?.name ?? projectId ?? t.layout.allProjects}</span>
            <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-ink-2 transition-transform group-open/menu:rotate-180" />
          </>
        }>
          <Link to={overviewDestination(location)} aria-current={page === 'overview' ? 'page' : undefined}
            className="mb-2 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-ui font-medium text-ink hover:bg-well aria-[current=page]:text-accent">
            <LayoutGrid size={17} aria-hidden="true" />{t.overview.title}
          </Link>
          <ProjectList query={query} setQuery={setQuery} />
        </HeaderMenu>
        <div className="mx-auto flex h-full min-w-0 items-stretch gap-3 lg:gap-5 xl:gap-7">
          <Link to={paths.home()} className={tab} aria-current={page === 'home' ? 'page' : undefined}>
            <Sun size={16} aria-hidden="true" />{t.layout.today}
          </Link>
          {scoped ? SECTIONS.map(({ id, icon: Icon }) => (
            <Link key={id} className={tab} to={sectionPath(id, current.id)}
              aria-current={section === id || (section === 'issue' && id === 'kanban') ? 'page' : undefined}>
              <Icon size={16} aria-hidden="true" />{t.sections[id]}
            </Link>
          )) : (
            <Link to={paths.global()} className={tab} aria-current={page === 'overview' ? 'page' : undefined}>
              <ChartNoAxesColumn size={16} aria-hidden="true" />{t.layout.analyses}
            </Link>
          )}
        </div>
      </nav>
      <div className="flex shrink-0 items-center gap-1">
        <button type="button" aria-label={t.layout.search} title={t.layout.search}
          onClick={(event) => openPalette('all', event.currentTarget)}
          className="mr-1 flex h-9 items-center gap-3 rounded-lg px-2.5 text-[0.8125rem] text-ink-2 transition-colors hover:bg-well hover:text-ink xl:border xl:border-line">
          <Search size={16} aria-hidden="true" />
          <span className="hidden xl:block">{t.layout.search}</span>
          <span className="hidden xl:inline-flex"><ShortcutKeys keys="mod+k" /></span>
        </button>
        <Tip label={t.layout.shortcuts} shortcut="?" side="bottom">
          <button type="button" aria-label={t.layout.showShortcuts} onClick={(event) => help.show(event.currentTarget)} className={control}>
            <Keyboard size={17} aria-hidden="true" />
          </button>
        </Tip>
        <HeaderMenu end trigger={<><Settings2 size={18} aria-hidden="true" /><span className="sr-only">{t.layout.options}</span></>}>
          <div className="flex flex-col gap-3 p-2 text-ui">
            {context}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              {t.theme.group}<ThemeToggle tone="side" />
            </div>
            <LanguageToggle tone="side" />
          </div>
        </HeaderMenu>
      </div>
    </aside>
  );
}

function ProjectList({ query, setQuery }: { query: string; setQuery: (query: string) => void }) {
  const projects = useProjects();
  const retry = useRetryFocus(projects);
  const { projectId } = useRouteInfo();
  const needle = query.trim().toLowerCase();
  const list = projects.data?.projects.filter(({ name, prefix, id }) =>
    [name, prefix, id].some((word) => word.toLowerCase().includes(needle)),
  ) ?? [];
  const t = useT();

  return (
    // Une zone de focus : « Réessayer » ne perd pas le focus quand le squelette remplace l'alerte (voir `keepFocusInZone`), puis le titre le prend à l'arrivée de la liste.
    // Sans contour pour la zone (le focus y est transitoire) ; celui du titre reste à l'intérieur : la navigation rogne ce qui la dépasse.
    <section aria-labelledby="navigation-projects" data-focus-zone="" className="flex flex-col gap-1 outline-none">
      <h2 id="navigation-projects" className="flex items-center justify-between rounded-md px-2.5 pb-1 text-xs font-medium text-side-ink-3 focus-visible:-outline-offset-2">
        {t.shell.layout.projects}
        {projects.data ? <span className="tnum">{projects.data.projects.length}</span> : null}
      </h2>

      {projects.data && (projects.data.projects.length > 5 || query) ? (
        <input type="search" value={query} onChange={(event) => setQuery(event.currentTarget.value)}
          aria-label={t.shell.layout.filterProjects} placeholder={t.shell.layout.filterProjects}
          className="mb-1 min-w-0 rounded-lg border border-line bg-canvas px-2.5 py-2 text-ui" />
      ) : null}
      {/* Un rafraîchissement raté garde la liste affichée : l'alerte n'a la parole que faute de données. */}
      {projects.data ? (
        list.length === 0 ? (
          <p className="px-2.5 text-xs text-side-ink-3">{needle ? t.shell.layout.noMatches : t.shell.layout.noProjects}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {list.map((project) => (
              <ProjectItem
                key={project.id}
                project={project}
                active={project.id === projectId}
              />
            ))}
          </ul>
        )
      ) : projects.isError ? (
        // `key` : l'alerte et le squelette sont deux `div` au même endroit, que React mettrait à jour sans retirer l'alerte ; il faut qu'il la retire, avec son bouton, pour que `keepFocusInZone` s'exécute quand le focus y est encore.
        <div key="failed" ref={keepFocusInZone} role="alert" className="mx-1 flex flex-col items-start gap-1.5 rounded-lg border border-side-line bg-side-hover p-2.5 text-xs text-side-ink-2">
          {t.shell.layout.projectsUnavailable}
          <button
            type="button"
            onClick={retry}
            className="inline-flex items-center gap-1.5 font-semibold text-side-ink hover:underline"
          >
            <RefreshCw size={13} aria-hidden="true" />
            {t.shell.common.retry}
          </button>
        </div>
      ) : (
        <div key="loading" role="status" aria-busy="true" aria-label={t.shell.layout.loadingProjects} className="flex flex-col gap-2 px-2.5 pt-1">
          <Skeleton tone="side" className="h-5" />
          <Skeleton tone="side" className="h-5 w-4/5" />
          <Skeleton tone="side" className="h-5 w-3/5" />
        </div>
      )}
    </section>
  );
}

function ProjectItem({
  project,
  active,
}: {
  project: Project;
  active: boolean;
}) {
  const t = useT();
  const { language } = useLanguage();
  const location = useLocation();
  if (project.status !== 'ok') {
    const reason = projectReasonText(project, language);
    return (
      <li>
        <div title={reason} className="flex items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-side-ink-3">
          <ProjectTile project={project} className="mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-ui font-medium">{project.name}</span>
              <TriangleAlert size={14} aria-hidden="true" className="shrink-0 text-danger" />
            </div>
            <p className="line-clamp-2 wrap-anywhere text-micro">
              <span className="sr-only">{t.shell.common.unreadableBecause}</span>
              {reason ?? t.shell.common.unreadable}
            </p>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li>
      <Link
        to={projectDestination(location, project.id)}
        aria-current={active ? 'true' : undefined}
        className={cx(
          'group/row flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-ui font-medium transition-colors hover:bg-side-hover hover:text-side-ink',
          active ? 'bg-accent-soft text-accent' : 'text-side-ink-2',
        )}
      >
        <ProjectTile project={project} />
        <span className="min-w-0 flex-1 truncate">{project.name}</span>
        {project.prefix !== project.name ? (
          <span className="min-w-0 max-w-[45%] truncate font-mono text-micro font-normal text-side-ink-3">{project.prefix}</span>
        ) : null}
        {active && <Check size={15} aria-hidden="true" className="shrink-0 text-accent" />}
      </Link>
    </li>
  );
}
