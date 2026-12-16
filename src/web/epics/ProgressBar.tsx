import { cx } from '../lib/cx';

/**
 * La barre d'avancement d'une Epic : ses Livraisons parmi les Enfants à livrer, en nombre. `total` n'est jamais nul (sans Enfant
 * à livrer il n'y a rien à mesurer, et les pages le disent au lieu de dessiner une barre vide). La valeur dite aux lecteurs d'écran
 * (`valueText`) est la phrase, pas le seul nombre.
 */
export function ProgressBar({
  delivered,
  total,
  label,
  valueText,
  className,
  featured = false,
}: {
  delivered: number;
  total: number;
  label: string;
  valueText: string;
  className?: string;
  featured?: boolean;
}) {
  const share = Math.min(1, Math.max(0, delivered / total));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={delivered}
      aria-valuetext={valueText}
      className={cx('w-full overflow-hidden rounded-md', featured ? 'h-3 bg-white/20' : 'h-2 bg-press', className)}
    >
      <div className={cx('h-full rounded-md', featured ? 'bg-seed' : 'bg-accent')} style={{ width: `${share * 100}%` }} />
    </div>
  );
}
