import { type ReactNode, useId } from 'react';
import type { DecisionQueue } from '../data/types';
import { useFormat, useT } from '../i18n';
import { calendarDaysAgo } from '../lib/localDay';
import { clockTime } from '../lib/relativeTime';
import { useNow } from '../lib/useNow';
import { Freshness, LoadBadge, type Refresh } from './DecisionQueue';

/**
 * L'heure du navigateur ne sert qu'au jour et à la salutation. Les attentes et les dépassements restent ceux du calcul, même sur un onglet laissé ouvert
 * toute la nuit. Dès que le calcul n'est plus du jour, on donne aussi sa date.
 */
interface BriefProps {
  queue: DecisionQueue;
  generatedAt: string;
  missingHistory: boolean;
  refresh: Refresh;
  summaryId: string;
  evening?: ReactNode;
}

export function Brief({ queue, generatedAt, missingHistory, refresh, summaryId, evening }: BriefProps) {
  const { brief } = useT().shell;
  const format = useFormat();
  // À chaque rendu (notamment « Actualiser »), lire l'heure du navigateur. Entre deux rendus, se réveiller à la minute ronde
  // pour saluer dès midi, 18 h ou minuit, même quand l'onglet a été ouvert quelques secondes avant.
  const now = new Date();
  useNow(60_000 - (now.getTime() % 60_000));
  const instant = new Date(generatedAt);
  const computed = calendarDaysAgo(instant.getTime(), now.getTime()) === 0
    ? brief.computedToday(clockTime(instant))
    : brief.computedEarlier(format.formatInstant(generatedAt));
  return (
    <div data-brief="" className="@container relative isolate rounded-xl border border-line bg-panel">
      <Landscape />
      {evening && <div className="float-right mt-2 mr-2 ml-2 max-w-[calc(100%-1rem)] sm:mr-4">{evening}</div>}
      <div className="px-3 pb-2 pt-2 sm:px-5 sm:pb-4 @min-[38rem]:w-[61%]">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 text-xs text-ink-2">
          <p className="wrap-anywhere font-bold uppercase tracking-wider">{format.formatWeekdayAndDate(now)}</p>
          <Freshness generatedAt={generatedAt} refresh={refresh} computed={computed} />
        </div>
        <p className="wrap-anywhere text-[1.7rem] font-bold leading-tight tracking-tight text-ink sm:text-[2.2rem]">{brief.greeting(now.getHours())}</p>
        <p id={summaryId} className="mt-1 wrap-anywhere text-ui text-ink-2 sm:text-[0.9375rem] sm:leading-6">
          <Summary queue={queue} missingHistory={missingHistory} />
        </p>
      </div>
    </div>
  );
}

/** Le total connu et les dépassements connus n'ont pas toujours la même couverture (ADR 0011). Un résumé de Projet peut fournir le compte sans les âges. */
function Summary({ queue, missingHistory }: Pick<BriefProps, 'queue' | 'missingHistory'>) {
  const { brief, decisionQueue: text } = useT().shell;
  const { formatCount } = useFormat();
  const { global: load, items, undetailed } = queue;
  const { observed, counted, unreadable } = load;
  const partial = unreadable > 0;
  if (counted === 0 && partial) return text.unavailable;
  if (observed === 0 && !partial) {
    if (queue.eligible.length > 0) return brief.none;
    // Le résumé seul peut garantir le zéro, jamais qu'un Projet n'a pas connu le statut « À valider ».
    return missingHistory ? brief.unknownTracking : brief.untracked;
  }
  const late = items.filter((item) => item.waitingValidation).length;
  const latePartial = partial || undetailed > 0;
  const capacity = formatCount(load.capacity);
  const sentence = observed === 0
    ? text.noneRead(capacity) + '.'
    : brief.summary(formatCount(observed), observed, partial, late ? formatCount(late) : '', !latePartial && late === observed, latePartial, capacity);
  return (
    <>
      <span className="font-medium text-ink">{sentence}</span>
      {partial ? ' ' + text.unreadable(formatCount(unreadable), unreadable) : null}
      {undetailed ? ' ' + text.undetailed(formatCount(undetailed), undetailed) : null}
      {' '}
      <LoadBadge state={load.state} />
    </>
  );
}

