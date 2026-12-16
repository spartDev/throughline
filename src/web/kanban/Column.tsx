import type { ReactNode } from 'react';
import { useFormat, useLanguage, useT } from '../i18n';
import { cx } from '../lib/cx';
import type { ColumnId } from './columns';
import type { BoardLayout } from './layout';
import { closedEarlierLabel, closedUndatedLabel, columnMeta, daysLabel, ticketNoun } from './meta';
import { doneDayChoices } from './params';

/** Le libellé et le pictogramme restent explicites, même sans les nuances de la colonne. */
const counterTone: Record<ColumnId, string> = {
  backlog: 'bg-panel text-ink-2',
  ready: 'bg-accent-soft text-accent',
  inProgress: 'bg-accent text-accent-ink',
  inReview: 'bg-lavender text-violet',
  inIntegration: 'bg-lavender text-violet',
  awaitingHuman: 'bg-peach text-warn',
  blocked: 'bg-danger-soft text-danger',
  done: 'bg-accent-soft text-accent',
};

export const columnTitleId = (id: ColumnId) => `kanban-${id}-title`;
export const columnCountId = (id: ColumnId) => `kanban-${id}-count`;

/**
 * Une colonne : titre, nombre de cartes, la règle qui y range un ticket, puis ses cartes (`children`, des `<li>`).
 * Sur mobile, une seule colonne est affichée à la fois (`shown`) ; dès que le panneau est assez large pour toutes (`layout`, selon leur nombre),
 * toutes le sont. Un titre long passe à la ligne, entre deux mots : la colonne ne rogne rien. Dans une colonne étroite (six à huit côte à côte),
 * l'en-tête se lit comme une phrase (`layout.inlineHeader`) : pictogramme, libellé, compte et choix de Terminé se suivent, séparés d'espaces, et
 * passent à la ligne entre deux mots, comme un texte. Les colonnes y sont des sous-grilles de deux rangées : tous les en-têtes ont la hauteur du plus
 * haut, et ce qui les suit (la liste, la note de Terminé) est réuni dans un bloc (`layout.body`), la seconde rangée, dont la carte lit la largeur.
 */
