/** Trois lignes qui se rejoignent dans le même mouvement, comme dans le paysage d’ouverture. */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} aria-hidden="true"
      fill="none" stroke="var(--accent)" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 10H11C18 10 15 3 23 3H28M3 17H11C19 17 16 10 24 10H29M3 24H11C19 24 16 17 24 17H29" transform="translate(0 2)" />
    </svg>
  );
}
