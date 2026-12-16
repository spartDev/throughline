import type { ReactNode } from 'react';
import { useFormat, useT } from '../i18n';

/** Une durée, courte pour les yeux (« 3 j 4 h ») et en toutes lettres pour les lecteurs d'écran (« 3 jours 4 heures »). */
export function Duration({ ms }: { ms: number }) {
  const { formatDuration, spokenDuration } = useFormat();
  return (
    <>
      <span aria-hidden="true">{formatDuration(ms)}</span>
      <span className="sr-only">{spokenDuration(ms)}</span>
    </>
  );
}

/** Au-delà de 24 h, garder aussi les heures et minutes : 5 h pour décider puis 20 h pour appliquer font 25 h. */
export function Elapsed({ ms }: { ms: number }) {
  const { formatCount } = useFormat();
  const words = useT().epics.learning;
  const minutes = Math.round(ms / 60_000);
  if (minutes < 24 * 60) return <Duration ms={ms} />;
  const hours = formatCount(Math.floor(minutes / 60));
  return (
    <>
      <span aria-hidden="true">{words.hours(hours)}</span>
      <span className="sr-only">{words.hoursSpoken(hours)}</span>
      {minutes % 60 ? <> <Duration ms={(minutes % 60) * 60_000} /></> : null}
    </>
  );
}

/**
 * Une case de chiffre, comme celles de la chronologie d'un ticket : un intitulé (`dt`), sa valeur en grand, puis ce qui la
 * précise ou explique qu'elle manque. À mettre dans une liste de définitions (`dl`).
 */
export function Figure({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-well px-3.5 py-3.5">
      <dt className="text-xs font-medium text-ink-2">{label}</dt>
      <dd className="tnum wrap-anywhere text-xl leading-tight font-semibold tracking-[-0.035em] text-ink">{value}</dd>
      {children}
    </div>
  );
}

/** Une ligne sous la valeur d'une case. */
export function FigureNote({ children }: { children: ReactNode }) {
  return <dd className="wrap-anywhere text-xs leading-relaxed text-ink-2">{children}</dd>;
}