export function Column({
  id,
  count,
  shown,
  layout,
  columns,
  doneDays,
  since,
  closedEarlier,
  closedUndated,
  onDoneDays,
  children,
}: {
  id: ColumnId;
  count: number;
  /** La colonne affichée quand le panneau est trop étroit pour toutes les colonnes. */
  shown: boolean;
  /** La disposition du tableau, selon son nombre de colonnes : le seuil où elles sont côte à côte. */
  layout: BoardLayout;
  /** Les colonnes du tableau : la règle de Bloqué ne cite que les Statuts de relais qui y ont la leur. */
  columns: readonly ColumnId[];
  doneDays: number;
  /** Terminé : minuit du premier jour de la fenêtre (ms epoch), que la règle écrit en toutes lettres. */
  since: number;
  /** Terminé : tickets fermés avant la fenêtre, dont la date de clôture est connue. */
  closedEarlier: number;
  /** Terminé : tickets fermés sans date de clôture lisible, qu'on ne peut pas dire « plus tôt ». */
  closedUndated: number;
  onDoneDays: (days: number) => void;
  children: ReactNode;
}) {
  const { language } = useLanguage();
  const format = useFormat();
  const meta = columnMeta(language)[id];
  const Icon = meta.icon;
  const rule = meta.rule(doneDays, since, columns);

  return (
    <section
      aria-labelledby={columnTitleId(id)}
      aria-describedby={columnCountId(id)}
      data-column={id}
      data-shown={shown}
      className={cx('hidden min-w-0 flex-col rounded-2xl border border-line bg-well data-[shown=true]:flex', layout.column)}
    >
      <header className={cx('z-10 flex flex-col gap-1 rounded-t-2xl bg-well px-2 pb-2.5 pt-3', layout.header)}>
        <div className={cx('flex min-h-7 min-w-0 flex-wrap items-center gap-x-1 gap-y-1.5 @min-[70rem]/board:gap-x-2', layout.headerRow)}>
          <Icon
            size={14}
            strokeWidth={2}
            aria-hidden="true"
            className={cx('shrink-0', id === 'blocked' ? 'text-danger' : 'text-accent', layout.headerIcon)}
          />
          <h2 id={columnTitleId(id)} className={cx('text-ui font-semibold text-ink', layout.title)}>
            {meta.label}
          </h2>
          {/* Une espace, où la ligne de texte d'une colonne étroite peut passer à la ligne ; une boîte flex l'ignore. */}
          {layout.inlineHeader ? ' ' : null}
          <span id={columnCountId(id)} className={cx('tnum inline-block min-w-5 rounded-[7px] px-1.5 text-center text-xs font-semibold leading-5', counterTone[id])}>
            {format.formatCount(count)}
            <span className="sr-only"> {ticketNoun(count, language)}</span>
          </span>
          {id === 'done' && layout.inlineHeader ? ' ' : null}
          {id === 'done' ? <DoneWindow doneDays={doneDays} rule={rule} onChange={onDoneDays} /> : null}
        </div>
        {/* Dans les colonnes étroites, la période est déjà visible dans la liste. Ne pas réserver deux lignes à sa répétition sur tout le tableau. */}
        <p title={rule} className={id === 'done' && layout.inlineHeader ? 'sr-only' : 'text-xs text-ink-2'}>
          {meta.hint(doneDays)}
        </p>
      </header>

      <Body className={layout.body}>
        {count > 0 ? (
          // Une seule colonne affichée et le panneau large : les cartes s'y rangent sur deux colonnes (`layout.cards`), plutôt que de s'étirer.
          <ul className={cx('grid grid-cols-1 gap-2 px-1.5 pb-1.5', layout.cards)}>{children}</ul>
        ) : (
          <p className="mx-1.5 mb-1.5 rounded-xl border border-dashed border-line-strong px-2 py-5 text-center text-xs text-ink-3">{meta.empty(doneDays)}</p>
        )}

        {id === 'done' && (closedEarlier > 0 || closedUndated > 0) ? (
          // Deux lignes, pas une somme : « plus tôt » ne vaut que pour une clôture datée.
          <div className="flex flex-col gap-0.5 px-2.5 pb-2.5 pt-1 text-xs text-ink-3">
            {closedEarlier > 0 ? <p>{closedEarlierLabel(closedEarlier, language)}</p> : null}
            {closedUndated > 0 ? <p>{closedUndatedLabel(closedUndated, language)}</p> : null}
          </div>
        ) : null}
      </Body>
    </section>
  );
}

/**
 * Ce qui suit l'en-tête d'une colonne : de six à huit colonnes, réuni dans un bloc (`layout.body`), qui tient dans la seconde rangée de la sous-grille
 * et dont la carte lit la largeur ; à cinq (`null`), tel quel, comme avant : le tableau garde son DOM.
 */
function Body({ className, children }: { className: string | null; children: ReactNode }) {
  return className === null ? <>{children}</> : <div data-column-body className={className}>{children}</div>;
}

/** Le réglage de Terminé : combien de jours calendaires les tickets fermés y restent. Une liste native : clavier et mobile pour rien. */
function DoneWindow({ doneDays, rule, onChange }: { doneDays: number; rule: string; onChange: (days: number) => void }) {
  const { language } = useLanguage();
  const t = useT();
  return (
    <>
      <label htmlFor="kanban-done-days" className="sr-only">
        {t.kanban.board.doneWindow}
      </label>
      <select
        id="kanban-done-days"
        title={rule}
        value={doneDays}
        onChange={(event) => onChange(Number(event.target.value))}
        className="ml-auto h-7 min-w-0 max-w-full shrink-0 cursor-pointer rounded-lg border border-line-strong bg-panel pl-1 pr-0.5 text-xs text-ink hover:border-accent"
      >
        {doneDayChoices(doneDays).map((days) => (
          <option key={days} value={days}>
            {daysLabel(days, language)}
          </option>
        ))}
      </select>
    </>
  );
}
