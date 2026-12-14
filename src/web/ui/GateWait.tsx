import { Fence, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AwaitedGate } from '../data/gates';
import { useT } from '../i18n';
import { cx } from '../lib/cx';

/**
 * Ce qu'attend un ticket qu'une Barrière ouverte retient (ADR 0010) : « Attend l’utilisateur », avec la raison de la Barrière quand elle en a une, ou « Attend une PR »,
 * « Attend un délai »… Son Blocage reste un Blocage : la ligne dit seulement ce qui le lèvera. `children` : le lien qui ouvre la Barrière (`GateLinkLabel` dedans),
 * celui du tableau sur une carte, celui du panneau dans une fiche ; rien là où un lien n'a pas sa place : sur une ligne de la page Epic, qui est elle-même un lien,
 * et dans le panneau de la Barrière, qui dit ce qu'elle attend elle-même. Une Barrière humaine se distingue : c'est l'utilisateur qu'elle attend. `as` : `span`
 * dans une ligne qui n'admet pas de paragraphe (celle de la page Epic).
 */
export function GateWait({ gate, className, as: Box = 'p', children }: { gate: AwaitedGate; className?: string; as?: 'p' | 'span'; children?: ReactNode }) {
  const text = useT().kanban.gate;
  const human = gate.awaits === 'human';
  const Icon = human ? UserRound : Fence;
  const awaits = text.awaits[gate.awaits];
  return (
    <Box data-gate-wait={gate.awaits} className={cx('flex items-start gap-1', className)}>
      <Icon size={12} aria-hidden="true" className={cx('mt-1 shrink-0', human ? 'text-accent' : 'text-ink-3')} />
      <span className="min-w-0 wrap-anywhere">
        <span className={human ? 'font-medium text-ink' : undefined}>{awaits}</span>
        {gate.reason ? (
          <>
            {text.reasonSeparator}
            {gate.reason}
          </>
        ) : null}
        {children === undefined ? null : <> · {children}</>}
      </span>
    </Box>
  );
}

/**
 * Le contenu du lien vers la Barrière : son identifiant, que les lecteurs d'écran entendent précédé de ce qu'il ouvre (« Barrière t-5 »). L'espace est hors du
 * texte masqué, comme sur la pastille d'Epic : dedans, le nom du lien la perdrait.
 */
export function GateLinkLabel({ id }: { id: string }) {
  const text = useT().kanban.gate;
  return (
    <>
      <span className="sr-only">{text.link}</span> <span className="font-mono">{id}</span>
    </>
  );
}
