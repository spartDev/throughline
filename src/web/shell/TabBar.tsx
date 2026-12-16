import { House, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { useT } from '../i18n';
import { cx } from '../lib/cx';
import { paths, sectionPath } from '../paths';
import { SECTIONS, useRouteInfo, useTabsProject } from './navigation';

/** Sur mobile, une seule navigation à la fois. Ces onglets concernent le Projet explicitement choisi. */
export function TabBar() {
  const { projectId, section } = useRouteInfo();
  const project = useTabsProject();
  const t = useT();
  if (!projectId) return null;

  return (
    <nav
      aria-label={t.shell.layout.tabs}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className="grid grid-cols-5">
        <li>
          <Tab
            to={paths.home()}
            icon={House}
            label={t.shell.layout.home}
            current={false}
          />
        </li>
        {SECTIONS.map(({ id, icon }) => (
          <li key={id}>
            <Tab
              to={project?.id === projectId ? sectionPath(id, projectId) : undefined}
              icon={icon}
              label={t.shell.sections[id]}
              current={project?.id === projectId && (section === id || (id === 'kanban' && section === 'issue')) ? 'page' : false}
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Tab({
  to,
  icon: Icon,
  label,
  current,
}: {
  /** Absent : l'onglet est inactif (aucun Projet lisible). */
  to?: string;
  icon: LucideIcon;
  label: string;
  /** La valeur d'`aria-current` : `page` quand l'onglet mène à la page affichée, `true` quand il en est seulement l'onglet ; `false` sinon. */
  current: 'page' | false;
}) {
  const className = cx(
    'group relative flex h-14 min-w-0 flex-col items-center justify-center gap-1 text-[clamp(0.625rem,2.8vw,0.75rem)] font-medium',
    current ? 'text-accent' : 'text-ink-3',
  );
  const content = (
    <>
      <span
        aria-hidden="true"
        className={cx('absolute top-0 h-0.5 w-7 rounded-full bg-accent', current ? 'opacity-100' : 'opacity-0')}
      />
      <Icon size={20} strokeWidth={1.7} aria-hidden="true" className={current ? 'text-accent' : undefined} />
      {label}
    </>
  );
  return to ? (
    <Link to={to} aria-current={current || undefined} className={className}>
      {content}
    </Link>
  ) : (
    <span aria-disabled="true" className={cx(className, 'opacity-40')}>
      {content}
    </span>
  );
}
