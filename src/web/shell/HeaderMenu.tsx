import { type ReactNode, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { cx } from '../lib/cx';

/**
 * Une liste de liens ou de réglages, avec leur ordre de tabulation habituel. La fermeture par Échap
 * rend le focus au résumé. Un clic extérieur, lui, le laisse à l'élément que l'utilisateur vient de choisir.
 */
export function HeaderMenu({ trigger, children, end = false, onClose }: {
  trigger: ReactNode;
  children: ReactNode;
  end?: boolean;
  onClose?: () => void;
}) {
  const root = useRef<HTMLDetailsElement>(null);
  const location = useLocation();
  useEffect(() => {
    const menu = root.current!;
    menu.open = false;
    const outside = (event: Event) => {
      if (menu.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
    };
  }, [location]);
  return (
    <details ref={root} className="group/menu relative min-w-0" onToggle={(event) => {
      if (!event.currentTarget.open) onClose?.();
    }} onKeyDown={(event) => {
      if (event.key !== 'Escape' || !event.currentTarget.open) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.open = false;
      event.currentTarget.querySelector('summary')?.focus();
    }}>
      <summary className={cx(
        'flex h-9 cursor-pointer list-none items-center gap-2 rounded-lg text-ui font-medium text-ink hover:bg-well group-open/menu:bg-accent-soft group-open/menu:text-accent [&::-webkit-details-marker]:hidden',
        end ? 'w-9 justify-center' : 'max-w-[min(17vw,15rem)] border border-line bg-canvas px-2.5',
      )}>{trigger}</summary>
      <div className={cx(
        'absolute top-full mt-2 max-h-[min(32rem,calc(100dvh-5rem))] overflow-y-auto overscroll-contain rounded-2xl bg-float p-2 shadow-float',
        end ? 'right-0 w-[min(18rem,calc(100vw-1.5rem))]' : 'left-0 w-80',
      )}>{children}</div>
    </details>
  );
}