/** La bande reste lisible sur une colonne étroite : le paysage suit sa largeur, sans recadrer le soleil ni l'estompe sous le texte. */
function Landscape() {
  const id = useId();
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden rounded-xl @min-[38rem]:block">
      <svg className="absolute right-0 bottom-0 h-auto w-[46%]" viewBox="0 0 440 192" focusable="false">
        <defs>
          <linearGradient id={id + 'sky'} x2="0" y2="1">
            <stop stopColor="var(--panel)" />
            <stop offset=".45" stopColor="var(--mark)" stopOpacity=".27" />
            <stop offset="1" stopColor="var(--canvas)" />
          </linearGradient>
          <linearGradient id={id + 'mist'}>
            <stop offset=".16" stopColor="var(--panel)" />
            <stop offset=".5" stopColor="var(--panel)" stopOpacity="0" />
          </linearGradient>
          <path id={id + 'pine'} d="M0 0v-8m-7 4 4-7h-2l4-8h-2l3-11 3 11H1l4 8H3l4 7Z" stroke="currentColor" />
          <g id={id + 'grove'}>
            <use href={`#${id}pine`} transform="scale(.64)" />
            <use href={`#${id}pine`} transform="translate(6 -1) scale(.42)" />
            <use href={`#${id}pine`} transform="translate(11 -3) scale(.85)" />
            <use href={`#${id}pine`} transform="translate(18 -5) scale(.53)" />
            <use href={`#${id}pine`} transform="translate(23 -7) scale(1.05)" />
            <use href={`#${id}pine`} transform="translate(30 -8) scale(.78)" />
          </g>
        </defs>
        <path fill={`url(#${id}sky)`} d="M0 0h440v192H0z" />
        <circle cx="275" cy="86" r="46" fill="var(--mark)" />
        <path d="M142 62h113m36 13h89M199 91h49" stroke="var(--panel)" strokeWidth="2" opacity=".65" strokeLinecap="round" />
        <path fill="var(--ink-3)" opacity=".23" d="m0 62 79 31 54-16 20 8 33-14 54 20 19-3 41 9 79-42 13 4 48-27v98H0Z" />
        <path fill="var(--ink-2)" opacity=".37" d="M0 62q48 10 114 38l46-9 83 15 50 5 42-22 17-1 88-28v74H0Z" />
        <path fill="var(--accent)" opacity=".32" d="M0 93q42 3 108 13l58-1 48 11 47 7 21-6 64-14 94-27v62H0Z" />
        <path fill="var(--canvas)" d="M0 125h440v67H0z" />
        <path fill="var(--mark)" opacity=".52" d="m238 126 90 1-77 2 50 4-37 1 49 4-79 2 56-4-58-4 29-1Z" />
        <path fill="var(--ink-2)" opacity=".75" d="M0 90q103 22 159 29l66 13q-37 1-73 5l16 14L0 165ZM440 91q-47 10-96 31l-45 7q74 4 141 4Z" />
        <g fill="var(--side)" color="var(--side)">
          <path d="M0 112q84 6 140 22t95 18c-28 8-75 3-97 14 17 9 84 9 141 26H0ZM440 85c-23 25-38 26-64 36-26 9-42 18-73 20l74 7c-17 10-58 12-94 23l72 8-45 13h130Z" />
          <use href={`#${id}grove`} transform="translate(167 146) scale(-.76 .76)" />
          <use href={`#${id}grove`} transform="translate(192 151) scale(-.52 .52)" />
          <use href={`#${id}grove`} transform="translate(343 139) scale(.48)" />
          <use href={`#${id}grove`} transform="translate(360 136) scale(.81)" />
          <use href={`#${id}grove`} transform="translate(382 128) scale(1.22)" />
          <use href={`#${id}grove`} transform="translate(399 121) scale(1.76)" />
        </g>
        <path fill={`url(#${id}mist)`} d="M0 0h440v192H0z" />
      </svg>
    </div>
  );
}
