import { useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router';
import { cx } from '../lib/cx';
import { useT } from '../i18n';
import { LiveUpdates } from '../live/LiveUpdates';
import { CommandPalette } from '../palette/CommandPalette';
import { ShortcutsProvider } from '../shortcuts/ShortcutsProvider';
import { TooltipProvider } from '../ui/Tip';
import { GlobalTabs } from './GlobalTabs';
import { OverlayProvider } from './OverlayProvider';
import { ShortcutsHelp } from './ShortcutsHelp';
import { useRouteInfo } from './navigation';
import { TabBar } from './TabBar';
import { TopBar } from './TopBar';
import { useGlobalShortcuts } from './useGlobalShortcuts';

export function AppShell() {
  return (
    <ShortcutsProvider>
      <OverlayProvider>
        <TooltipProvider>
          <Layout />
        </TooltipProvider>
      </OverlayProvider>
    </ShortcutsProvider>
  );
}

/**
 * La navigation et le contenu partagent la zone de défilement, le bandeau reste visible sur toutes les pages.
 * Mobile (< 768 px) : bandeau en haut, contenu pleine largeur, barre d'onglets en bas ; sur les pages de tous les Projets, les liens de l'une à l'autre en tête
 * du contenu (`GlobalTabs`).
 * La page ne défile jamais horizontalement : un contenu large (le kanban) gère son propre défilement.
 */
function Layout() {
  useGlobalShortcuts();
  const { pathname, search } = useLocation();
  const t = useT();
  const { section, projectId } = useRouteInfo();
  const scrollArea = useRef<HTMLDivElement>(null);
  // Changer d'écran repart du début. Le panneau d'un ticket garde le tableau et sa position.
  const page = section === 'issue' ? 'kanban' : section ?? pathname;
  useLayoutEffect(() => {
    if (scrollArea.current) scrollArea.current.scrollTop = 0;
    document.documentElement.scrollTop = 0;
  }, [page, projectId]);

  return (
    <div className="flex min-h-dvh overflow-x-clip md:h-dvh md:overflow-hidden">
      <a
        href="#contenu"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-float focus:px-3 focus:py-2 focus:text-ink focus:shadow-float"
      >
        {t.shell.layout.skipToContent}
      </a>
      <div ref={scrollArea} data-scroll-area="" className="flex min-w-0 flex-1 flex-col md:overflow-y-auto">
        <TopBar />
        <main
          id="contenu"
          // Il prend le focus par programme quand une boîte de dialogue se referme sans rien d'autre à qui le rendre (voir `OverlayProvider`), et quand
          // ce qui l'avait dans la page disparaît parce que la page se recharge (« Réessayer », voir `zoneFocus`) : pas de contour, et un nom, que le lecteur
          // d'écran dit alors (comme le lien « Aller au contenu » qui y mène).
          aria-label={t.shell.layout.main}
          // La page qu'il montre (chemin et paramètres, sans l'ancre), écrite dans le même rendu que la page : `focusTitleWhenReady` attend le titre d'une page, et s'arrête quand
          // l'utilisateur va sur une autre (voir `locationOf`, `zoneFocus`).
          data-section={section}
          data-location={pathname + search}
          className={cx('relative flex min-w-0 grow flex-col bg-canvas outline-none',
            projectId ? 'pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0' : 'pb-[env(safe-area-inset-bottom)]')}
        >
          <LiveUpdates />
          <GlobalTabs />
          <div className="flex min-w-0 flex-1 flex-col">
            <Outlet />
          </div>
        </main>
      </div>
      <TabBar />
      <CommandPalette />
      <ShortcutsHelp />
    </div>
  );
}
