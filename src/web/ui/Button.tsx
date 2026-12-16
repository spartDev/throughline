import type { ButtonHTMLAttributes } from 'react';
import { cx } from '../lib/cx';

export function Button({
  variant = 'default',
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'ghost' }) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-ui font-medium transition-colors',
        variant === 'default'
          ? 'border border-line bg-panel text-accent hover:border-line-strong hover:bg-accent-soft'
          : 'text-ink-2 hover:bg-hover hover:text-ink',
        className,
      )}
      {...props}
    />
  );
}
