import { ChevronDown, Layers } from 'lucide-react';
import { useMemo } from 'react';
import type { Issue } from '../data/types';
import { useT } from '../i18n';
import { epicLabels } from './epics';

const SELECT_ID = 'kanban-epic-filter';

/**
 * Le filtre Epic : une liste native (clavier, lecteurs d'écran et sélecteur du mobile pour rien). Les Epics ouvertes
 * viennent d'abord ; les fermées sont rangées à part dès qu'il y en a. Une option ne se lit jamais comme une autre, « Toutes les Epics »
 * comprise : une Epic qui s'intitule comme une autre, ou comme elle, porte en plus son identifiant (`epicLabels`).
 */
export function EpicFilter({
  open,
  closed,
  value,
  onChange,
}: {
  open: readonly Issue[];
  closed: readonly Issue[];
  /** Identifiant de l'Epic choisie, ou vide pour toutes. */
  value: string;
  onChange: (epicId: string | null) => void;
}) {
  const t = useT();
  const all = t.kanban.epicFilter.all;
  const labels = useMemo(() => epicLabels([...open, ...closed], [all]), [open, closed, all]);
  const options = (epics: readonly Issue[]) =>
    epics.map((epic) => (
      <option key={epic.id} value={epic.id}>
        {labels.get(epic.id) ?? epic.title}
      </option>
    ));

  return (
    <div className="relative flex min-w-0 max-w-full basis-full items-center gap-3 sm:basis-auto sm:flex-none">
      <label htmlFor={SELECT_ID} className="flex shrink-0 items-center gap-1.5 text-ui font-semibold text-ink">
        <Layers size={16} aria-hidden="true" className="text-accent" />
        {t.kanban.epicFilter.label}
      </label>
      <select
        id={SELECT_ID}
        value={value}
        onChange={(event) => onChange(event.target.value || null)}
        className="h-11 min-w-0 flex-1 cursor-pointer appearance-none truncate rounded-lg border border-line-strong bg-panel pr-9 pl-3 text-ui text-ink shadow-panel transition-colors hover:border-accent sm:h-10 sm:w-80 sm:flex-auto forced-colors:appearance-auto"
      >
        <option value="">{all}</option>
        {closed.length > 0 ? (
          <>
            {open.length > 0 ? <optgroup label={t.kanban.epicFilter.open}>{options(open)}</optgroup> : null}
            <optgroup label={t.kanban.epicFilter.closed}>{options(closed)}</optgroup>
          </>
        ) : (
          options(open)
        )}
      </select>
      <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3 text-accent forced-colors:hidden" />
    </div>
  );
}
