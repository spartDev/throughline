import { useEffect, useLayoutEffect, useRef } from 'react';
import { useFormat, useLanguage, useT } from '../i18n';
import { cx } from '../lib/cx';
import type { Board, ColumnId } from './columns';
import type { BoardLayout } from './layout';
import { columnMeta, ticketNoun } from './meta';
import './column-selector.css';

/**
 * Mobile : le sélecteur de colonne. Une seule colonne est affichée à la fois ; chaque bouton annonce le nombre de
 * cartes de la sienne. Il colle sous la barre du haut pendant qu'on fait défiler la colonne, et disparaît dès que le
 * panneau est assez large pour afficher toutes les colonnes du Projet (`layout`). Qu'il soit affiché ou non dit quelle disposition est en vigueur : les
 * raccourcis h et l le lisent (`data-column-selector`) pour savoir s'ils ont une colonne affichée ou toutes.
 *
 * Il a un bouton par colonne du Projet (`Board.columnIds`). Au-delà de cinq, avec les colonnes des Statuts de relais, les boutons gardent leur nom
 * sur une ligne et la rangée défile en elle-même quand elle ne tient pas (`layout.scrolls`) : le bouton de la colonne affichée y est ramené à la vue,
 * à l'ouverture (`?col=`), quand h ou l change de colonne et quand une colonne s'ajoute ou disparaît en direct, avec la place de son anneau de focus.
 * Quand la rangée change de largeur, c'est le bouton qui a le focus, si on la parcourt au clavier, sinon celui de la colonne affichée.
 */

/** Indique de quel côté la rangée continue, même quand le téléphone masque les barres de défilement. */
function updateEdges(group: HTMLElement) {
  group.toggleAttribute('data-more-left', group.scrollLeft > 1);
  group.toggleAttribute('data-more-right', group.scrollWidth - group.clientWidth - group.scrollLeft > 1);
}

/** Ramène ce bouton à la vue, en faisant défiler la rangée seule, à la main : `scrollIntoView` pourrait aussi faire défiler la page. */
function reveal(group: HTMLElement, button: HTMLElement | null) {
  if (!button) return;
  // Le bouton garde de chaque côté la place du remplissage de la rangée, où tient son anneau de focus.
  const room = Number.parseFloat(getComputedStyle(group).paddingLeft) || 0;
  const { offsetLeft, offsetWidth } = button;
  if (offsetLeft - room < group.scrollLeft) group.scrollLeft = offsetLeft - room;
  else if (offsetLeft + offsetWidth + room > group.scrollLeft + group.clientWidth) group.scrollLeft = offsetLeft + offsetWidth + room - group.clientWidth;
  updateEdges(group);
}

/** Le bouton de la colonne affichée. */
const activeButton = (group: HTMLElement) => group.querySelector<HTMLElement>('button[aria-pressed="true"]');

export function ColumnSelector({
  board,
  current,
  layout,
  onSelect,
}: {
  board: Board;
  current: ColumnId;
  layout: BoardLayout;
  onSelect: (column: ColumnId) => void;
}) {
  const { language } = useLanguage();
  const t = useT();
  const format = useFormat();
  const meta = columnMeta(language);
  const row = useRef<HTMLDivElement>(null);

  // À l'ouverture, à chaque changement de colonne, et quand une colonne s'ajoute ou disparaît en direct (un bouton s'insère avant celui de la colonne
  // affichée et le pousse hors de la vue, sans que la rangée change de largeur) : le bouton de la colonne affichée.
  const columnSet = board.columnIds.join(' ');
  useLayoutEffect(() => {
    const group = row.current;
    if (layout.scrolls && group) reveal(group, activeButton(group));
  }, [current, columnSet, language, layout.scrolls]);

  // Quand la rangée change de largeur (fenêtre redimensionnée, téléphone tourné, rangée qui apparaît) : le bouton qui a le focus, s'il est dans la
  // rangée (on la parcourt au clavier), sinon celui de la colonne affichée, ne sort pas de la vue. Un seul observateur, de l'ouverture à la fin,
  // indépendant de la colonne affichée ; et il n'agit que si la largeur a changé. Le navigateur prévient aussi un observateur dès qu'il commence à
  // observer, sans que rien n'ait changé : recréé à chaque colonne, l'observateur ramenait alors le bouton qui a le focus, et défaisait le
  // défilement que h ou l venait de faire vers la nouvelle colonne.
  useEffect(() => {
    const group = row.current;
    if (!layout.scrolls || !group || typeof ResizeObserver === 'undefined') return;
    let width = group.clientWidth;
    const observer = new ResizeObserver(() => {
      if (group.clientWidth === width) return;
      width = group.clientWidth;
      const focused = document.activeElement instanceof HTMLElement && group.contains(document.activeElement) ? document.activeElement.closest('button') : null;
      reveal(group, focused ?? activeButton(group));
    });
    observer.observe(group);
    return () => observer.disconnect();
  }, [layout.scrolls]);

  return (
    <div data-column-selector className={cx('sticky top-(--topbar-height) z-10 bg-canvas py-1.5', layout.selector)}>
      <div
        ref={row}
        role="group"
        aria-label={t.kanban.board.columnSelector}
        className={layout.selectorGroup}
        data-column-strip={layout.scrolls ? '' : undefined}
        onScroll={layout.scrolls ? (event) => updateEdges(event.currentTarget) : undefined}
      >
        {board.columnIds.map((id) => {
          const count = board.columns[id].length;
          const active = id === current;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(id)}
              className={cx(layout.selectorButton, active ? 'bg-accent text-accent-ink' : 'text-ink-2 hover:bg-panel hover:text-accent')}
            >
              <span className={layout.selectorLabel}>{meta[id].label}</span>
              <span className="tnum text-xs font-semibold">
                {format.formatCount(count)}
                <span className="sr-only"> {ticketNoun(count, language)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
